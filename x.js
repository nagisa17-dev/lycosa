// X(x.com) 전용 기능을 맡는 서비스 워커 모듈: 응답 가로채기 스크립트 등록
import { getSettings, X_MATCHES } from './common.js';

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
