// X 가 스스로 받아온 API 응답에서 미디어 정보를 읽어 보관하는 스크립트 (x.com 의 페이지 세계에서 실행)
// 응답은 읽기만 하고 바꾸지 않는다. 서비스 워커가 window.__isaX 로 읽어 간다
(() => {
  const MAX = 5000;
  // 트윗 ID -> { tweetId, path: 받은 순간의 페이지 경로, media }
  const items = new Map();

  const isMedia = (m) => m && typeof m === 'object' && typeof m.media_url_https === 'string' && typeof m.type === 'string';
  const toMedia = (m) => ({
    type: m.type,
    url: m.media_url_https,
    w: m.original_info?.width || 0,
    h: m.original_info?.height || 0,
    variants: (m.video_info?.variants || []).filter((v) => v.content_type === 'video/mp4').map((v) => ({ bitrate: v.bitrate || 0, url: v.url }))
  });

  // 응답의 바깥 구조나 필드 이름에 기대지 않고, 미디어 객체의 배열과 그것을 가진 트윗의 ID 를 찾는다
  function walk(o, id, found) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      for (const v of o) walk(v, id, found);
      return;
    }
    id = o.rest_id || o.id_str || id;
    for (const v of Object.values(o)) {
      if (Array.isArray(v) && v.length && v.every(isMedia)) {
        if (id) found.push([String(id), v.map(toMedia)]);
      } else {
        walk(v, id, found);
      }
    }
  }

  // 그 경로에서 받은 사진과 동영상의 수
  const counts = (path) => {
    const n = { photo: 0, video: 0 };
    for (const it of items.values()) if (it.path === path) for (const m of it.media) n[m.type === 'photo' ? 'photo' : 'video']++;
    return n;
  };

  function read(text) {
    const found = [];
    walk(JSON.parse(text), '', found);
    if (!found.length) return;
    const path = location.pathname;
    for (const [tweetId, media] of found) {
      const prev = items.get(tweetId);
      // 같은 트윗이 다시 오면 순서와 처음 경로는 두고, 미디어가 더 많은 쪽을 남긴다
      if (!prev) items.set(tweetId, { tweetId, path, media });
      else if (media.length >= prev.media.length) prev.media = media;
    }
    // 상한을 넘으면 오래된 것부터 버린다. 지금 보고 있는 경로의 항목은 남긴다
    for (const [key, it] of items) {
      if (items.size <= MAX) break;
      if (it.path !== path) items.delete(key);
    }
    dispatchEvent(new CustomEvent('isa-x-count', { detail: counts(path) }));
  }

  // 읽는 중의 오류가 페이지로 새지 않게 한다
  const safeRead = (text) => {
    try { read(text); } catch {}
  };
  const wanted = (url) => String(url).includes('/graphql/');

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (wanted(url)) {
      this.addEventListener('load', () => {
        if (this.responseType === '' || this.responseType === 'text') safeRead(this.responseText);
      });
    }
    return open.apply(this, arguments);
  };

  const origFetch = window.fetch;
  window.fetch = function (input) {
    const result = origFetch.apply(this, arguments);
    try {
      if (wanted(input?.url || input)) result.then((res) => res.clone().text()).then(safeRead, () => {});
    } catch {}
    return result;
  };

  const pathOf = (url) => {
    try { return new URL(url).pathname.replace(/\.\w+$/, ''); } catch { return ''; }
  };
  const isVideo = (m) => m.type !== 'photo';

  window.__isaX = {
    list: (path) => [...items.values()].filter((it) => it.path === path),
    // poster: <video> 의 대표 이미지 주소(확장자를 떼고 경로를 비교), tweetId: 못 찾았을 때 쓸 트윗 ID
    find({ poster, tweetId } = {}) {
      const p = poster && pathOf(poster);
      if (p) {
        for (const it of items.values()) {
          const m = it.media.find((m) => isVideo(m) && pathOf(m.url) === p);
          if (m) return m;
        }
      }
      return items.get(tweetId)?.media.find(isVideo) || null;
    }
  };
})();
