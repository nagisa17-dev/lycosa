// 설정, IndexedDB, 형식 판별, 변환, 파일 쓰기 공용 함수
// 현재 언어의 문구. 치환값은 $1, $2 자리에 들어간다
export const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String));
// data-i18n 속성이 있는 요소에 문구를 채운다 (확장 페이지용)
export function applyI18n() {
  document.documentElement.lang = chrome.i18n.getUILanguage();
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
}
// 썸네일 주소를 원본 주소로 바꾸는 기본 규칙: 아마존 크기 표기, Shopify _300x300, 쿼리 문자열 제거
export const DEFAULT_RULES = [
  '(/images/I/[^./]+)\\.[^/]*(\\.\\w+)$ => $1$2',
  '_(?:\\d+x\\d*|\\d*x\\d+)(?=\\.\\w+(?:\\?|$)) => ',
  '\\?.*$ => '
].join('\n');

// 자주 쓰는 User-Agent 템플릿 기본 목록. 한 줄에 '이름 | UA'
export const DEFAULT_UA = [
  'iPhone Safari | Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  'Android Chrome | Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  'iPad Safari | Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  'Windows Chrome | Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  'Mac Safari | Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  'Windows Firefox | Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  'Googlebot | Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
].join('\n');

export function parseUaTemplates(text) {
  return text.split('\n').map((line) => {
    const i = line.indexOf('|');
    return i < 0 ? null : { name: line.slice(0, i).trim(), ua: line.slice(i + 1).trim() };
  }).filter((t) => t && t.name && t.ua);
}

export const DEFAULTS = {
  mode: 'folder',
  jpgQuality: 92,
  map: { avif: 'png', webp: 'png', jpeg: 'keep', png: 'keep', gif: 'keep', bmp: 'keep', svg: 'keep', other: 'keep' },
  nameRule: '{name}',
  hires: true,
  hiresRules: DEFAULT_RULES,
  activeDir: 0,
  captureFormat: 'png',
  subfolder: 'none',
  minSize: 100,
  dragfreeHosts: [],
  dragfreeExclude: [],
  uaTemplates: DEFAULT_UA,
  uaSites: {},
  uaGlobal: '',
  xModule: true,
  xPostsAll: true,
  xMediaPhoto: true
};

// X 전용 기능을 적용하는 주소
export const X_MATCHES = ['*://x.com/*', '*://*.x.com/*', '*://twitter.com/*', '*://*.twitter.com/*'];
export const isX = (url) => {
  try { return /(^|\.)(x|twitter)\.com$/.test(new URL(url).hostname); } catch { return false; }
};

export const EXT = { png: 'png', jpeg: 'jpg', gif: 'gif', webp: 'webp', avif: 'avif', bmp: 'bmp', svg: 'svg' };

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export async function getSettings() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  return { ...DEFAULTS, ...settings, map: { ...DEFAULTS.map, ...settings.map } };
}

export function saveSettings(s) {
  return chrome.storage.local.set({ settings: s });
}

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('lycosa', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export const idbGet = (key) => idb('readonly', (s) => s.get(key));
export const idbSet = (key, value) => idb('readwrite', (s) => s.put(value, key));
export const idbDel = (key) => idb('readwrite', (s) => s.delete(key));

export function detectFormat(b) {
  const ascii = (from, to) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (ascii(0, 4) === 'GIF8') return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(4, 8) === 'ftyp' && /avif|avis/.test(ascii(8, 128))) return 'avif';
  if (ascii(0, 2) === 'BM') return 'bmp';
  if (new TextDecoder().decode(b).includes('<svg')) return 'svg';
  return 'other';
}

export async function convert(blob, target, jpgQuality) {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (target === 'jpg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0);
  return canvas.convertToBlob({ type: MIME[target], quality: jpgQuality / 100 });
}

export const sanitize = (name) => name.replace(/\p{Cf}/gu, '').replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').trim().slice(0, 100).replace(/[. ]+$/, '');

export function baseName(srcUrl) {
  if (/^(data|blob):/i.test(srcUrl)) return 'image';
  let name = new URL(srcUrl).pathname.split('/').pop();
  try { name = decodeURIComponent(name); } catch {}
  return sanitize(name.replace(/\.[^.]*$/, '')) || 'image';
}

// 파일명 규칙 적용. {n} 은 저장 시점에 폴더에서 비어 있는 번호로 채우므로 그대로 둔다
export function applyNameRule(rule, name, pageUrl) {
  let host = '';
  try { host = new URL(pageUrl).hostname; } catch {}
  const d = new Date();
  const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return sanitize((rule || '{name}').replaceAll('{name}', name).replaceAll('{host}', host).replaceAll('{date}', date)) || 'image';
}

// 원본 해상도 주소 규칙 적용. 한 줄에 '정규식 => 바꿀 내용'
export function hiresUrl(url, rules) {
  if (!/^https?:/i.test(url)) return url;
  for (const line of rules.split('\n')) {
    const i = line.indexOf('=>');
    if (i < 0) continue;
    try { url = url.replace(new RegExp(line.slice(0, i).trim()), line.slice(i + 2).trim()); } catch {}
  }
  return url;
}

// X 이미지 주소(pbs.twimg.com/media/...)의 크기 이름만 바꾼다. 형식은 유지한다. X 이미지 주소가 아니면 null
export function xSizedUrl(url, name) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const m = u.hostname === 'pbs.twimg.com' && u.pathname.match(/^(\/media\/[^.:/]+)(?:\.(\w+))?(?::\w+)?$/);
  if (!m) return null;
  return `https://pbs.twimg.com${m[1]}?format=${u.searchParams.get('format') || m[2] || 'jpg'}&name=${name}`;
}

export const xOrigUrl = (url) => xSizedUrl(url, 'orig');

// 네이버 블로그 이미지(postfiles.pstatic.net)의 원본 주소. 네이버 이미지 주소가 아니면 null
// 크기는 type 으로 정해지고, type 을 떼면 100px 짜리가 오므로 일반 규칙(쿼리 삭제)을 쓰면 안 된다
export function naverOrigUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname !== 'postfiles.pstatic.net') return null;
    u.search = '?type=w3840';
    return u.href;
  } catch {
    return null;
  }
}

// 등록된 고정 폴더 목록 (v1.2 이전의 단일 폴더 설정을 이어받는다)
export async function getDirs() {
  const dirs = await idbGet('dirs');
  if (dirs) return dirs;
  const old = await idbGet('dirHandle');
  return old ? [old] : [];
}

const notifyMenus = () => chrome.runtime.sendMessage('menus').catch(() => {});

export async function setActiveDir(i) {
  await saveSettings({ ...(await getSettings()), activeDir: i });
  notifyMenus();
}

export async function addDir(handle) {
  const dirs = await getDirs();
  let i = 0;
  while (i < dirs.length && !(await dirs[i].isSameEntry(handle))) i++;
  dirs[i] = handle;
  await idbSet('dirs', dirs);
  await setActiveDir(i);
  return i;
}

export async function removeDir(i) {
  const dirs = await getDirs();
  dirs.splice(i, 1);
  await idbSet('dirs', dirs);
  const { activeDir } = await getSettings();
  await setActiveDir(i < activeDir ? activeDir - 1 : i === activeDir ? 0 : activeDir);
}

// sub 가 있으면 고정 폴더 아래 그 이름의 하위 폴더에 저장한다
export async function writeToDir(dirHandle, base, ext, blob, sub) {
  if (sub) dirHandle = await dirHandle.getDirectoryHandle(sub, { create: true });
  const exists = async (name) => {
    try {
      await dirHandle.getFileHandle(name);
      return true;
    } catch (e) {
      if (e.name === 'NotFoundError') return false;
      // 같은 이름의 폴더가 있으면 사용 중으로 본다
      if (e.name === 'TypeMismatchError') return true;
      throw e;
    }
  };
  let name;
  if (base.includes('{n}')) {
    // 순번은 확장자와 무관하게 폴더에서 아직 쓰지 않은 가장 작은 번호
    const stems = new Set();
    for await (const n of dirHandle.keys()) stems.add(n.replace(/\.[^.]*$/, ''));
    let n = 1;
    let stem;
    while (stems.has(stem = base.replaceAll('{n}', String(n).padStart(2, '0')))) n++;
    name = `${stem}.${ext}`;
  } else {
    name = `${base}.${ext}`;
    for (let i = 1; await exists(name); i++) name = `${base} (${i}).${ext}`;
  }
  await writeToFileHandle(await dirHandle.getFileHandle(name, { create: true }), blob);
  return name;
}

export async function writeToFileHandle(fileHandle, blob) {
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
}
