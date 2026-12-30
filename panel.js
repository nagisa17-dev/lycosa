// 페이지 이미지를 격자로 보여주고 골라서 저장하거나 주소를 복사하는 선택 패널
import { getSettings, getDirs, addDir, t, applyI18n } from './common.js';

applyI18n();
document.title = t('pTitle');

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const tabId = Number(params.get('tab'));
$('minSize').value = (await getSettings()).minSize;
// meta: X 미디어탭에서 모은 사진·동영상의 미리보기 주소와 원본 크기 (그 밖에는 없다). video: 목록이 X 동영상이다
const { urls, meta = {}, video, pageUrl, title } = await chrome.runtime.sendMessage({ type: 'list-images', tabId, x: params.has('x'), path: params.get('path'), kind: params.get('kind') });

// Shift+클릭 범위 선택의 기준이 되는, 마지막으로 누른 타일
let anchor = null;

const tiles = urls.map((url) => {
  const tile = document.createElement('div');
  tile.className = 'tile';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = true;
  const img = document.createElement('img');
  const size = document.createElement('div');
  size.className = 'note';
  const info = meta[url];
  // 원본 크기를 알면 그것을, 모르면 미리보기의 크기를 쓴다
  const dims = () => (info?.w ? [info.w, info.h] : [img.naturalWidth, img.naturalHeight]);
  const item = { url, tile, box, dims };

  img.onload = () => {
    size.textContent = (video ? `${t('pVideo')} ` : '') + dims().join(' x ');
    filter();
  };
  img.onerror = () => (size.textContent = t('pPreviewFail'));
  img.src = info?.thumb || url;

  tile.onclick = (e) => {
    if (e.target !== box) box.checked = !box.checked;
    // Shift 를 누른 채 누르면 마지막으로 누른 타일부터 여기까지를 같은 상태로 맞춘다
    const shown = visible();
    const from = shown.indexOf(anchor);
    const to = shown.indexOf(item);
    if (e.shiftKey && from >= 0) {
      for (const it of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) it.box.checked = box.checked;
    }
    anchor = item;
    count();
  };
  tile.append(box, img, size);
  return item;
});

const visible = () => tiles.filter((t) => !t.tile.hidden);
const selected = () => visible().filter((t) => t.box.checked).map((t) => t.url);

function count() {
  $('count').textContent = t('pCount', selected().length, visible().length);
}

function filter() {
  const min = Number($('minSize').value) || 0;
  for (const { tile, dims } of tiles) {
    // 크기를 모르는 이미지(너비 0)는 숨기지 않는다
    const [w, h] = dims();
    tile.hidden = w > 0 && (w < min || h < min);
  }
  count();
}

function setAll(checked) {
  for (const { box } of visible()) box.checked = checked;
  count();
}

// 저장 위치: 등록한 폴더 중에서 고른다. 고른 폴더는 이 패널의 저장에만 쓰고 기본 폴더는 바꾸지 않는다
let dirs = await getDirs();
let chosen = String((await getSettings()).activeDir);
function showDirs() {
  $('dir').replaceChildren(...dirs.map((d, i) => new Option(d.name, i)), new Option(t('pPickDir'), 'pick'));
  $('dir').value = dirs.length ? chosen : 'pick';
}
showDirs();

// 새 폴더를 골라 등록한다. 등록되면 true
async function pickDir() {
  try {
    chosen = String(await addDir(await showDirectoryPicker({ id: 'imgsave', mode: 'readwrite' })));
    dirs = await getDirs();
    return true;
  } catch (e) {
    if (e.name !== 'AbortError') $('status').textContent = e.message;
    return false;
  } finally {
    showDirs();
  }
}

$('dir').onchange = () => {
  if ($('dir').value === 'pick') pickDir();
  else chosen = $('dir').value;
};

$('minSize').oninput = filter;
$('all').onclick = () => setAll(true);
$('none').onclick = () => setAll(false);

$('save').onclick = async () => {
  const list = selected();
  if (!list.length) return;
  $('save').disabled = true;
  let progress;
  try {
    // 등록한 폴더가 없으면 여기서 고르게 한다
    if (!dirs.length && !(await pickDir())) return;
    // 폴더 권한이 풀려 있으면 이 클릭으로 다시 허용받는다
    const dir = dirs[chosen];
    if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') {
      $('status').textContent = t('sDenied');
      return;
    }
    $('status').textContent = t('pSaving');
    // 서비스 워커가 배지에 적는 진행 상황(3/20)을 옮겨 보여 준다
    progress = setInterval(async () => {
      $('status').textContent = `${t('pSaving')} ${await chrome.action.getBadgeText({})}`;
    }, 500);
    const res = await chrome.runtime.sendMessage({ type: 'save-urls', urls: list, tabId, pageUrl, title, dir: Number(chosen), video });
    clearInterval(progress);
    $('status').textContent = t('pSaved', res.saved)
      + (res.failed ? `, ${t('pFailed', res.failed)}` : '')
      + (res.error ? ` (${res.error})` : '');
  } finally {
    clearInterval(progress);
    $('save').disabled = false;
  }
};

$('copy').onclick = async () => {
  const list = selected();
  await navigator.clipboard.writeText(list.join('\n'));
  $('status').textContent = t('pCopied', list.length);
};

$('grid').replaceChildren(...(tiles.length ? tiles.map((t) => t.tile) : [t('pEmpty')]));
count();
