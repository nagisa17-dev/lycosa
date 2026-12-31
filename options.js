// 저장 방식, 저장 폴더, 형식 매핑, 품질, 파일명, 원본 주소 규칙을 설정하는 옵션 페이지
import { getSettings, saveSettings, DEFAULT_RULES, DEFAULT_UA, getDirs, addDir, removeDir, setActiveDir, t, applyI18n } from './common.js';

applyI18n();
document.title = document.getElementById('title').textContent = t('oTitle', `Lycosa v${chrome.runtime.getManifest().version}`);

const $ = (id) => document.getElementById(id);
let settings = await getSettings();
let timer;

async function persist() {
  await saveSettings(settings);
  flash();
}

function flash() {
  $('saved').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('saved').hidden = true), 1500);
}

async function showDirs() {
  const dirs = await getDirs();
  const rows = await Promise.all(dirs.map(async (dir, i) => {
    const granted = (await dir.queryPermission({ mode: 'readwrite' })) === 'granted';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'activeDir';
    radio.checked = i === settings.activeDir;
    radio.onchange = () => changeDirs(() => setActiveDir(i));

    const label = document.createElement('label');
    label.style.display = 'inline';
    label.append(radio, ` ${dir.name}`);

    const row = document.createElement('p');
    row.append(label, ` (${granted ? t('oGranted') : t('oRegrant')}) `);
    if (!granted) {
      const grant = document.createElement('button');
      grant.textContent = t('oGrantBtn');
      grant.onclick = async () => {
        await dir.requestPermission({ mode: 'readwrite' });
        showDirs();
      };
      row.append(grant, ' ');
    }
    const del = document.createElement('button');
    del.textContent = t('oDelete');
    del.onclick = () => changeDirs(() => removeDir(i));
    row.append(del);
    return row;
  }));
  $('dirs').replaceChildren(...(rows.length ? rows : [t('oNoDirs')]));
}

// 폴더 도우미가 activeDir 를 직접 바꾸므로 설정을 다시 읽는다
async function changeDirs(change) {
  await change();
  settings = await getSettings();
  flash();
  showDirs();
}

for (const radio of document.querySelectorAll('input[name="mode"]')) {
  radio.checked = radio.value === settings.mode;
  radio.onchange = () => {
    settings.mode = radio.value;
    persist();
  };
}

$('addDir').onclick = async () => {
  let handle;
  try {
    handle = await showDirectoryPicker({ id: 'imgsave', mode: 'readwrite' });
  } catch (e) {
    if (e.name === 'AbortError') return;
    throw e;
  }
  changeDirs(() => addDir(handle));
};

const formats = { avif: 'AVIF', webp: 'WebP', jpeg: 'JPEG', png: 'PNG', gif: 'GIF', bmp: 'BMP', svg: 'SVG', other: t('oOther') };
const targets = { keep: t('oKeep'), png: 'PNG', jpg: 'JPG', webp: 'WebP' };
for (const [fmt, label] of Object.entries(formats)) {
  const row = $('map').insertRow();
  row.insertCell().textContent = label;
  const select = document.createElement('select');
  for (const [value, text] of Object.entries(targets)) select.add(new Option(text, value));
  select.value = settings.map[fmt];
  select.onchange = () => {
    settings.map[fmt] = select.value;
    persist();
  };
  row.insertCell().append(select);
}

$('quality').value = settings.jpgQuality;
$('quality').onchange = () => {
  const q = Math.min(100, Math.max(1, Math.round(Number($('quality').value)) || 92));
  $('quality').value = q;
  settings.jpgQuality = q;
  persist();
};

$('nameRule').value = settings.nameRule;
$('nameRule').onchange = () => {
  settings.nameRule = $('nameRule').value.trim() || '{name}';
  $('nameRule').value = settings.nameRule;
  persist();
};

$('hires').checked = settings.hires;
$('hires').onchange = () => {
  settings.hires = $('hires').checked;
  persist();
};

for (const id of ['xModule', 'xPostsAll', 'xMediaPhoto']) {
  $(id).checked = settings[id];
  $(id).onchange = () => {
    settings[id] = $(id).checked;
    persist();
  };
}

$('hiresRules').value = settings.hiresRules;
$('hiresRules').onchange = () => {
  settings.hiresRules = $('hiresRules').value;
  persist();
};
$('resetRules').onclick = () => {
  $('hiresRules').value = settings.hiresRules = DEFAULT_RULES;
  persist();
};

for (const id of ['captureFormat', 'subfolder']) {
  $(id).value = settings[id];
  $(id).onchange = () => {
    settings[id] = $(id).value;
    persist();
  };
}

$('minSize').value = settings.minSize;
$('minSize').onchange = () => {
  settings.minSize = Math.max(0, Math.round(Number($('minSize').value)) || 0);
  $('minSize').value = settings.minSize;
  persist();
};

$('uaTemplates').value = settings.uaTemplates;
$('uaTemplates').onchange = () => {
  settings.uaTemplates = $('uaTemplates').value;
  persist();
};
$('resetUa').onclick = () => {
  $('uaTemplates').value = settings.uaTemplates = DEFAULT_UA;
  persist();
};

function showHosts() {
  $('dragfreeHosts').value = settings.dragfreeHosts.join('\n');
  $('dragfreeExclude').value = settings.dragfreeExclude.join('\n');
}
showHosts();
$('dragfreeHosts').onchange = () => {
  settings.dragfreeHosts = $('dragfreeHosts').value.split('\n').map((h) => h.trim()).filter(Boolean);
  persist();
};
// 주소를 통째로 붙여 넣어도 도메인만 남긴다
$('dragfreeExclude').onchange = () => {
  settings.dragfreeExclude = $('dragfreeExclude').value.split('\n')
    .map((h) => h.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:?#].*$/, '')).filter(Boolean);
  showHosts();
  persist();
};

showDirs();

// 우클릭 메뉴에서 폴더나 저장 방식이 바뀌면 열려 있는 옵션 화면에도 반영한다
chrome.storage.onChanged.addListener(async () => {
  settings = await getSettings();
  for (const radio of document.querySelectorAll('input[name="mode"]')) radio.checked = radio.value === settings.mode;
  showHosts();
  showDirs();
});
