// 서비스 워커 공용: 배지 표시, 고정 폴더 확인, 저장 작업 전달
import { getSettings, idbSet, getDirs, writeToDir, sanitize, t } from './common.js';

export const TITLE = `Lycosa v${chrome.runtime.getManifest().version}`;
let badgeTimer;

export function flashBadge(text) {
  chrome.action.setBadgeBackgroundColor({ color: 'green' });
  chrome.action.setBadgeText({ text });
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(async () => {
    if ((await chrome.action.getBadgeText({})) === text) chrome.action.setBadgeText({ text: '' });
  }, 2500);
}

// 작업을 실행하고 결과를 배지와 아이콘 제목으로 알린다
export async function run(task) {
  try {
    await task();
    // 이전 오류 표시 해제
    if ((await chrome.action.getBadgeText({})) === 'ERR') chrome.action.setBadgeText({ text: '' });
    chrome.action.setTitle({ title: TITLE });
  } catch (e) {
    console.error(e);
    chrome.action.setBadgeBackgroundColor({ color: 'red' });
    chrome.action.setBadgeText({ text: 'ERR' });
    chrome.action.setTitle({ title: `${TITLE} - ${t('errLabel')}: ${e.message}` });
  }
}

// 현재 고정 폴더. 지정되지 않았거나 권한이 풀렸으면 null
export async function grantedDir(settings) {
  const dir = (await getDirs())[settings.activeDir];
  return dir && (await dir.queryPermission({ mode: 'readwrite' })) === 'granted' ? dir : null;
}

// 설정에 따른 하위 폴더 이름. page: { url, title }
export function subFolder(settings, page) {
  if (settings.subfolder === 'title') return sanitize(page.title || '');
  if (settings.subfolder === 'host') {
    try { return new URL(page.url).hostname; } catch {}
  }
  return '';
}

// 사용자 클릭이 필요한 경우(폴더 선택, 권한 허용, 저장 대화상자) 저장 창으로 넘긴다
// job: { items: [{ blob, base, ext, sub }], pickDir, folder }
export async function openSaveWindow(job) {
  const key = `pending:${Date.now()}`;
  await idbSet(key, job);
  await chrome.windows.create({ url: `save.html?k=${encodeURIComponent(key)}`, type: 'popup', width: 440, height: 300, focused: true });
}

// 저장 작업을 고정 폴더에 바로 쓰거나 저장 창으로 넘긴다. 바로 썼으면 true
// pickDir: 새 폴더를 고르게 한다. folder: 저장 방식 설정과 무관하게 폴더에 저장한다
export async function deliver(items, { pickDir = false, folder = false } = {}) {
  const settings = await getSettings();
  if ((settings.mode === 'folder' || folder) && !pickDir) {
    const dir = await grantedDir(settings);
    if (dir) {
      try {
        for (const it of items) await writeToDir(dir, it.base, it.ext, it.blob, it.sub);
        return true;
      } catch (e) {
        // 폴더가 삭제/이동된 경우 등: 창에서 다시 선택하게 한다
        console.error(e);
      }
    }
  }
  await openSaveWindow({ items, pickDir, folder });
  return false;
}
