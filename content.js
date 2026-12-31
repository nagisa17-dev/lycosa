// 우클릭/마우스 위치 요소 기억, 드래그/우클릭 해제, UA 값 전달을 맡는 콘텐츠 스크립트
addEventListener('contextmenu', (e) => {
  window.__isaTarget = e.target;
  window.__isaPoint = [e.clientX, e.clientY];
}, true);
addEventListener('mouseover', (e) => { window.__isaHover = e.target; }, true);
// 마우스가 이 프레임을 벗어나면 잊는다
addEventListener('mouseout', (e) => { if (!e.relatedTarget) window.__isaHover = null; }, true);

// 드래그/우클릭 해제: 페이지보다 먼저 이벤트를 받아 페이지의 차단 코드가 실행되지 않게 한다
let free = false;
const stop = (e) => { if (free) e.stopImmediatePropagation(); };
for (const type of ['contextmenu', 'selectstart', 'copy', 'cut', 'dragstart']) addEventListener(type, stop, true);
addEventListener('keydown', (e) => {
  if (free && (e.ctrlKey || e.metaKey) && 'cxa'.includes(e.key.toLowerCase())) e.stopImmediatePropagation();
}, true);
const style = document.createElement('style');
style.textContent = '*,*::before,*::after{-webkit-user-select:text!important;user-select:text!important;-webkit-user-drag:auto!important;-webkit-touch-callout:default!important}';

// X 는 동영상 우클릭에 자체 메뉴를 띄워 브라우저 메뉴를 막는다. X 모듈이 켜져 있으면 동영상 위에서만 풀어 준다
let xVideo = false;
const overVideo = (e) => [...document.querySelectorAll('video')].some((v) => {
  const r = v.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
});
addEventListener('contextmenu', (e) => { if (xVideo && overVideo(e)) e.stopImmediatePropagation(); }, true);

// X 탭 기본값 설정을 x-tabs.js(페이지 세계)에 전달한다. 그쪽이 늦게 뜨면 다시 보내 달라고 요청해 온다
let xTabs = null;
const sendXTabs = () => { if (xTabs) dispatchEvent(new CustomEvent('isa-x-tabs', { detail: JSON.stringify(xTabs) })); };
addEventListener('isa-x-tabs-request', sendXTabs);

// 등록한 도메인과 그 하위 도메인에 적용한다
const matches = (hosts, name = location.hostname) => hosts.some((h) => name === h || name.endsWith(`.${h}`));
// 프레임 안이면 미적용 사이트인지 볼 때 맨 바깥 페이지의 도메인도 함께 본다
const topHost = location.ancestorOrigins.length ? [...location.ancestorOrigins].at(-1).replace(/^.*:\/\/|:\d+$/g, '') : location.hostname;

async function apply() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  const exclude = settings.dragfreeExclude || [];
  free = matches(settings.dragfreeHosts || []) && !matches(exclude) && !matches(exclude, topHost);
  const x = settings.xModule !== false && matches(['x.com', 'twitter.com']);
  xVideo = x;
  if (matches(['x.com', 'twitter.com'])) {
    xTabs = { posts: x && settings.xPostsAll !== false, media: x && settings.xMediaPhoto !== false };
    sendXTabs();
  }
  if (free) (document.head || document.documentElement).append(style);
  else style.remove();
  return settings;
}
chrome.storage.onChanged.addListener(apply);

apply().then((settings) => {
  const site = Object.entries(settings.uaSites || {}).find(([host, ua]) => ua && matches([host]));
  const ua = site ? site[1] : settings.uaGlobal;
  // ua-main.js 가 받아 navigator.userAgent 를 바꾼다
  if (ua) dispatchEvent(new CustomEvent('isa-ua', { detail: ua }));
});
