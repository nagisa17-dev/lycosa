// User-Agent 설정을 요청 헤더 규칙과 페이지 스크립트 등록으로 반영하는 서비스 워커 모듈
import { getSettings } from './common.js';

const TYPES = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'];

// Chrome 이 따로 보내는 브라우저 정보 헤더도 지워야 UA 와 어긋나지 않는다
const action = (ua) => ({
  type: 'modifyHeaders',
  requestHeaders: [
    { header: 'user-agent', operation: 'set', value: ua },
    ...['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform'].map((header) => ({ header, operation: 'remove' }))
  ],
  // 페이지의 첫 스크립트보다 먼저 값을 알 수 있도록 응답 헤더에도 실어 보낸다 (ua-main.js 가 읽는다)
  responseHeaders: [{ header: 'server-timing', operation: 'append', value: `isa-ua;desc="${ua.replace(/[\\"]/g, '\\$&')}"` }]
});

let chain = Promise.resolve();

// 설정이 연달아 바뀌어도 겹쳐 돌지 않게 차례로 실행한다
export function syncUa() {
  chain = chain.then(sync).catch((e) => console.error(e));
  return chain;
}

async function sync() {
  const settings = await getSettings();
  const sites = Object.entries(settings.uaSites).filter(([, ua]) => ua);
  const rules = [];
  let id = 1000;
  if (settings.uaGlobal) rules.push({ id: id++, priority: 1, action: action(settings.uaGlobal), condition: { resourceTypes: TYPES } });
  for (const [host, ua] of sites) {
    // 그 사이트로 가는 요청과 그 사이트 페이지가 보내는 요청 모두에 적용한다
    // 다른 사이트로 넘어가는 페이지 이동에는 적용하지 않도록 뒤 규칙에서는 main_frame 을 뺀다
    rules.push({ id: id++, priority: 3, action: action(ua), condition: { requestDomains: [host], resourceTypes: TYPES } });
    rules.push({ id: id++, priority: 2, action: action(ua), condition: { initiatorDomains: [host], resourceTypes: TYPES.filter((t) => t !== 'main_frame') } });
  }
  const old = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: rules });

  // navigator.userAgent 를 바꾸는 스크립트는 필요한 사이트에만 넣는다
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ['isa-ua'] });
  if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: ['isa-ua'] });
  if (!rules.length) return;
  await chrome.scripting.registerContentScripts([{
    id: 'isa-ua',
    js: ['ua-main.js'],
    matches: settings.uaGlobal ? ['<all_urls>'] : sites.map(([host]) => (/^[\d.]+$|:/.test(host) ? `*://${host}/*` : `*://*.${host}/*`)),
    world: 'MAIN',
    runAt: 'document_start',
    allFrames: true
  }]);
}
