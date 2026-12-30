// X 프로필의 게시물 탭을 [전체], 미디어 탭을 [사진]으로 여는 스크립트 (x.com 의 페이지 세계에서 실행)
//   /{user}        -> /{user}/all
//   /{user}/media  -> /{user}/media?filter=photo
// X 가 주소를 바꾸는 순간을 지켜보다 목적 주소로 바꾸고, popstate 로 X 에 다시 그리게 한다 (새로고침 없음)
// 설정은 content.js 가 isa-x-tabs 이벤트로 보낸다. 받지 못하면 아무것도 하지 않는다
//
// Photos First for X (https://github.com/stland6338/x-profile-tab-defaults) 의 page.js 를 옮긴 것이다
//
// MIT License
//
// Copyright (c) 2026 tland
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
(() => {
  // 프로필이 있는 본 사이트에서만 동작한다. help.x.com 같은 다른 사이트의 주소는 건드리지 않는다
  if (!/^((www|mobile)\.)?(x|twitter)\.com$/.test(location.hostname)) return;

  let config = null; // { posts: 게시물 탭을 바꿀지, media: 미디어 탭을 바꿀지 }

  // /{name} 이 프로필이 아닌 X 의 주소 (소문자)
  const RESERVED = new Set([
    'home', 'explore', 'notifications', 'messages', 'chat', 'grok', 'i',
    'settings', 'search', 'compose', 'login', 'logout', 'signup', 'flow',
    'account', 'bookmarks', 'communities', 'premium', 'premium_sign_up',
    'jobs', 'history', 'verified', 'lists', 'topics', 'articles', 'notes',
    'live', 'spaces', 'places', 'hashtag', 'intent', 'share', 'tos',
    'privacy', 'about', 'download', 'help', 'welcome', 'oauth',
    'who_to_follow', 'connect_people', 'error', '404', 'rules', 'en', 'ja',
    'monetization', 'ads', 'analytics', 'business', 'purchase', 'trends',
    'events', 'moments', 'video', 'videos', 'photos', 'media', 'all',
    'highlights', 'with_replies', 'reposts', 'status', 'following', 'followers'
  ]);
  const USER_RE = /^\/([A-Za-z0-9_]{1,15})$/;
  const MEDIA_RE = /^\/([A-Za-z0-9_]{1,15})\/media$/;
  // 여기서 /{user} 로 가는 것은 드롭다운에서 [게시물]을 고른 경우뿐이다
  const POSTS_VARIANTS = ['all', 'highlights'];

  // 지금 주소에서 바꿀 주소 { href, kind }. 바꿀 필요가 없으면 null
  // prevHref: 직전 주소. 드롭다운에서 직접 고른 것인지 판단하는 데 쓴다
  function computeRedirect(href, prevHref) {
    if (!config) return null;
    const u = new URL(href, location.origin);
    const path = u.pathname.replace(/\/+$/, '') || '/';
    const prev = prevHref ? new URL(prevHref, location.origin) : null;
    let m;

    if (config.posts && !isBroken('posts') && (m = path.match(USER_RE))) {
      const user = m[1];
      if (RESERVED.has(user.toLowerCase())) return null;
      const from = prev?.pathname.toLowerCase();
      if (POSTS_VARIANTS.some((v) => from === `/${user}/${v}`.toLowerCase())) return null;
      return { href: `/${user}/all`, kind: 'posts' };
    }

    if (config.media && !isBroken('media') && (m = path.match(MEDIA_RE)) && !u.searchParams.has('filter')) {
      const user = m[1];
      if (RESERVED.has(user.toLowerCase())) return null;
      if (prev && prev.pathname.toLowerCase() === `/${user}/media`.toLowerCase() && prev.searchParams.has('filter')) return null;
      u.searchParams.set('filter', 'photo');
      return { href: u.pathname + u.search, kind: 'media' };
    }
    return null;
  }

  const origPushState = history.pushState;
  const origReplaceState = history.replaceState;
  const currentHref = () => location.pathname + location.search;

  let redirecting = false;
  let scheduled = null;
  let lastHref = currentHref();

  // 주소를 바꾸고 X 에 위치가 바뀌었다고 알린다
  function softNavigate(href) {
    redirecting = true;
    try {
      origReplaceState.call(history, history.state, '', href);
      lastHref = currentHref();
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    } finally {
      redirecting = false;
    }
  }

  function applyRedirect(target) {
    const from = currentHref();
    if (from === target.href) return;
    softNavigate(target.href);
    // 바꾼 주소가 없는 페이지면 되돌리고 이 종류의 바꾸기를 멈춘다
    watchRender(target.href, () => {
      markBroken(target.kind, from, target.href);
      softNavigate(from);
      // 원래 주소도 같은 오류면 이 스크립트 탓이 아니므로 멈춤을 푼다
      watchRender(from, () => setBroken(target.kind, false));
    });
  }

  // ---- 안전장치: X 의 주소 규칙이 바뀌어도 해를 끼치지 않고 아무것도 하지 않는 쪽으로 간다 ----
  const ERROR_SEL = '[data-testid="error-detail"]';
  const TAB_SEL = '[role="tablist"] [role="tab"]';
  const WATCH_MS = 15000;
  const WATCH_INTERVAL_MS = 250;
  const BROKEN_TTL_MS = 30 * 60 * 1000;
  const BOUNCE_MS = 1000;
  const BROKEN_KEY = 'isa-x:broken';   // localStorage: { posts?: 만료 시각, media?: 만료 시각 }. 모든 탭이 함께 쓴다
  const PENDING_KEY = 'isa-x:pending'; // sessionStorage: 첫 로드의 location.replace 를 넘겨 이어서 확인할 내용

  const store = {
    get(area, key) {
      try { return JSON.parse(area.getItem(key) || 'null'); } catch { return null; }
    },
    set(area, key, value) {
      try {
        if (value == null) area.removeItem(key);
        else area.setItem(key, JSON.stringify(value));
      } catch {}
    }
  };
  function isBroken(kind) {
    const b = store.get(localStorage, BROKEN_KEY);
    return !!(b && typeof b[kind] === 'number' && b[kind] > Date.now());
  }
  function setBroken(kind, on) {
    const b = store.get(localStorage, BROKEN_KEY) || {};
    if (on) b[kind] = Date.now() + BROKEN_TTL_MS;
    else delete b[kind];
    store.set(localStorage, BROKEN_KEY, Object.keys(b).length ? b : null);
  }
  function markBroken(kind, from, to) {
    setBroken(kind, true);
    console.warn(`[Lycosa] X reported "page doesn't exist" for ${to}. Reverted to ${from}; ${kind} tab defaults are paused for ${BROKEN_TTL_MS / 60000} minutes.`);
  }

  // 주소를 바꾼 뒤의 화면을 지켜본다. X 가 없는 페이지 화면을 보이면 onError 를 부른다
  // 시간이 지나거나 다른 곳으로 이동하면 그만둔다. 직전 화면의 오류 표시가 남아 있으면 사라진 뒤부터 본다
  function watchRender(expectHref, onError) {
    let seenClear = !document.querySelector(ERROR_SEL);
    let streak = 0; // 잠깐 스치는 오류 표시에 속지 않도록 두 번 연속으로 보일 때만 인정한다
    const started = Date.now();
    const timer = setInterval(() => {
      if (currentHref() !== expectHref || Date.now() - started > WATCH_MS) return clearInterval(timer);
      const err = !!document.querySelector(ERROR_SEL);
      if (!seenClear) {
        if (!err) seenClear = true;
        return;
      }
      streak = err && !document.querySelector(TAB_SEL) ? streak + 1 : 0;
      if (streak >= 2) {
        clearInterval(timer);
        onError();
      }
    }, WATCH_INTERVAL_MS);
  }

  // 첫 로드에서 location.replace 로 넘어온 뒤 안전장치를 이어서 한다
  function resumePendingWatch() {
    const p = store.get(sessionStorage, PENDING_KEY);
    if (!p) return;
    store.set(sessionStorage, PENDING_KEY, null);
    if (typeof p.t !== 'number' || Date.now() - p.t > 20000) return;
    if (p.step === 'watch' && currentHref() === p.to) {
      // 이 페이지가 곧바로 원래 주소로 되돌려 보내는 경우를 알아채도록 기록을 잠깐 남겨 둔다
      // 페이지가 그대로 떠 있으면 지운다. 사용자가 원래 주소를 다시 여는 것을 되돌려 보냄으로 보지 않기 위해서다
      store.set(sessionStorage, PENDING_KEY, p);
      setTimeout(() => {
        if (store.get(sessionStorage, PENDING_KEY)?.step === 'watch') store.set(sessionStorage, PENDING_KEY, null);
      }, BOUNCE_MS);
      watchRender(p.to, () => {
        markBroken(p.kind, p.from, p.to);
        store.set(sessionStorage, PENDING_KEY, { step: 'verify', from: p.from, kind: p.kind, t: Date.now() });
        location.replace(p.from);
      });
    } else if (p.step === 'watch' && currentHref() === p.from && Date.now() - p.t < BOUNCE_MS) {
      // X 가 곧바로 원래 주소로 되돌려 보냈다. 다시 바꾸면 끝없이 반복되므로 이 종류를 멈춘다
      markBroken(p.kind, p.from, p.to);
    } else if (p.step === 'verify' && currentHref() === p.from) {
      watchRender(p.from, () => setBroken(p.kind, false));
    }
  }

  // 이동한 뒤에 부른다. X 쪽 처리가 끝난 다음에 바꾸도록 한 박자 늦춘다
  function onNavigate(prevHref) {
    clearTimeout(scheduled);
    scheduled = setTimeout(() => {
      const target = computeRedirect(currentHref(), prevHref);
      if (target) applyRedirect(target);
    }, 0);
  }

  function wrap(fn) {
    return function () {
      const prev = currentHref();
      const result = fn.apply(this, arguments);
      const now = currentHref();
      if (now !== prev) {
        lastHref = now;
        if (!redirecting) onNavigate(prev);
      }
      return result;
    };
  }
  history.pushState = wrap(origPushState);
  history.replaceState = wrap(origReplaceState);

  // 뒤로/앞으로 돌아온 화면은 바꾸지 않는다. 이미 바꿔 둔 주소이거나 사용자가 직접 고른 주소다
  addEventListener('popstate', () => {
    lastHref = currentHref();
  });

  // X 가 화면을 그리기 전에 주소만 바꾸면 "페이지가 없습니다"가 되므로, 그 전에는 진짜 이동을 쓴다
  const appBooted = () => !!document.querySelector('main');
  let initialDone = false;

  function applyConfig(next) {
    const changed = !config || config.posts !== next.posts || config.media !== next.media;
    config = next;
    if (initialDone && !changed) return;
    const first = !initialDone;
    initialDone = true;
    // 설정이 바뀌면 지금 보는 화면에도 바로 반영한다
    const target = computeRedirect(currentHref(), null);
    if (!target) return;
    if (!first || appBooted()) return applyRedirect(target);
    store.set(sessionStorage, PENDING_KEY, { step: 'watch', from: currentHref(), to: target.href, kind: target.kind, t: Date.now() });
    location.replace(target.href);
  }

  addEventListener('isa-x-tabs', (e) => {
    try {
      const next = JSON.parse(e.detail);
      applyConfig({ posts: !!next.posts, media: !!next.media });
    } catch {}
  });
  resumePendingWatch();
  // content.js 가 먼저 설정을 읽어 둔 경우를 위해 다시 보내 달라고 한다
  dispatchEvent(new CustomEvent('isa-x-tabs-request'));
})();
