// 페이지 스크립트가 읽는 navigator.userAgent 등을 바꾸는 스크립트 (페이지 세계에서 실행)
// 바꿀 값은 확장이 응답 헤더(Server-Timing)에 실어 보낸 것을 읽고, 없으면 content.js 의 isa-ua 이벤트를 기다린다
(() => {
  let ua = performance.getEntriesByType('navigation')[0]?.serverTiming?.find((t) => t.name === 'isa-ua')?.description || null;
  addEventListener('isa-ua', (e) => { ua = e.detail; });
  const override = (name, pick) => {
    const original = Object.getOwnPropertyDescriptor(Navigator.prototype, name);
    if (!original) return;
    Object.defineProperty(Navigator.prototype, name, {
      configurable: true,
      enumerable: true,
      get() {
        const v = ua ? pick(ua) : null;
        return v === null ? original.get.call(this) : v;
      }
    });
  };
  override('userAgent', (u) => u);
  override('appVersion', (u) => u.replace(/^Mozilla\//, ''));
  override('platform', (u) =>
    /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Linux armv81' :
    /Windows/.test(u) ? 'Win32' : /Macintosh/.test(u) ? 'MacIntel' : null);
  // Chrome 전용 정보(userAgentData)는 실제 값이 그대로 드러나므로 없는 것으로 보이게 한다
  override('userAgentData', () => undefined);
})();
