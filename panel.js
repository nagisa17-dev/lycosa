// 페이지 이미지를 격자로 보여주고 골라서 저장하거나 주소를 복사하는 선택 패널
import { getSettings, t, applyI18n } from './common.js';

applyI18n();
document.title = t('pTitle');

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const tabId = Number(params.get('tab'));
$('minSize').value = (await getSettings()).minSize;
// meta: X 미디어탭에서 모은 사진의 미리보기 주소와 원본 크기 (그 밖에는 없다)
const { urls, meta = {}, pageUrl, title } = await chrome.runtime.sendMessage({ type: 'list-images', tabId, x: params.has('x'), path: params.get('path') });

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
    size.textContent = dims().join(' x ');
    filter();
  };
  img.onerror = () => (size.textContent = t('pPreviewFail'));
  img.src = info?.thumb || url;

  tile.onclick = (e) => {
    if (e.target !== box) box.checked = !box.checked;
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

$('minSize').oninput = filter;
$('all').onclick = () => setAll(true);
$('none').onclick = () => setAll(false);

$('save').onclick = async () => {
  const list = selected();
  if (!list.length) return;
  $('save').disabled = true;
  $('status').textContent = t('pSaving');
  const res = await chrome.runtime.sendMessage({ type: 'save-urls', urls: list, tabId, pageUrl, title });
  $('save').disabled = false;
  $('status').textContent = t('pSaved', res.saved)
    + (res.failed ? `, ${t('pFailed', res.failed)}` : '')
    + (res.error ? ` (${res.error})` : '');
};

$('copy').onclick = async () => {
  const list = selected();
  await navigator.clipboard.writeText(list.join('\n'));
  $('status').textContent = t('pCopied', list.length);
};

$('grid').replaceChildren(...(tiles.length ? tiles.map((t) => t.tile) : [t('pEmpty')]));
count();
