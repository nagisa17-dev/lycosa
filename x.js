// X(x.com) 전용 기능을 맡는 서비스 워커 모듈: 응답 가로채기 스크립트 등록, 동영상 저장
import { getSettings, X_MATCHES, baseName, applyNameRule, t } from './common.js';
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
    js: ['x-main.js'],
    matches: X_MATCHES,
    world: 'MAIN',
    runAt: 'document_start'
  }]);
}

// 페이지 안에서 실행되는 함수: 우클릭한 자리의 동영상을 찾을 단서 { poster, tweetId }
function xVideoHint() {
  const [x, y] = window.__isaPoint || [];
  const video = [...document.querySelectorAll('video')].find((v) => {
    const r = v.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  });
  if (!video) return null;
  const href = video.closest('article')?.querySelector('a[href*="/status/"]')?.getAttribute('href') || location.pathname;
  return { poster: video.poster, tweetId: href.match(/\/status\/(\d+)/)?.[1] || '' };
}

// 페이지 세계에서 실행되는 함수: 보관소에서 미디어를 찾는다. 보관소가 없으면 null
function xFind(hint) {
  return window.__isaX ? { media: window.__isaX.find(hint) } : null;
}

// 받는 동안 배지에 진행률을 보여 준다. 확장 API 호출이라 긴 다운로드 중 서비스 워커가 잠들지 않게 하는 역할도 한다
async function fetchVideo(url) {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(t('eFetch'));
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  let shown = -1;
  chrome.action.setBadgeBackgroundColor({ color: 'gray' });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    const pct = total ? Math.floor(got * 100 / total) : 0;
    if (total && pct !== shown) await chrome.action.setBadgeText({ text: `${shown = pct}%` });
  }
  return new Blob(chunks, { type: 'video/mp4' });
}

// 우클릭한 X 동영상을 가장 높은 화질의 mp4 로 저장한다
export async function saveXVideo(info, tab) {
  const frameIds = [info.frameId ?? 0];
  const [{ result: hint }] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds }, func: xVideoHint });
  if (!hint) throw new Error(t('eXNoVideo'));
  const [{ result: found }] = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds }, world: 'MAIN', args: [hint], func: xFind });
  if (!found) throw new Error(t('eXReload'));
  const best = found.media?.variants.reduce((a, b) => (b.bitrate > a.bitrate ? b : a), found.media.variants[0]);
  if (!best) throw new Error(t('eXNoVideo'));
  const settings = await getSettings();
  const blob = await fetchVideo(best.url);
  const job = { blob, base: applyNameRule(settings.nameRule, baseName(best.url), tab.url), ext: 'mp4', sub: subFolder(settings, tab) };
  if (await deliver([job])) flashBadge('OK');
  else chrome.action.setBadgeText({ text: '' });
}
