// X(x.com) 전용 기능을 맡는 서비스 워커 모듈: 응답 가로채기 스크립트 등록, 동영상 저장, 미디어탭 일괄 수집
import { getSettings, X_MATCHES, baseName, applyNameRule, xSizedUrl, xOrigUrl, t } from './common.js';
import { flashBadge, subFolder, deliver } from './sw-util.js';

let chain = Promise.resolve();

// 설정이 연달아 바뀌어도 겹쳐 돌지 않게 차례로 실행한다
export function syncX() {
  chain = chain.then(sync).catch((e) => console.error(e));
  return chain;
}

// X 모듈이 켜져 있을 때만 x.com 에 가로채기 스크립트를 넣는다
async function sync() {
  const { xModule } = await getSettings();
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ['isa-x'] });
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: ['isa-x'] });
  if (!xModule) return;
  await chrome.scripting.registerContentScripts([{
    id: 'isa-x',
    js: ['x-main.js', 'x-tabs.js'],
    matches: X_MATCHES,
    world: 'MAIN',
    runAt: 'document_start'
  }]);
}

// 페이지 안에서 실행되는 함수: 우클릭한 자리의 동영상을 찾을 단서 { poster, tweetId }
// 우클릭한 자리를 모르면(확장 설치·갱신 전에 열린 탭) { reload: true }, 그 자리에 동영상이 없으면 null
function xVideoHint() {
  if (!window.__isaPoint) return { reload: true };
  // 겹쳐 있으면 가장 위에 보이는 동영상을 고른다 (크게 보기 창 아래에 타임라인 동영상이 남아 있는 경우)
  const video = document.elementsFromPoint(...window.__isaPoint).find((el) => el.matches('video'));
  if (!video) return null;
  const href = video.closest('article')?.querySelector('a[href*="/status/"]')?.getAttribute('href') || location.pathname;
  return { poster: video.poster, tweetId: href.match(/\/status\/(\d+)/)?.[1] || '' };
}

// 페이지 세계에서 실행되는 함수: 보관소에서 미디어를 찾는다. 보관소가 없으면 null
function xFind(hint) {
  return window.__isaX ? { media: window.__isaX.find(hint) } : null;
}

// 가장 높은 화질의 mp4. 없으면 undefined
const bestVariant = (media) => media.variants.reduce((a, b) => (b.bitrate > a.bitrate ? b : a), media.variants[0]);

// 받는 동안 배지에 진행률(label 을 주면 그 글자)을 보여 준다. 확장 API 호출이라 긴 다운로드 중 서비스 워커가 잠들지 않게 하는 역할도 한다
export async function fetchVideo(url, label) {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(t('eFetch'));
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  let shown = '';
  let touched = Date.now();
  chrome.action.setBadgeBackgroundColor({ color: 'gray' });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    // 길이를 모르면 진행 중이라는 표시만 한다
    const text = label || (total ? `${Math.floor(got * 100 / total)}%` : '...');
    if (text !== shown || Date.now() - touched > 20000) {
      // 표시가 그대로여도 20초마다 한 번은 확장 API 를 불러 서비스 워커가 잠들지 않게 한다
      await chrome.action.setBadgeText({ text: shown = text });
      touched = Date.now();
    }
  }
  return new Blob(chunks, { type: 'video/mp4' });
}

// 우클릭한 X 동영상을 가장 높은 화질의 mp4 로 저장한다
export async function saveXVideo(info, tab) {
  const frameIds = [info.frameId ?? 0];
  const [{ result: hint }] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds }, func: xVideoHint });
  if (!hint) throw new Error(t('eXNoVideo'));
  if (hint.reload) throw new Error(t('eXReload'));
  const [{ result: found }] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds }, world: 'MAIN', args: [hint], func: xFind });
  if (!found) throw new Error(t('eXReload'));
  const best = found.media && bestVariant(found.media);
  if (!best) throw new Error(t('eXNoVideo'));
  const settings = await getSettings();
  const blob = await fetchVideo(best.url);
  const job = { blob, base: applyNameRule(settings.nameRule, baseName(best.url), tab.url), ext: 'mp4', sub: subFolder(settings, tab) };
  if (await deliver([job])) flashBadge('OK');
  else chrome.action.setBadgeText({ text: '' });
}

// 일괄 수집: 스크롤 간격, 페이지 높이가 이만큼 연속으로 그대로면 끝, 이만큼 모이면 멈춤
const SCROLL_MS = 1500;
const IDLE_ROUNDS = 3;
const PHOTO_LIMIT = 2000;

// kind: 'photo' 또는 'video'
export const openXPanel = (tabId, path, kind) =>
  chrome.windows.create({ url: `panel.html?tab=${tabId}&x=1&kind=${kind}&path=${encodeURIComponent(path)}`, type: 'popup', width: 900, height: 700, focused: true });

// 페이지 세계에서 실행되는 함수: 그 경로에서 받은 항목. 보관소가 없으면 null
function xList(path) {
  return window.__isaX ? window.__isaX.list(path || location.pathname) : null;
}

async function readStore(tab, path) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', args: [path || ''], func: xList });
  return result;
}

// path(없으면 탭의 현재 경로)에서 받은 사진 또는 동영상(kind). 없으면 null
// 사진: 저장은 원본 주소, 미리보기는 작은 주소. 동영상: 저장은 가장 높은 화질의 mp4, 미리보기는 대표 이미지
export async function listXMedia(tab, path, kind) {
  const video = kind === 'video';
  const meta = {};
  for (const item of (await readStore(tab, path)) || []) {
    for (const m of item.media) {
      if ((m.type !== 'photo') !== video) continue;
      const url = video ? bestVariant(m)?.url : xOrigUrl(m.url);
      if (url) meta[url] = { thumb: video ? m.url : xSizedUrl(m.url, 'small'), w: m.w, h: m.h };
    }
  }
  const urls = Object.keys(meta);
  return urls.length ? { urls, meta, video } : null;
}

// 페이지 안에서 실행되는 함수: 진행 표시를 띄우고 끝까지(또는 멈출 때까지) 자동으로 스크롤한다
function xCollect(label, doneLabel, kind, count, ms, idleRounds, limit) {
  if (document.getElementById('__isa_x')) return;
  const start = location.pathname;
  const box = document.createElement('div');
  box.id = '__isa_x';
  box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;gap:10px;align-items:center;padding:10px 14px;border-radius:6px;background:#222;color:#fff;font:13px system-ui,sans-serif';
  const text = document.createElement('span');
  const done = document.createElement('button');
  done.id = '__isa_x_done';
  done.textContent = doneLabel;
  box.append(text, done);
  document.documentElement.append(box);

  const show = () => { text.textContent = label.replace('{n}', count); };
  const onCount = (e) => {
    count = e.detail[kind];
    show();
  };
  addEventListener('isa-x-count', onCount);
  show();

  let idle = 0;
  let last = 0;
  const finish = () => {
    clearInterval(timer);
    removeEventListener('isa-x-count', onCount);
    box.remove();
    chrome.runtime.sendMessage({ type: 'x-collected', path: start, kind });
  };
  done.onclick = finish;
  const timer = setInterval(() => {
    const height = document.documentElement.scrollHeight;
    idle = height === last ? idle + 1 : 0;
    last = height;
    // 다른 화면으로 넘어갔거나, 더 늘어나지 않거나, 상한에 닿으면 끝낸다
    if (location.pathname !== start || idle >= idleRounds || count >= limit) return finish();
    scrollTo(0, height);
  }, ms);
}

// 프로필 미디어탭에서 스크롤하며 사진(동영상 탭이면 동영상)을 모은다. 끝나면 페이지가 x-collected 를 보내고 선택 패널이 열린다
export async function startXBulk(tab) {
  const url = new URL(tab.url);
  const path = url.pathname;
  if (!/^\/[^/]+\/media\/?$/.test(path)) throw new Error(t('eXNotMedia'));
  const kind = url.searchParams.get('filter') === 'video' ? 'video' : 'photo';
  const store = await readStore(tab, path);
  // 보관소가 없는 탭(모듈을 켜기 전에 열린 탭)은 스크롤해도 모을 수 없으므로 바로 기존 패널로 넘긴다
  if (!store) return openXPanel(tab.id, path, kind);
  const count = store.reduce((n, item) => n + item.media.filter((m) => (m.type === 'photo') === (kind === 'photo')).length, 0);
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [t(kind === 'video' ? 'xCollectingVideo' : 'xCollecting', '{n}'), t('xDone'), kind, count, SCROLL_MS, IDLE_ROUNDS, PHOTO_LIMIT],
    func: xCollect
  });
}
