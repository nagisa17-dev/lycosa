// 사용자 클릭이 필요한 저장(폴더 선택, 권한 허용, 저장 대화상자)을 처리하는 창
import { getSettings, saveSettings, idbGet, idbDel, getDirs, addDir, writeToDir, writeToFileHandle } from './common.js';

const $ = (id) => document.getElementById(id);
const settings = await getSettings();
const key = new URLSearchParams(location.search).get('k');
// job: { items: [{ blob, base, ext }], pickDir: 새 폴더를 고른다, folder: 저장 방식과 무관하게 폴더에 저장 }
const job = await idbGet(key);
let dir = (await getDirs())[settings.activeDir];

async function run(action) {
  $('status').textContent = '';
  $('main').disabled = $('other').disabled = true;
  try {
    if ((await action()) !== false) {
      await idbDel(key);
      window.close();
    }
  } catch (e) {
    $('status').textContent = e.name === 'AbortError' ? '취소됨' : e.message;
  }
  $('main').disabled = $('other').disabled = false;
}

async function writeAll() {
  for (const it of job.items) await writeToDir(dir, it.base, it.ext, it.blob, it.sub);
}

async function pickDirAndSave() {
  dir = await showDirectoryPicker({ id: 'imgsave', mode: 'readwrite' });
  await addDir(dir);
  // "이후 이 폴더로 고정" 이므로 저장 방식도 폴더 고정으로 바꾼다
  if (job.pickDir && settings.mode !== 'folder') await saveSettings({ ...(await getSettings()), mode: 'folder' });
  await writeAll();
}

async function allowAndSave() {
  if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') {
    $('status').textContent = '권한이 거부되었습니다.';
    return false;
  }
  await writeAll();
}

async function saveWithDialog() {
  const it = job.items[0];
  const handle = await showSaveFilePicker({
    id: 'imgsave',
    startIn: 'downloads',
    suggestedName: `${it.base.replaceAll('{n}', '01')}.${it.ext}`,
    types: [{ description: `${it.ext.toUpperCase()} 파일`, accept: { [it.blob.type.split(';')[0].trim() || 'application/octet-stream']: [`.${it.ext}`] } }]
  });
  await writeToFileHandle(handle, it.blob);
}

if (!job) {
  $('status').textContent = '저장할 이미지가 없습니다.';
} else {
  const first = job.items[0];
  if (first.blob.type.startsWith('image/')) {
    $('preview').src = URL.createObjectURL(first.blob);
    $('preview').hidden = false;
  }
  $('name').textContent = `${first.base.replaceAll('{n}', '01')}.${first.ext}` + (job.items.length > 1 ? ` 외 ${job.items.length - 1}장` : '');

  let label = '저장 위치 선택';
  let action = saveWithDialog;
  if (settings.mode === 'folder' || job.pickDir || job.folder) {
    if (dir && !job.pickDir) {
      label = `"${dir.name}" 폴더 접근 허용 후 저장`;
      action = allowAndSave;
      $('other').hidden = false;
      $('other').onclick = () => run(pickDirAndSave);
    } else {
      label = '저장 폴더 선택';
      action = pickDirAndSave;
    }
  }
  $('main').textContent = label;
  $('main').onclick = () => run(action);
  $('main').hidden = false;
  $('main').focus();
}
