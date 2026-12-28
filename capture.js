// 전체 페이지, 보이는 영역, 선택 영역을 캡처해 PNG/JPG/PDF 로 저장하는 서비스 워커 모듈
import { getSettings, sanitize } from './common.js';
import { deliver, flashBadge, subFolder } from './sw-util.js';
import { buildPdf } from './pdf.js';

const MAX_SHOTS = 50;
let lastShot = 0;
let busy = false;

// captureVisibleTab 은 초당 2회 제한이 있어 간격을 둔다. 창의 현재 탭을 찍으므로 탭이 바뀌었으면 중단한다
async function shot(tab) {
  const wait = lastShot + 550 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (!(await chrome.tabs.get(tab.id)).active) throw new Error('캡처 중 다른 탭으로 바뀌어 중단했습니다.');
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  lastShot = Date.now();
  return createImageBitmap(await (await fetch(dataUrl)).blob());
}

const inPage = async (tab, func, args = []) =>
  (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0].result;

// 페이지 안에서 실행: 스크롤 막대를 숨기고 현재 상태를 돌려준다
function pagePrep() {
  const style = document.createElement('style');
  style.id = '__isa_cap';
  style.textContent = 'html{scroll-behavior:auto!important;scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}';
  document.documentElement.append(style);
  return { y0: scrollY, vw: innerWidth, vh: innerHeight };
}

// 페이지 안에서 실행: y 로 스크롤하고 실제 위치와 전체 높이를 돌려준다
// 고정 요소가 장면마다 반복해 찍히지 않게 한다. 첫 장면은 화면 위쪽 고정 요소(상단 메뉴)를 남긴다
// 스티키 요소는 숨기면 원래 자리도 비므로 따라다니지만 않게 바꾼다
async function pageStep(y, first) {
  scrollTo(0, y);
  for (const el of document.querySelectorAll('body *')) {
    const pos = getComputedStyle(el).position;
    if (pos !== 'fixed' && pos !== 'sticky') continue;
    if (pos === 'fixed' && first && el.getBoundingClientRect().top < innerHeight / 2) continue;
    if (el.dataset.isaCss === undefined) el.dataset.isaCss = el.style.cssText;
    if (pos === 'fixed') el.style.setProperty('visibility', 'hidden', 'important');
    else el.style.setProperty('position', 'relative', 'important');
  }
  // 탭이 가려지면 requestAnimationFrame 이 멈추므로 시간 제한을 함께 둔다
  await new Promise((r) => {
    requestAnimationFrame(() => requestAnimationFrame(r));
    setTimeout(r, 300);
  });
  await new Promise((r) => setTimeout(r, 200));
  return { y: scrollY, total: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) };
}

function pageRestore(y0) {
  document.getElementById('__isa_cap')?.remove();
  for (const el of document.querySelectorAll('[data-isa-css]')) {
    el.style.cssText = el.dataset.isaCss;
    delete el.dataset.isaCss;
  }
  scrollTo(0, y0);
}

// 스크롤하며 찍은 장면들을 이어 붙인 캔버스 목록. 너무 길면 여러 장으로 나눈다
async function captureFull(tab) {
  const { y0, vw, vh } = await inPage(tab, pagePrep);
  const chunks = [];
  let width, scale, maxH, height = 0, count = 0, truncated = false;
  try {
    for (let y = 0, prev = -1; ; ) {
      const step = await inPage(tab, pageStep, [y, count === 0]);
      if (step.y === prev) break;
      const bitmap = await shot(tab);
      if (!count) {
        width = bitmap.width;
        scale = width / vw;
        // 캔버스 크기와 PDF 페이지 높이(14400pt) 한계 안에 들도록 나눈다
        maxH = Math.min(12000, width * 24);
      }
      // 찍는 즉시 캔버스에 그리고 원본은 버려 메모리를 아낀다
      const top = Math.round(step.y * scale);
      for (let i = Math.floor(top / maxH); i * maxH < top + bitmap.height; i++) {
        chunks[i] ||= new OffscreenCanvas(width, maxH);
        chunks[i].getContext('2d').drawImage(bitmap, 0, top - i * maxH);
      }
      height = top + bitmap.height;
      bitmap.close();
      count++;
      // 진행 표시. 확장 API 호출이라 긴 작업 중 서비스 워커가 잠들지 않게 하는 역할도 한다
      chrome.action.setBadgeBackgroundColor({ color: 'gray' });
      chrome.action.setBadgeText({ text: String(count) });
      if (step.y + vh >= step.total) break;
      if (count >= MAX_SHOTS) {
        truncated = true;
        break;
      }
      prev = step.y;
      y = step.y + vh;
    }
  } finally {
    await inPage(tab, pageRestore, [y0]).catch(() => {});
  }
  // 마지막 캔버스는 실제 높이만큼 잘라 낸다
  const lastH = height - (chunks.length - 1) * maxH;
  if (lastH < maxH) {
    const cut = new OffscreenCanvas(width, lastH);
    cut.getContext('2d').drawImage(chunks[chunks.length - 1], 0, 0);
    chunks[chunks.length - 1] = cut;
  }
  return { canvases: chunks, truncated };
}

// 페이지 안에서 실행: 드래그로 영역을 고르게 하고 결과를 메시지로 보낸다
function pageSelectArea() {
  document.getElementById('__isa_area')?.remove();
  const overlay = document.createElement('div');
  overlay.id = '__isa_area';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,.25)';
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;border:2px solid #1a73e8;background:rgba(255,255,255,.3);display:none';
  overlay.append(box);
  document.documentElement.append(overlay);
  let sx, sy, rect;
  const done = (send) => {
    overlay.remove();
    removeEventListener('keydown', onKey, true);
    // 덮개가 화면에서 사라진 뒤에 찍도록 두 프레임 기다린다
    if (send) requestAnimationFrame(() => requestAnimationFrame(() => chrome.runtime.sendMessage({ type: 'capture-rect', rect, vw: innerWidth })));
  };
  const onKey = (e) => { if (e.key === 'Escape') done(false); };
  addEventListener('keydown', onKey, true);
  overlay.onmousedown = (e) => {
    e.preventDefault();
    sx = e.clientX;
    sy = e.clientY;
  };
  overlay.onmousemove = (e) => {
    if (sx === undefined) return;
    // 창 밖으로 끌어도 화면 안쪽까지만 잡는다
    const x = Math.max(0, Math.min(innerWidth, e.clientX));
    const y = Math.max(0, Math.min(innerHeight, e.clientY));
    rect = { x: Math.min(sx, x), y: Math.min(sy, y), w: Math.abs(x - sx), h: Math.abs(y - sy) };
    box.style.cssText += `;display:block;left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px`;
  };
  overlay.onmouseup = () => done(rect && rect.w > 4 && rect.h > 4);
}

async function finish(tab, canvases) {
  const settings = await getSettings();
  const fmt = settings.captureFormat;
  const base = sanitize(tab.title || '') || 'capture';
  const sub = subFolder(settings, tab);
  let items;
  if (fmt === 'pdf') {
    const pages = [];
    for (const c of canvases) {
      const jpeg = await c.convertToBlob({ type: 'image/jpeg', quality: settings.jpgQuality / 100 });
      pages.push({ jpeg: new Uint8Array(await jpeg.arrayBuffer()), w: c.width, h: c.height });
      await chrome.runtime.getPlatformInfo();
    }
    items = [{ blob: buildPdf(pages), base, ext: 'pdf', sub }];
  } else {
    items = [];
    for (const [i, c] of canvases.entries()) {
      const blob = await c.convertToBlob(fmt === 'jpg' ? { type: 'image/jpeg', quality: settings.jpgQuality / 100 } : { type: 'image/png' });
      items.push({ blob, base: canvases.length > 1 ? `${base}_${i + 1}` : base, ext: fmt, sub });
      // 확장 API 호출로 긴 변환 중 서비스 워커가 잠들지 않게 한다
      await chrome.runtime.getPlatformInfo();
    }
  }
  if (await deliver(items, { folder: items.length > 1 })) flashBadge('OK');
  else chrome.action.setBadgeText({ text: '' });
}

// mode: 'full' | 'visible' | 'area'
export async function capture(tab, mode) {
  if (mode === 'area') return inPage(tab, pageSelectArea);
  if (busy) throw new Error('이미 캡처가 진행 중입니다.');
  busy = true;
  try {
    let canvases;
    let truncated = false;
    if (mode === 'full') {
      ({ canvases, truncated } = await captureFull(tab));
    } else {
      const bitmap = await shot(tab);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      canvases = [canvas];
    }
    await finish(tab, canvases);
    if (truncated) throw new Error(`페이지가 너무 길어 앞쪽 ${MAX_SHOTS}화면까지만 저장했습니다.`);
  } finally {
    busy = false;
  }
}

// 선택 영역 캡처의 뒷부분: 페이지가 보낸 사각형대로 잘라 저장한다
export async function captureRect(tab, rect, vw) {
  const bitmap = await shot(tab);
  const scale = bitmap.width / vw;
  const canvas = new OffscreenCanvas(Math.round(rect.w * scale), Math.round(rect.h * scale));
  canvas.getContext('2d').drawImage(bitmap, -Math.round(rect.x * scale), -Math.round(rect.y * scale));
  await finish(tab, [canvas]);
}
