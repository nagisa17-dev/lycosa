// 우클릭 메뉴, 단축키, 팝업 요청을 받아 이미지 저장/캡처/Markdown/UA 기능으로 연결하는 서비스 워커
import {
  EXT, getSettings, saveSettings, getDirs, detectFormat, convert,
  baseName, applyNameRule, hiresUrl, xOrigUrl, naverOrigUrl, writeToDir, sanitize, X_MATCHES
} from './common.js';
import { run, flashBadge, grantedDir, subFolder, openSaveWindow, deliver } from './sw-util.js';
import { capture, captureRect } from './capture.js';
import { syncUa } from './ua.js';
import { syncX, saveXVideo, startXBulk, listXMedia, fetchVideo, openXPanel } from './x.js';
import { t } from './common.js';

let menuChain = Promise.resolve();

// 메뉴를 다시 만든다. 동시에 두 번 돌면 id 가 겹치므로 차례로 실행한다
function buildMenus() {
  menuChain = menuChain.then(async () => {
    const [dirs, settings] = [await getDirs(), await getSettings()];
    await chrome.contextMenus.removeAll();
    const image = {
      auto: t('mAuto'),
      png: t('mPng'),
      jpg: t('mJpg'),
      webp: t('mWebp'),
      orig: t('mOrig')
    };
    dirs.forEach((d, i) => {
      if (i !== settings.activeDir) image[`dir:${i}`] = t('mDir', d.name);
    });
    image.pick = t('mPick');
    for (const [id, title] of Object.entries(image)) {
      chrome.contextMenus.create({ id, title, contexts: ['image'] });
    }
    const page = {
      saveall: t('mSaveAll'),
      urls: t('mUrls'),
      panel: t('mPanel'),
      'cap-full': t('cmdCaptureFull'),
      'cap-area': t('mCapArea'),
      'md-save': t('cmdMarkdown')
    };
    for (const [id, title] of Object.entries(page)) {
      chrome.contextMenus.create({ id, title, contexts: ['all'] });
    }
    // X 전용 항목은 x.com 에서만 보인다
    if (settings.xModule) {
      for (const [id, title] of [['x-video', t('mXVideo')], ['x-bulk', t('mXBulk')]]) {
        chrome.contextMenus.create({ id, title, contexts: ['all'], documentUrlPatterns: X_MATCHES });
      }
    }
  });
  return menuChain;
}

chrome.runtime.onInstalled.addListener(() => {
  buildMenus();
  syncUa();
  syncX();
});

// UA 설정이 바뀌면 요청 헤더 규칙을 다시 만든다
chrome.storage.onChanged.addListener((changes) => {
  const { oldValue = {}, newValue = {} } = changes.settings || {};
  const key = (s) => JSON.stringify([s.uaSites, s.uaGlobal]);
  if (key(oldValue) !== key(newValue)) syncUa();
  if (oldValue.xModule !== newValue.xModule) {
    syncX();
    buildMenus();
  }
});

const head = async (blob) => new Uint8Array(await blob.slice(0, 512).arrayBuffer());

// 로그인/차단 페이지 같은 HTML 응답을 이미지로 저장하지 않기 위한 확인
const isImage = async (blob) => blob.type.startsWith('image/') || detectFormat(await head(blob)) !== 'other';

async function fetchImage(url) {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return (await isImage(blob)) ? blob : null;
  } catch {
    return null;
  }
}

// 핫링크 차단 대응: 페이지 주소를 Referer 로 넣어 다시 받는다
async function fetchWithReferer(url, referer) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1,
      priority: 3,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: referer }] },
      condition: { requestDomains: [new URL(url).hostname], initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] }
    }]
  });
  try {
    return await fetchImage(url);
  } finally {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1] });
  }
}

async function fetchAny(url, referer) {
  return (await fetchImage(url)) || (referer && /^https?:/i.test(url) ? fetchWithReferer(url, referer) : null);
}

// 페이지 안에서 실행되는 함수
async function readAsDataUrl(url) {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// src: { url, referer, tabId, frameId }
async function getSourceBlob(src, settings) {
  if (!src.url.startsWith('blob:')) {
    // 원본 해상도 주소를 먼저 시도하고, 실패하면 원래 주소로 받는다
    // X 와 네이버 이미지는 일반 규칙(쿼리 삭제)이 맞지 않아 따로 바꾼다
    const hi = settings.hires ? xOrigUrl(src.url) || naverOrigUrl(src.url) || hiresUrl(src.url, settings.hiresRules) : src.url;
    if (hi !== src.url) {
      const blob = await fetchAny(hi, src.referer);
      if (blob) return { blob, url: hi };
    }
    const blob = await fetchAny(src.url, src.referer);
    if (blob) return { blob, url: src.url };
  }
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: src.tabId, frameIds: [src.frameId] },
    args: [src.url],
    func: readAsDataUrl
  });
  const blob = result && await (await fetch(result)).blob();
  if (!blob || !(await isImage(blob))) throw new Error(t('eFetch'));
  return { blob, url: src.url };
}

// 이미지를 받아 변환까지 끝낸 저장 작업 { blob, base, ext } 을 만든다
async function makeJob(src, target, settings) {
  // url: 실제로 받은 주소 (원본 해상도 주소일 수 있다)
  const { blob, url } = await getSourceBlob(src, settings);
  const bytes = await head(blob);
  const fmt = detectFormat(bytes);
  if (target === 'orig') target = 'keep';
  if (target === 'auto') {
    target = settings.map[fmt];
    // 움직이는 WebP 는 변환하면 첫 장면만 남으므로 원본 유지
    if (fmt === 'webp' && String.fromCharCode(...bytes.subarray(12, 16)) === 'VP8X' && (bytes[20] & 2)) target = 'keep';
  }

  let out = blob;
  let ext;
  if (target === 'keep' || target === EXT[fmt]) {
    ext = EXT[fmt];
    if (!ext) {
      const m = /^https?:/i.test(url) && new URL(url).pathname.match(/\.([a-z0-9]{1,5})$/i);
      ext = m ? m[1] : 'img';
    }
  } else {
    out = await convert(blob, target, settings.jpgQuality);
    ext = target;
  }
  return { blob: out, base: applyNameRule(settings.nameRule, baseName(url), src.referer), ext };
}

// 이미지 한 장 저장. info: { menuItemId, srcUrl, frameId, frameUrl, pageUrl }
async function save(info, tab) {
  const settings = await getSettings();
  const src = { url: info.srcUrl, referer: info.frameUrl || info.pageUrl || tab.url, tabId: tab.id, frameId: info.frameId ?? 0 };
  let id = info.menuItemId;
  // pick: 저장 창에서 새 고정 폴더를 고른다. dir:N: 등록된 다른 폴더로 바꿔 저장한다
  const pick = id === 'pick';
  if (id.startsWith('dir:')) {
    settings.activeDir = Number(id.slice(4));
    settings.mode = 'folder';
    await saveSettings(settings);
    buildMenus();
  }
  if (pick || id.startsWith('dir:')) id = 'auto';
  const job = await makeJob(src, id, settings);
  job.sub = subFolder(settings, tab);
  if (await deliver([job], { pickDir: pick })) flashBadge('OK');
}

// 페이지 안에서 실행되는 함수: 이미지 주소를 모은다
// whole: 페이지 전체, 아니면 우클릭한 요소와 그 하위. minSize: 이보다 작은 img 제외. copy: 클립보드에도 복사
async function collectImageUrls(whole, minSize, copy) {
  const pick = (root) => {
    const urls = [];
    const imgs = root.matches('img') ? [root] : [...root.querySelectorAll('img')];
    for (const img of imgs) {
      // 지연 로딩: 스크롤 전에는 src 가 작은 미리보기이고 진짜 주소는 data-lazy-src 에 있다. 이때는 미리보기 크기로 거르지 않는다
      const lazy = img.dataset.lazySrc;
      if (!lazy && img.naturalWidth && (img.naturalWidth < minSize || img.naturalHeight < minSize)) continue;
      const u = lazy || img.currentSrc || img.src || img.dataset.src || img.dataset.original;
      // 주소가 잘못된 img 하나 때문에 전체가 실패하지 않게 한다
      try {
        if (u && !u.startsWith('data:')) urls.push(new URL(u, location.href).href);
      } catch {}
    }
    for (const el of [root, ...root.querySelectorAll('*')]) {
      for (const m of getComputedStyle(el).backgroundImage.matchAll(/url\("?([^")]+)"?\)/g)) {
        if (!m[1].startsWith('data:')) urls.push(m[1]);
      }
    }
    return [...new Set(urls)];
  };
  let urls = [];
  if (whole) {
    urls = pick(document.documentElement);
  } else {
    // 우클릭한 요소에 이미지가 없으면 이미지가 나올 때까지 상위 요소로 올라간다
    for (let el = window.__isaTarget; el && el.nodeType === 1 && !urls.length; el = el.parentElement) urls = pick(el);
  }
  if (!copy || !urls.length) return urls;
  const text = urls.join('\n');
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  return urls;
}

// frameId 가 null 이면 모든 프레임에서 모은다 (본문이 프레임 안에 있는 페이지)
async function collect(tabId, frameId, whole, minSize, copy) {
  const results = await chrome.scripting.executeScript({
    target: frameId == null ? { tabId, allFrames: true } : { tabId, frameIds: [frameId] },
    args: [whole, minSize, copy],
    func: collectImageUrls
  });
  return [...new Set(results.flatMap((r) => r.result || []))];
}

const NONE = t('eNone');

// 여러 주소를 자동 형식으로 고정 폴더에 저장한다 (저장 방식 설정과 무관하게 폴더에 저장)
// page: { tabId, frameId, url, title }. dirIndex: 저장할 등록 폴더 (없으면 기본 폴더). video: urls 가 X 동영상(mp4)이다
async function saveUrls(urls, page, dirIndex, video) {
  const settings = await getSettings();
  const dir = await grantedDir({ ...settings, activeDir: dirIndex ?? settings.activeDir });
  const sub = subFolder(settings, page);
  const pending = [];
  let failed = 0;
  for (const [i, url] of urls.entries()) {
    // 진행 표시. 확장 API 호출이라 긴 작업 중 서비스 워커가 잠들지 않게 하는 역할도 한다
    chrome.action.setBadgeBackgroundColor({ color: 'gray' });
    await chrome.action.setBadgeText({ text: `${i + 1}/${urls.length}` });
    try {
      const job = video
        ? { blob: await fetchVideo(url, `${i + 1}/${urls.length}`), base: applyNameRule(settings.nameRule, baseName(url), page.url), ext: 'mp4' }
        : await makeJob({ url, referer: page.url, tabId: page.tabId, frameId: page.frameId }, 'auto', settings);
      job.sub = sub;
      if (dir) await writeToDir(dir, job.base, job.ext, job.blob, job.sub);
      else pending.push(job);
    } catch (e) {
      console.error(url, e);
      failed++;
    }
  }
  if (pending.length) await openSaveWindow({ items: pending, folder: true });
  if (dir) flashBadge(String(urls.length - failed));
  else chrome.action.setBadgeText({ text: '' });
  return { saved: urls.length - failed, failed };
}

async function saveAll(info, tab) {
  const settings = await getSettings();
  const urls = await collect(tab.id, info.frameId ?? 0, false, settings.minSize, false);
  if (!urls.length) throw new Error(NONE);
  const { failed } = await saveUrls(urls, { tabId: tab.id, frameId: info.frameId ?? 0, url: info.frameUrl || info.pageUrl || tab.url, title: tab.title });
  if (failed) throw new Error(t('eBatch', urls.length, failed));
}

async function copyUrls(info, tab) {
  const urls = await collect(tab.id, info.frameId ?? 0, false, 0, true);
  if (!urls.length) throw new Error(NONE);
  flashBadge(String(urls.length));
}

// 페이지 안에서 실행되는 함수: 마우스가 올라가 있는 이미지의 주소
function hoverImageUrl() {
  const bg = (el) => getComputedStyle(el).backgroundImage.match(/url\("?([^")]+)"?\)/)?.[1];
  // 프레임 위에 있으면 그 프레임 쪽 결과를 쓴다
  if (window.__isaHover?.matches?.('iframe, frame')) return null;
  for (let el = window.__isaHover, depth = 0; el && el.nodeType === 1 && depth < 4; el = el.parentElement, depth++) {
    // 상위로 올라갈 때는 이미지가 하나뿐인 요소만 인정해 엉뚱한 이미지를 잡지 않는다
    const imgs = el.matches('img') ? [el] : el.querySelectorAll('img');
    const u = imgs.length === 1 ? (imgs[0].currentSrc || imgs[0].src) : imgs.length ? null : bg(el);
    try {
      if (u) return new URL(u, location.href).href;
    } catch {}
    if (imgs.length > 1) return null;
  }
  return null;
}

async function saveHover(tab) {
  const results = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: hoverImageUrl });
  const hit = results.find((r) => r.result);
  if (!hit) throw new Error(t('eNoHover'));
  await save({ menuItemId: 'auto', srcUrl: hit.result, frameId: hit.frameId }, tab);
}

// 페이지 안에서 실행되는 함수
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

async function markdown(tab, copy) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['md.js'] });
  if (!result?.markdown) throw new Error(t('eNoContent'));
  if (copy) {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, args: [result.markdown], func: copyText });
    return flashBadge('MD');
  }
  const settings = await getSettings();
  const job = { blob: new Blob([result.markdown], { type: 'text/markdown' }), base: sanitize(result.title) || 'page', ext: 'md', sub: subFolder(settings, tab) };
  if (await deliver([job])) flashBadge('OK');
}

async function toggleDragfree(tab) {
  if (!/^https?:/i.test(tab.url || '')) throw new Error(t('eUnavailable'));
  const host = new URL(tab.url).hostname;
  const settings = await getSettings();
  // 등록한 도메인은 하위 도메인에도 적용되므로 같은 기준으로 켜짐 여부를 본다
  const covers = (h) => host === h || host.endsWith(`.${h}`);
  if (settings.dragfreeExclude.some(covers)) throw new Error(t('eDragExcluded'));
  const on = !settings.dragfreeHosts.some(covers);
  settings.dragfreeHosts = on ? [...settings.dragfreeHosts, host] : settings.dragfreeHosts.filter((h) => !covers(h));
  await saveSettings(settings);
  flashBadge(on ? 'ON' : 'OFF');
}

// 이미지 선택 패널: 확장 창에서 원본 사이트 이미지를 미리보기로 띄우므로 Referer 를 페이지 주소로 맞춘다
// x: X 미디어탭 일괄 수집에서 연 패널. path 경로에서 모은 사진이 있으면 그것을 돌려준다
async function listImages(tab, x, path, kind) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [2],
    addRules: [{
      id: 2,
      priority: 3,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: tab.url }] },
      condition: { initiatorDomains: [chrome.runtime.id], resourceTypes: ['image'] }
    }]
  });
  const media = x && await listXMedia(tab, path, kind);
  if (media) return { ...media, pageUrl: tab.url, title: tab.title };
  return { urls: await collect(tab.id, null, true, 0, false), pageUrl: tab.url, title: tab.title };
}

const openPanel = (tab) => chrome.windows.create({ url: `panel.html?tab=${tab.id}`, type: 'popup', width: 900, height: 700, focused: true });

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const page = {
    saveall: () => saveAll(info, tab),
    urls: () => copyUrls(info, tab),
    panel: () => openPanel(tab),
    'cap-full': () => capture(tab, 'full'),
    'cap-area': () => capture(tab, 'area'),
    'md-save': () => markdown(tab, false),
    'x-video': () => saveXVideo(info, tab),
    'x-bulk': () => startXBulk(tab)
  };
  run(page[info.menuItemId] || (() => save(info, tab)));
});

chrome.commands.onCommand.addListener((command, tab) => {
  const commands = {
    'toggle-dragfree': () => toggleDragfree(tab),
    'save-hover': () => saveHover(tab),
    'capture-full': () => capture(tab, 'full'),
    'markdown-save': () => markdown(tab, false)
  };
  run(commands[command]);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg === 'menus') {
    buildMenus();
    return;
  }
  // 선택 영역 캡처의 뒷부분: 페이지의 덮개가 사각형을 보내온다
  if (msg.type === 'capture-rect') {
    run(() => captureRect(sender.tab, msg.rect, msg.vw));
    return;
  }
  // X 미디어탭 수집이 끝났다: 모은 사진으로 선택 패널을 연다
  if (msg.type === 'x-collected') {
    run(() => openXPanel(sender.tab.id, msg.path, msg.kind));
    return;
  }
  // 팝업이 UA 를 바꾼 뒤 탭을 새로고침하기 전에 규칙 반영이 끝나기를 기다린다
  if (msg.type === 'sync-ua') {
    syncUa().then(() => sendResponse(true));
    return true;
  }
  // 응답이 필요한 요청 (이미지 선택 패널)
  if (msg.type === 'list-images' || msg.type === 'save-urls') {
    (async () => {
      try {
        const tab = await chrome.tabs.get(msg.tabId);
        if (msg.type === 'list-images') return sendResponse(await listImages(tab, msg.x, msg.path, msg.kind));
        sendResponse(await saveUrls(msg.urls, { tabId: tab.id, frameId: 0, url: msg.pageUrl, title: msg.title }, msg.dir, msg.video));
      } catch (e) {
        console.error(e);
        sendResponse(msg.type === 'list-images' ? { urls: [], error: e.message } : { saved: 0, failed: msg.urls.length, error: e.message });
      }
    })();
    return true;
  }
  // 팝업 버튼. 팝업이 바로 닫히도록 응답 없이 진행한다
  (async () => {
    const tab = await chrome.tabs.get(msg.tabId);
    const tasks = {
      capture: () => capture(tab, msg.mode),
      markdown: () => markdown(tab, msg.copy),
      panel: () => openPanel(tab),
      'x-bulk': () => startXBulk(tab)
    };
    run(tasks[msg.type]);
  })();
});
