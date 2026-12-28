// 현재 페이지(또는 선택 영역)를 Markdown 으로 변환해 { title, markdown } 를 돌려주는 주입 스크립트
(() => {
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe',
    'nav', 'aside', 'footer', 'button', 'select', 'input', 'textarea']);
  const BLOCK = new Set(['address', 'article', 'body', 'caption', 'dd', 'details', 'dialog', 'div',
    'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'header', 'main', 'p', 'section', 'summary',
    'table', 'tbody', 'thead', 'tfoot', 'tr', 'li']);
  let live = true;

  const skipped = (el) => {
    if (SKIP.has(el.localName)) return true;
    if (!live) return false;
    const style = getComputedStyle(el);
    return style.display === 'none' || style.visibility === 'hidden';
  };

  const absolute = (url) => {
    try {
      return new URL(url, document.baseURI).href.replace(/\(/g, '%28').replace(/\)/g, '%29')
        .replace(/ /g, '%20');
    } catch {
      return '';
    }
  };

  const children = (node) => Array.from(node.childNodes, convert).join('');
  const block = (text) => `\n\n${text}\n\n`;
  const oneLine = (text) => text.replace(/\s*\n\s*/g, ' ').trim();

  // 앞뒤 공백은 표시 기호 밖으로 빼야 Markdown 강조가 깨지지 않는다
  const wrap = (text, mark) => {
    const core = text.trim();
    if (!core) return text;
    return text.match(/^\s*/)[0] + mark + core + mark + text.match(/\s*$/)[0];
  };

  // 블록 결과의 빈 줄을 정리한다. 코드 펜스 안은 그대로 둔다
  const tidy = (text) => text
    .split(/(^[ \t>]*`{3,}[^\n]*\n[\s\S]*?^[ \t>]*`{3,}[ \t]*$)/m)
    .map((part, i) => (i % 2 ? part
      : part.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+(?=\n)/g, '\n')
        .replace(/\n{3,}/g, '\n\n')))
    .join('').trim();

  const list = (el) => {
    const ordered = el.localName === 'ol';
    let number = Number(el.getAttribute('start') || 1);
    const items = [];
    for (const child of el.children) {
      if (skipped(child)) continue;
      if (child.localName !== 'li') {
        items.push('  ' + tidy(convert(child)).replace(/\n/g, '\n  '));
        continue;
      }
      const marker = ordered ? `${number++}. ` : '- ';
      const body = tidy(children(child)).replace(/\n{2,}(?=\s*(?:[-*]|\d+\.) )/g, '\n');
      items.push(marker + body.replace(/\n(?=.)/g, '\n  '));
    }
    return block(items.join('\n'));
  };

  const table = (el) => {
    const rows = Array.from(el.rows).filter((row) => !skipped(row)).map((row) =>
      Array.from(row.cells).filter((cell) => !skipped(cell))
        .map((cell) => oneLine(children(cell)).replace(/\|/g, '\\|')));
    const width = Math.max(0, ...rows.map((row) => row.length));
    if (!width) return '';
    const line = (row) => `| ${Array.from({ length: width }, (_, i) => row[i] || '').join(' | ')} |`;
    const caption = el.caption ? block(children(el.caption).trim()) : '';
    return caption + block([line(rows[0]), line(Array(width).fill('---')),
      ...rows.slice(1).map(line)].join('\n'));
  };

  const pre = (el) => {
    const code = el.textContent.replace(/\n$/, '');
    const classes = `${el.className} ${el.querySelector('code')?.className || ''}`;
    const lang = classes.match(/language-([\w+#-]+)/)?.[1] || '';
    const fence = '`'.repeat(Math.max(3, ...(code.match(/`+/g) || []).map((s) => s.length + 1)));
    return block(`${fence}${lang}\n${code}\n${fence}`);
  };

  function convert(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data.replace(/\s+/g, ' ');
    if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) return children(node);
    if (node.nodeType !== Node.ELEMENT_NODE || skipped(node)) return '';
    const tag = node.localName;
    if (/^h[1-6]$/.test(tag)) {
      const text = oneLine(children(node));
      return text ? block(`${'#'.repeat(Number(tag[1]))} ${text}`) : '';
    }
    switch (tag) {
      case 'br': return '\n';
      case 'hr': return block('---');
      case 'strong': case 'b': return wrap(children(node), '**');
      case 'em': case 'i': return wrap(children(node), '*');
      case 'del': case 's': return wrap(children(node), '~~');
      case 'code': return wrap(node.textContent.replace(/\s+/g, ' '), '`');
      case 'pre': return pre(node);
      case 'blockquote': return block(tidy(children(node)).replace(/^/gm, '> '));
      case 'ul': case 'ol': return list(node);
      case 'table': return table(node);
      case 'img': {
        const src = [node.currentSrc, node.getAttribute('src'), node.getAttribute('data-src'),
          node.getAttribute('data-original')].find((url) => url && !url.startsWith('data:'));
        return src ? `![${oneLine(node.alt).replace(/[[\]]/g, '')}](${absolute(src)})` : '';
      }
      case 'a': {
        const text = children(node);
        const href = node.getAttribute('href');
        if (!href || /^\s*javascript:/i.test(href) || !text.trim()) return text;
        return `[${oneLine(text)}](${absolute(href)})`;
      }
      default: return BLOCK.has(tag) ? block(children(node).trim()) : children(node);
    }
  }

  const selection = getSelection();
  let source;
  if (selection && selection.rangeCount && !selection.isCollapsed) {
    live = false;
    const range = selection.getRangeAt(0);
    source = range.cloneContents();
    // 목록, 표, 코드 안에서만 선택하면 감싸는 태그가 빠지므로 다시 씌운다
    const common = range.commonAncestorContainer;
    const holder = (common.nodeType === Node.ELEMENT_NODE ? common : common.parentElement)
      ?.closest('pre, ul, ol, table');
    if (holder) {
      // 선택이 li, td 안쪽이면 그 사이 태그까지 차례로 다시 감싼다
      for (let e = common.nodeType === Node.ELEMENT_NODE ? common : common.parentElement; ; e = e.parentElement) {
        const shell = e.cloneNode(false);
        shell.append(source);
        source = shell;
        if (e === holder) break;
      }
    }
  } else {
    // article 이 여러 개인 목록 페이지에서는 하나만 뽑히지 않도록 article 이 하나일 때만 쓴다
    const articles = document.querySelectorAll('article');
    source = [articles.length === 1 ? articles[0] : null, document.querySelector('main'), document.querySelector('[role="main"]')]
      .find((el) => el && el.innerText.trim().length > 200) || document.body;
  }

  const title = document.title.trim();
  const body = tidy(convert(source));
  const heading = body.startsWith('# ') && body.split('\n')[0].slice(2).trim() === title.replace(/\s+/g, ' ');
  const source_line = `> ${chrome.i18n.getMessage('mdSource')}: ${location.href}`;
  // 본문이 제목 헤딩으로 시작하면 그 헤딩 아래에 출처만 넣는다
  const markdown = heading
    ? body.replace(/^.*/, (first) => `${first}\n\n${source_line}`)
    : `# ${title}\n\n${source_line}\n\n${body}`;

  return { title, markdown };
})();
