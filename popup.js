// 툴바 팝업: 캡처, 이미지 패널, Markdown, 드래그 해제, User-Agent 설정
import { getSettings, saveSettings, getDirs, setActiveDir, parseUaTemplates, isX, t, applyI18n } from './common.js';

applyI18n();

const $ = (id) => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const host = /^https?:/.test(tab.url) ? new URL(tab.url).hostname : '';
let timer;

$('title').textContent = `Lycosa v${chrome.runtime.getManifest().version}`;
$('host').textContent = host || t('eUnavailable');
$('options').onclick = () => chrome.runtime.openOptionsPage();

function flash() {
  $('saved').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('saved').hidden = true), 1500);
}

async function change(mutate) {
  const s = await getSettings();
  mutate(s);
  await saveSettings(s);
  flash();
}

// 지금 저장되는 폴더를 보여 주고 바꾼다. 폴더 고정 방식이고 등록한 폴더가 있을 때만 보인다
const dirs = await getDirs();
const { mode, activeDir } = await getSettings();
if (mode === 'folder' && dirs.length) {
  $('dir').replaceChildren(...dirs.map((d, i) => new Option(d.name, i)));
  $('dir').value = activeDir;
  $('dir').onchange = async () => {
    await setActiveDir(Number($('dir').value));
    flash();
  };
  $('dirRow').hidden = false;
}

async function send(message) {
  await chrome.runtime.sendMessage({ ...message, tabId: tab.id });
  window.close();
}

function fillUa(select, templates, value) {
  select.add(new Option(t('uUaDefault'), ''));
  for (const { name, ua } of templates) select.add(new Option(name, ua));
  if (value && !templates.some((t) => t.ua === value)) select.add(new Option(t('uUaCustom'), value));
  select.value = value;
}

if (!host) {
  $('main').disabled = true;
} else {
  const settings = await getSettings();

  for (const button of document.querySelectorAll('[data-capture]')) {
    button.onclick = () => send({ type: 'capture', mode: button.dataset.capture });
  }
  $('captureFormat').value = settings.captureFormat;
  $('captureFormat').onchange = () => change((s) => (s.captureFormat = $('captureFormat').value));

  $('panel').onclick = () => send({ type: 'panel' });
  $('xBulk').hidden = !(settings.xModule && isX(tab.url));
  $('xBulk').onclick = () => send({ type: 'x-bulk' });
  $('mdSave').onclick = () => send({ type: 'markdown', copy: false });
  $('mdCopy').onclick = () => send({ type: 'markdown', copy: true });

  // 등록한 도메인은 하위 도메인에도 적용된다
  const covers = (h) => host === h || host.endsWith(`.${h}`);
  const excluded = settings.dragfreeExclude.some(covers);
  $('dragfree').checked = !excluded && settings.dragfreeHosts.some(covers);
  $('dragfree').disabled = excluded;
  $('dragExcluded').hidden = !excluded;
  $('dragfree').onchange = () => change((s) => {
    const others = s.dragfreeHosts.filter((h) => !covers(h));
    s.dragfreeHosts = $('dragfree').checked ? [...others, host] : others;
  });
  const commands = await chrome.commands.getAll();
  $('shortcut').textContent = commands.find((c) => c.name === 'toggle-dragfree')?.shortcut || t('uUnassigned');
  $('editShortcut').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

  const templates = parseUaTemplates(settings.uaTemplates);
  fillUa($('uaSite'), templates, settings.uaSites[host] || '');
  fillUa($('uaGlobal'), templates, settings.uaGlobal);
  $('uaSite').onchange = async () => {
    await change((s) => {
      if ($('uaSite').value) s.uaSites[host] = $('uaSite').value;
      else delete s.uaSites[host];
    });
    await chrome.runtime.sendMessage({ type: 'sync-ua' });
    chrome.tabs.reload(tab.id);
  };
  $('uaGlobal').onchange = async () => {
    await change((s) => (s.uaGlobal = $('uaGlobal').value));
    await chrome.runtime.sendMessage({ type: 'sync-ua' });
    chrome.tabs.reload(tab.id);
  };
}
