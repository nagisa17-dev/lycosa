// 우클릭/마우스 위치 요소 기억, 드래그/우클릭 해제, UA 값 전달을 맡는 콘텐츠 스크립트
addEventListener('contextmenu', (e) => { window.__isaTarget = e.target; }, true);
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

// 등록한 도메인과 그 하위 도메인에 적용한다
const matches = (hosts) => hosts.some((h) => location.hostname === h || location.hostname.endsWith(`.${h}`));

async function apply() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  free = matches(settings.dragfreeHosts || []);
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
