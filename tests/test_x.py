# Lycosa 의 X 모듈(원본 주소, 응답 가로채기, 동영상 저장, 미디어탭 일괄 저장)을 가짜 X 로 확인하는 스크립트
# x.com, api.x.com, pbs.twimg.com, video.twimg.com 을 로컬 HTTPS 서버로 돌린다. openssl 이 필요하다
import io, json, pathlib, shutil, ssl, subprocess, sys, tempfile, threading, time, http.server
from urllib.parse import urlparse, parse_qs
from PIL import Image
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parent.parent)
HOSTS = ["x.com", "help.x.com", "api.x.com", "pbs.twimg.com", "video.twimg.com"]
fails = []

def check(name, cond):
    print("OK  " if cond else "FAIL", name)
    if not cond: fails.append(name)

def jpeg(w, h):
    buf = io.BytesIO(); Image.new("RGB", (w, h), (30, 30, 200)).save(buf, "JPEG"); return buf.getvalue()
BIG, SMALL = jpeg(400, 300), jpeg(40, 30)
VIDEO_SIZES = {"hi": 300_000, "lo": 10_000, "gif": 5_000, "v2a": 20_000, "v2b": 30_000, "top": 40_000, "b1": 50_000, "b1lo": 1_000, "b2": 60_000, "bgif": 7_000}

# 가짜 X 의 페이지와 API 응답. 경로 -> (내용 종류, 본문)
PAGES = {}
API = {}

# 실제 X 응답과 같은 모양으로 직접 만든 자료 (rest_id + media_entities2, 한 건은 옛 모양)
def photo(name, w=800, h=600):
    return {"id_str": "9", "type": "photo", "media_url_https": f"https://pbs.twimg.com/media/{name}.jpg", "original_info": {"width": w, "height": h}}
def video(thumb, variants, kind="video"):
    vs = [{"content_type": "application/x-mpegURL", "url": "https://video.twimg.com/v/pl/a.m3u8"}]
    vs += [{"content_type": "video/mp4", "bitrate": b, "url": f"https://video.twimg.com/v/{u}.mp4"} for b, u in variants]
    return {"id_str": "9", "type": kind, "media_url_https": thumb, "original_info": {"width": 1280, "height": 720}, "video_info": {"variants": vs}}
def tweet(tid, media):
    t = {"__typename": "Tweet", "rest_id": tid, "core": {"user_results": {"result": {"rest_id": "77"}}}}
    if media: t["media_entities2"] = media
    return {"item": {"itemContent": {"tweet_results": {"result": t}}}}
def old_tweet(tid, media):
    return {"item": {"itemContent": {"tweet_results": {"result": {"rest_id": tid, "legacy": {"id_str": tid, "entities": {"media": media[:1]}, "extended_entities": {"media": media}}}}}}}
def api(path, tweets):
    API[path] = ("application/json", json.dumps({"data": {"user": {"timeline": {"instructions": [{"module_items": tweets}]}}}}).encode())

V1 = "https://pbs.twimg.com/ext_tw_video_thumb/9/pu/img/V1.jpg"
api("/graphql/q1/UserMedia?p=1", [
    tweet("1001", [photo("P1"), photo("P2")]),
    tweet("1002", [video(V1, [(256000, "320x180/lo"), (2176000, "1280x720/hi")])])])
api("/graphql/q1/UserMedia?p=2", [
    old_tweet("1003", [photo("P3")]),
    tweet("1004", [video("https://pbs.twimg.com/tweet_video_thumb/G1.jpg", [(0, "gif")], "animated_gif")]),
    tweet("1005", []),
    tweet("1006", [video("https://pbs.twimg.com/amplify_video_thumb/8/img/V2A.jpg", [(832000, "v2a")]),
                   video("https://pbs.twimg.com/amplify_video_thumb/8/img/V2B.jpg", [(832000, "v2b")])]),
    tweet("1007", [video("https://pbs.twimg.com/amplify_video_thumb/7/img/V3.jpg", [(832000, "fail/v3")])]),
    tweet("1008", [video("https://pbs.twimg.com/amplify_video_thumb/6/img/VTOP.jpg", [(832000, "top")])]),
    tweet("1009", [video("https://pbs.twimg.com/amplify_video_thumb/5/img/VNL.jpg", [(832000, "nolen/v")])])])
API["/graphql/q1/Broken"] = ("application/json", b'{"data": not json')
API["/graphql/q1/Blob"] = ("application/json", b'{"rest_id":"1","media_entities2":[]}')
LOAD = """
const A = 'https://api.x.com/graphql/q1/';
const xhr = (u, type) => new Promise((r) => { const x = new XMLHttpRequest(); x.open('GET', A + u); if (type) x.responseType = type;
  x.onload = () => r(type ? x.response.size : x.responseText.length); x.send(); });
const viaFetch = async (u) => (await (await fetch(A + u)).text()).length;
"""
VID = '<video id="%s" poster="https://pbs.twimg.com/%s" style="display:block;width:300px;height:120px"></video>'
ARTICLES = """
<article style="position:relative"><a href="/tester/status/1002">link</a>%s<div id="ov1" style="position:absolute;left:0;top:0;width:300px;height:140px"></div></article>
<article><a href="/tester/status/1006">link</a>%s%s</article>
<article><a href="/tester/status/1007">link</a>%s</article>
<div style="position:relative;height:120px">%s<div style="position:absolute;left:0;top:0">%s</div></div>
%s
<p id="plain">plain text</p>
<script>window.pageSaw = 0; document.addEventListener('contextmenu', (e) => { window.pageSaw++; e.preventDefault(); }, true);</script>
""" % (VID % ("v1", "ext_tw_video_thumb/9/pu/img/V1"), VID % ("v2a", "amplify_video_thumb/8/img/V2A"),
       VID % ("v2b", "amplify_video_thumb/8/img/V2B"), VID % ("v3", "amplify_video_thumb/7/img/V3"),
       VID % ("under", "amplify_video_thumb/8/img/V2A"), VID % ("vtop", "amplify_video_thumb/6/img/VTOP"), VID % ("vnl", "amplify_video_thumb/5/img/VNL"))
PAGES["/tester/media"] = "<p id=log></p>" + ARTICLES + "<script>" + LOAD + """
(async () => { document.getElementById('log').textContent = [await xhr('UserMedia?p=1'), await viaFetch('UserMedia?p=2'),
  await xhr('Broken'), await viaFetch('Broken'), await xhr('Blob', 'blob')].join(' '); })();
</script>"""
# 스크롤이 바닥에 닿으면 다음 쪽을 받는 미디어탭. 쪽마다 사진 트윗 4개와 동영상 트윗 1개
def scroller(user, pages):
    for n in range(1, pages + 1):
        ts = [tweet(f"{user}{n}{i}", [photo(f"{user}{n}{i}", *((60, 40) if (n, i) == (3, 3) else (800, 600)))]) for i in range(4)]
        ts.append(tweet(f"{user}{n}v", [video(f"https://pbs.twimg.com/amplify_video_thumb/{n}/img/{user}.jpg", [(832000, "lo")])]))
        api(f"/graphql/q1/Scroll?u={user}&p={n}", ts)
    PAGES[f"/{user}/media"] = "<body style='margin:0'><script>" + LOAD + """
let p = 0, busy = false;
const more = async () => { if (busy || p >= %d) return; busy = true; p++; await xhr('Scroll?u=%s&p=' + p); document.body.style.height = (p * 3000) + 'px'; busy = false; };
more(); addEventListener('scroll', () => { if (innerHeight + scrollY >= document.documentElement.scrollHeight - 50) more(); });
</script>""" % (pages, user)
scroller("scroller", 3)
scroller("slow", 20)
# 동영상 탭 일괄 저장용: 사진 1장, 동영상 3개(하나는 받기 실패), 움직이는 GIF 1개
api("/graphql/q1/Vids", [
    tweet("2001", [photo("VP1")]),
    tweet("2002", [video("https://pbs.twimg.com/amplify_video_thumb/21/img/B1.jpg", [(256000, "vb/b1lo"), (2176000, "vb/b1")])]),
    tweet("2003", [video("https://pbs.twimg.com/amplify_video_thumb/22/img/B2.jpg", [(832000, "vb/b2")])]),
    tweet("2004", [video("https://pbs.twimg.com/amplify_video_thumb/23/img/B3.jpg", [(832000, "fail/b3")])]),
    tweet("2005", [video("https://pbs.twimg.com/tweet_video_thumb/BG.jpg", [(0, "vb/bgif")], "animated_gif")])])
PAGES["/vids/media"] = "<script>" + LOAD + "xhr('Vids');</script>"
PAGES["/tester/status/1"] = "<script>" + LOAD + "xhr('UserMedia?p=1');</script>"
PAGES["/empty/media"] = '<img src="https://pbs.twimg.com/media/AAA?format=jpg&name=small" width=40 height=30>'
# 탭 기본값 확인용: 프로필 첫 로드, 프로필이 아닌 주소, X 처럼 주소만 바꾸는 화면
for path in ["/alice", "/alice/all", "/alice/media", "/explore"]:
    PAGES[path] = "<p id=where></p><script>document.getElementById('where').textContent = location.pathname + location.search;</script>"
# /home: 이미 그려진 X 화면 대역. 주소가 바뀌면(popstate) 다시 그린다. ghost 의 /all 은 없는 페이지로 보인다
PAGES["/home"] = """<main><div role=tablist><a role=tab>tab</a></div></main><script>
window.pops = 0;
// 실제 X 처럼 주소가 바뀐 뒤 조금 있다가 그린다
addEventListener('popstate', () => { window.pops++; setTimeout(() => {
  const gone = location.pathname === '/ghost/all';
  document.querySelector('main').innerHTML = gone ? '<div data-testid="error-detail">gone</div>' : '<div role=tablist><a role=tab>tab</a></div>';
}, 50); });
window.go = (url) => { history.pushState({}, '', url); dispatchEvent(new PopStateEvent('popstate')); };
</script>"""
# 바꾼 주소가 원래 주소로 되돌려 보내는 프로필 (X 의 주소 규칙이 바뀐 경우)
PAGES["/bouncer"] = PAGES["/alice"]
PAGES["/bouncer/all"] = "<script>location.replace('/bouncer')</script>"
EXPECTED_LOG = " ".join(str(len(API["/graphql/q1/" + k][1])) for k in ["UserMedia?p=1", "UserMedia?p=2", "Broken", "Broken", "Blob"])

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, code, ctype, body):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "https://x.com")
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        host = (self.headers.get("Host") or "").split(":")[0]
        url = urlparse(self.path); q = parse_qs(url.query)
        if host == "pbs.twimg.com":
            # BBB 는 원본이 없는 이미지, 그 밖에는 name=orig 일 때만 큰 이미지
            orig = q.get("name") == ["orig"]
            if orig and url.path.endswith("/BBB"): return self.send(404, "text/plain", b"")
            return self.send(200, "image/jpeg", BIG if orig else SMALL)
        if host == "video.twimg.com":
            if "fail" in url.path: return self.send(403, "text/plain", b"")
            if "nolen" in url.path:
                # 길이를 알리지 않고 3초에 걸쳐 보낸다
                self.send_response(200); self.send_header("Content-Type", "video/mp4"); self.end_headers()
                for _ in range(6): self.wfile.write(b"v" * 1000); self.wfile.flush(); time.sleep(0.5)
                return
            name = url.path.split("/")[-1].split(".")[0]
            return self.send(200, "video/mp4", b"v" * VIDEO_SIZES[name])
        if host in ("x.com", "help.x.com") and url.path in PAGES: return self.send(200, "text/html; charset=utf-8", PAGES[url.path].encode())
        if host == "api.x.com" and self.path in API: return self.send(200, *API[self.path])
        self.send(404, "text/plain", b"")

def serve():
    tmp = tempfile.mkdtemp()
    openssl = shutil.which("openssl") or r"C:\Program Files\Git\mingw64\bin\openssl.exe"
    subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=x.com",
                    "-keyout", f"{tmp}/k.pem", "-out", f"{tmp}/c.pem"], check=True, capture_output=True)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); tls.load_cert_chain(f"{tmp}/c.pem", f"{tmp}/k.pem")
    srv.socket = tls.wrap_socket(srv.socket, server_side=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv.server_port

# 일반 사이트 대역 (X 가 아닌 페이지)
plain = tempfile.mkdtemp()
open(f"{plain}/g.html", "w", encoding="utf-8").write('<p id="g">plain</p>' + "".join(
    f'<img src="https://pbs.twimg.com/media/{n}?format=jpg&name=small" width=40 height=30>' for n in ("DIR1", "DIR2")))
psrv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), type("P", (http.server.SimpleHTTPRequestHandler,), {
    "log_message": lambda *a: None, "__init__": lambda self, *a, **k: http.server.SimpleHTTPRequestHandler.__init__(self, *a, directory=plain, **k)}))
threading.Thread(target=psrv.serve_forever, daemon=True).start()
lh = f"http://localhost:{psrv.server_port}"

LIST = """async (sub) => {
    const m = await import('./common.js');
    let d = await navigator.storage.getDirectory(); if (sub) d = await d.getDirectoryHandle(sub);
    const out = [];
    for await (const [n, h] of d.entries()) if (h.kind === 'file') {
        const f = await h.getFile(); const bmp = await createImageBitmap(f).catch(() => null);
        out.push(n + ' ' + m.detectFormat(new Uint8Array(await f.slice(0,512).arrayBuffer())) + ' ' + (bmp ? bmp.width + 'x' + bmp.height : '?'));
    }
    return out.sort();
}"""

port = serve()
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}", "--ignore-certificate-errors",
              "--host-resolver-rules=" + ", ".join(f"MAP {h} 127.0.0.1:{port}" for h in HOSTS)])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    page = ctx.new_page()
    page.goto(f"chrome-extension://{ext_id}/options.html"); page.wait_for_timeout(500)
    # OPFS 를 저장 폴더로 등록
    page.evaluate("async () => { const m = await import('./common.js'); await m.addDir(await navigator.storage.getDirectory()); }")
    page.wait_for_timeout(300)

    gp = ctx.new_page(); gp.goto(lh + "/g.html")
    def tab_id(pg):
        pg.bring_to_front()
        return sw.evaluate("async () => (await chrome.tabs.query({active:true, lastFocusedWindow:true}))[0].id")
    def click(pg, menu, url=None, wait=1500):
        sw.evaluate("([m,u,t,p]) => chrome.contextMenus.onClicked.dispatch({menuItemId:m, srcUrl:u, frameId:0, pageUrl:p}, {id:t, url:p})",
                    [menu, url, tab_id(pg), pg.url])
        pg.wait_for_timeout(wait)
        return sw.evaluate("async () => [await chrome.action.getBadgeText({}), await chrome.action.getTitle({})]")
    def rclick(pg, sel, menu="x-video", wait=2500):
        pg.bring_to_front(); pg.click(sel, button="right"); pg.keyboard.press("Escape")
        return click(pg, menu, wait=wait)

    # ---- 원본 주소 ----
    got = page.evaluate("""async () => { const m = await import('./common.js'); return [
      'https://pbs.twimg.com/media/Gabc123?format=jpg&name=small',
      'https://pbs.twimg.com/media/Gabc123.jpg',
      'https://pbs.twimg.com/media/Gabc123.png:large',
      'https://pbs.twimg.com/media/Gabc123?format=jpg&name=orig',
      'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
      'https://example.com/media/a.jpg?name=small',
      'blob:https://x.com/1234'
    ].map(m.xOrigUrl); }""")
    check("xOrigUrl", got == [
      'https://pbs.twimg.com/media/Gabc123?format=jpg&name=orig',
      'https://pbs.twimg.com/media/Gabc123?format=jpg&name=orig',
      'https://pbs.twimg.com/media/Gabc123?format=png&name=orig',
      'https://pbs.twimg.com/media/Gabc123?format=jpg&name=orig',
      None, None, None])
    check("xSizedUrl small", page.evaluate("""async () => (await import('./common.js'))
      .xSizedUrl('https://pbs.twimg.com/media/Gabc123.jpg', 'small')""")
      == 'https://pbs.twimg.com/media/Gabc123?format=jpg&name=small')

    # 작은 주소로 우클릭 저장하면 원본 크기로 저장된다. 원본이 404 면 원래 주소로 저장된다
    click(gp, "auto", "https://pbs.twimg.com/media/AAA?format=jpg&name=small")
    click(gp, "auto", "https://pbs.twimg.com/media/BBB?format=jpg&name=small")
    files = page.evaluate(LIST, None)
    check("orig saved", "AAA.jpg jpeg 400x300" in files)
    check("orig fallback", "BBB.jpg jpeg 40x30" in files)
    # 원본 해상도 옵션을 끄면 바꾸지 않는다
    page.uncheck("#hires"); page.wait_for_timeout(300)
    click(gp, "auto", "https://pbs.twimg.com/media/AAA?format=jpg&name=small")
    check("hires off", "AAA (1).jpg jpeg 40x30" in page.evaluate(LIST, None))
    page.check("#hires"); page.wait_for_timeout(300)

    # ---- 응답 가로채기와 보관소 ----
    xp = ctx.new_page(); xerrs = []
    xp.on("pageerror", lambda e: xerrs.append(str(e)))
    xp.goto("https://x.com/tester/media"); xp.wait_for_timeout(1000)
    items = xp.evaluate("window.__isaX.list('/tester/media')")
    check("store ids", [i["tweetId"] for i in items] == ["1001", "1002", "1003", "1004", "1006", "1007", "1008", "1009"])
    check("photo urls", [m["url"] for m in items[0]["media"]] ==
          ["https://pbs.twimg.com/media/P1.jpg", "https://pbs.twimg.com/media/P2.jpg"])
    check("photo size", [items[0]["media"][0][k] for k in ("type", "w", "h")] == ["photo", 800, 600])
    check("old shape", [m["url"] for m in items[2]["media"]] == ["https://pbs.twimg.com/media/P3.jpg"])
    check("video variants mp4 only", [v["bitrate"] for v in items[1]["media"][0]["variants"]] == [256000, 2176000])
    check("other path empty", xp.evaluate("window.__isaX.list('/tester')") == [])
    check("find by poster", xp.evaluate(
      "window.__isaX.find({poster:'https://pbs.twimg.com/ext_tw_video_thumb/9/pu/img/V1?name=small'}).type") == "video")
    check("find by tweet", xp.evaluate("window.__isaX.find({tweetId:'1004'}).type") == "animated_gif")
    check("find none", xp.evaluate("window.__isaX.find({tweetId:'1001'})") is None)
    # 페이지는 원래 응답을 그대로 받고, 가로채기 오류가 페이지로 새지 않는다
    check("page untouched", xp.inner_text("#log") == EXPECTED_LOG and xerrs == [])
    # 다른 사이트에는 주입되지 않는다
    check("not on other site", gp.evaluate("typeof window.__isaX") == "undefined")
    # 끄면 새로고침 뒤 주입되지 않는다
    page.uncheck("#xModule"); page.wait_for_timeout(500)
    xp.reload(); xp.wait_for_timeout(500)
    check("off", xp.evaluate("typeof window.__isaX") == "undefined")
    page.check("#xModule"); page.wait_for_timeout(500)
    xp.reload(); xp.wait_for_timeout(1000)
    check("on again", len(xp.evaluate("window.__isaX.list('/tester/media')")) == 8)

    # ---- 우클릭 동영상 저장 ----
    sizes = lambda: page.evaluate("""async () => { const d = await navigator.storage.getDirectory(); const o = {};
      for await (const [n, h] of d.entries()) if (n.endsWith('.mp4')) o[n] = (await h.getFile()).size; return o; }""")
    rclick(xp, "#ov1")
    check("best variant", 300_000 in sizes().values())
    # X 가 막는 우클릭을 동영상 위에서만 푼다
    check("menu unblocked on video", xp.evaluate("window.pageSaw") == 0)
    rclick(xp, "#v2b")
    check("second video of tweet", 30_000 in sizes().values() and 20_000 not in sizes().values())
    # 겹쳐 있으면 위에 보이는 동영상을 저장한다 (X 의 크게 보기 창)
    rclick(xp, "#vtop")
    check("topmost video", 40_000 in sizes().values() and 20_000 not in sizes().values())
    # 길이를 알 수 없는 응답은 받는 동안 진행 중 표시를 띄운다
    badge, title = rclick(xp, "#vnl", wait=1500)
    check("progress without length", badge == "...")
    xp.wait_for_timeout(3000)
    check("saved without length", 6_000 in sizes().values())
    before = len(sizes())
    badge, title = rclick(xp, "#v3")
    check("download failure", badge == "ERR" and len(sizes()) == before)
    badge, title = rclick(xp, "#plain")
    check("no video here", badge == "ERR")
    check("page menu kept elsewhere", xp.evaluate("window.pageSaw") == 1)
    # 보관소가 없는 탭 (모듈을 끈 채 연 탭에서 다시 켠 경우)
    page.uncheck("#xModule"); page.wait_for_timeout(500); xp.reload(); xp.wait_for_timeout(500)
    check("menu removed when off", sw.evaluate("() => new Promise(r => chrome.contextMenus.update('x-video', {}, () => r(!!chrome.runtime.lastError)))"))
    page.check("#xModule"); page.wait_for_timeout(500)
    check("menu exists", sw.evaluate("() => new Promise(r => chrome.contextMenus.update('x-video', {}, () => r(!chrome.runtime.lastError)))"))
    badge, title = rclick(xp, "#ov1")
    check("needs reload", badge == "ERR" and sw.evaluate("chrome.i18n.getMessage('eXReload')") in title)
    xp.reload(); xp.wait_for_timeout(1000)
    # 우클릭한 자리를 모르는 탭(확장 설치·갱신 전에 열린 탭)도 새로고침을 안내한다
    badge, title = click(xp, "x-video")
    check("needs reload without point", badge == "ERR" and sw.evaluate("chrome.i18n.getMessage('eXReload')") in title)

    # ---- 미디어탭 일괄 저장 ----
    def bulk(pg, wait=1500): return click(pg, "x-bulk", wait=wait)
    def panel_after(action):
        with ctx.expect_page(timeout=30000) as pi: action()
        pn = pi.value; pn.wait_for_load_state(); pn.wait_for_timeout(1500); return pn
    sp = ctx.new_page(); sp.goto("https://x.com/scroller/media"); sp.wait_for_timeout(800)
    def run_scroller():
        bulk(sp); check("progress shown", sp.locator("#__isa_x").count() == 1)
    pn = panel_after(run_scroller)
    check("progress removed", sp.locator("#__isa_x").count() == 0)
    check("photos only", pn.locator(".tile").count() == 12)
    check("thumb preview", "name=small" in pn.locator(".tile img").first.get_attribute("src"))
    check("size from response", "800 x 600" in pn.locator(".tile").first.inner_text())
    check("min size filter", pn.locator(".tile:not([hidden])").count() == 11)   # 기본 최소 크기 100, 60x40 한 장 숨김
    pn.click("#save"); pn.wait_for_timeout(8000)
    saved = [f for f in page.evaluate(LIST, None) if f.startswith("scroller") and "400x300" in f]
    check("saved as orig", len(saved) == 11)
    pn.close()

    # 완료 버튼으로 중간에 멈춘다
    lp = ctx.new_page(); lp.goto("https://x.com/slow/media"); lp.wait_for_timeout(800)
    def stop_early():
        bulk(lp, 2500); lp.click("#__isa_x_done")
    pn = panel_after(stop_early)
    check("stopped early", 4 <= pn.locator(".tile").count() < 80); pn.close()

    # 수집 중 다른 화면으로 이동하면 멈추고, 처음 경로에서 모은 것으로 패널이 열린다
    lp.goto("https://x.com/slow/media"); lp.wait_for_timeout(800)
    def leave():
        bulk(lp, 2500); lp.evaluate("history.pushState({}, '', '/slow')")
    pn = panel_after(leave)
    check("navigated away", lp.locator("#__isa_x").count() == 0 and pn.locator(".tile").count() >= 4); pn.close()

    # 미디어탭이 아니면 오류
    tp = ctx.new_page(); tp.goto("https://x.com/tester/status/1"); tp.wait_for_timeout(800)
    badge, title = bulk(tp, 800)
    check("not media tab", badge == "ERR" and sw.evaluate("chrome.i18n.getMessage('eXNotMedia')") in title)

    # 보관소에 사진이 없으면 기존 선택 패널(페이지의 img)로 넘어간다
    ep = ctx.new_page(); ep.goto("https://x.com/empty/media"); ep.wait_for_timeout(800)
    pn = panel_after(lambda: bulk(ep))
    check("fallback panel", pn.locator(".tile").count() == 1); pn.close()
    # 보관소가 없는 탭이면 스크롤 없이 바로 기존 선택 패널을 연다
    page.uncheck("#xModule"); page.wait_for_timeout(500); ep.reload(); ep.wait_for_timeout(500)
    page.check("#xModule"); page.wait_for_timeout(500)
    def no_store():
        bulk(ep); check("no scroll without store", ep.locator("#__isa_x").count() == 0)
    pn = panel_after(no_store)
    check("no store fallback", pn.locator(".tile").count() == 1); pn.close()

    # ---- 동영상 탭 일괄 저장 ----
    msg = lambda key, *a: sw.evaluate("([k, a]) => chrome.i18n.getMessage(k, a)", [key, list(a)])
    vp = ctx.new_page(); vp.goto("https://x.com/vids/media?filter=video"); vp.wait_for_timeout(800)
    def run_vids():
        bulk(vp); check("video count shown", msg("xCollectingVideo", "4") and msg("xCollectingVideo", "4") in vp.locator("#__isa_x").inner_text())
    pn = panel_after(run_vids)
    check("videos only", pn.locator(".tile").count() == 4)
    check("video tile", msg("pVideo") in pn.locator(".tile").first.inner_text() and "1280 x 720" in pn.locator(".tile").first.inner_text())
    check("poster preview", pn.locator(".tile img").first.get_attribute("src").endswith("/B1.jpg"))
    pn.click("#save"); pn.wait_for_timeout(6000)
    names = [f.split()[0] for f in page.evaluate(LIST, None)]
    check("videos saved as mp4", all(n in names for n in ["b1.mp4", "b2.mp4", "bgif.mp4"]) and "b3.mp4" not in names)
    check("best quality in bulk", 50_000 in sizes().values() and 1_000 not in sizes().values())
    check("failed video reported", msg("pFailed", "1") in pn.inner_text("#status"))
    pn.close()
    # 같은 프로필의 사진 탭에서는 사진만 나온다
    vp.goto("https://x.com/vids/media"); vp.wait_for_timeout(1500)
    pn = panel_after(lambda: bulk(vp))
    check("photo tab still photos", pn.locator(".tile").count() == 1 and "VP1" in pn.locator(".tile img").first.get_attribute("src"))
    pn.close()

    # 팝업 버튼은 X 탭에서만 보인다
    def popup_hidden(pg):
        tid = tab_id(pg); q = ctx.new_page()
        q.add_init_script(f"chrome.tabs.query = async () => [await chrome.tabs.get({tid})]")
        q.goto(f"chrome-extension://{ext_id}/popup.html"); q.wait_for_timeout(500)
        hidden = q.locator("#xBulk").is_hidden(); q.close(); return hidden
    check("popup button on X", popup_hidden(sp) is False)
    check("popup button elsewhere", popup_hidden(gp) is True)

    # ---- 탭 기본값 ----
    where = lambda pg: pg.evaluate("location.pathname + location.search")
    ap = ctx.new_page()
    ap.goto("https://x.com/alice"); ap.wait_for_timeout(800)
    check("first load posts -> all", where(ap) == "/alice/all")
    ap.goto("https://x.com/alice/media"); ap.wait_for_timeout(1500)   # 두 번 로드되므로 넉넉히 기다린다
    check("first load media -> photo", where(ap) == "/alice/media?filter=photo")
    ap.goto("https://x.com/alice/media?filter=video"); ap.wait_for_timeout(800)
    check("explicit filter kept", where(ap) == "/alice/media?filter=video")
    # 바뀐 뒤 같은 주소를 곧 다시 열어도 멈추지 않는다
    ap.goto("https://x.com/alice/media"); ap.wait_for_timeout(1500)
    ap.goto("https://x.com/alice/media"); ap.wait_for_timeout(1500)
    check("reopen is not a bounce", where(ap) == "/alice/media?filter=photo")
    ap.goto("https://x.com/explore"); ap.wait_for_timeout(800)
    check("reserved path kept", where(ap) == "/explore")
    # 바꾼 주소가 원래 주소로 되돌려 보내면 반복하지 않고 그 종류를 멈춘다
    ap.goto("https://x.com/bouncer"); ap.wait_for_timeout(1500)
    check("bounce stops", where(ap) == "/bouncer" and "posts" in (ap.evaluate("localStorage.getItem('isa-x:broken')") or ""))
    ap.evaluate("localStorage.clear()")
    # x.com 의 다른 사이트(도움말 등)는 건드리지 않는다
    ap.goto("https://help.x.com/alice"); ap.wait_for_timeout(800)
    check("subdomain kept", where(ap) == "/alice")
    # 화면 안에서의 이동
    ap.goto("https://x.com/home"); ap.wait_for_timeout(800)
    def go(url, wait=300):
        ap.evaluate("(u) => window.go(u)", url); ap.wait_for_timeout(wait); return where(ap)
    pops = ap.evaluate("window.pops")
    check("spa posts -> all", go("/bob") == "/bob/all")
    check("router told once more", ap.evaluate("window.pops") == pops + 2)
    check("manual posts kept", go("/bob") == "/bob")
    check("spa media -> photo", go("/bob/media") == "/bob/media?filter=photo")
    check("manual video kept", go("/bob/media?filter=video") == "/bob/media?filter=video")
    check("manual unfiltered kept", go("/bob/media") == "/bob/media")
    check("spa reserved kept", go("/settings") == "/settings")
    check("status page kept", go("/bob/status/1") == "/bob/status/1")
    # 뒤로 가기로 돌아온 화면은 직접 고른 것을 그대로 둔다
    ap.evaluate("history.back()"); ap.wait_for_timeout(300)
    ap.evaluate("history.back()"); ap.wait_for_timeout(300)
    check("back keeps manual choice", where(ap) == "/bob/media")
    # 바꾼 주소가 없는 페이지면 되돌리고 그 종류를 멈춘다
    check("failsafe reverts", go("/ghost", 1500) == "/ghost")
    check("posts paused after failure", go("/carol") == "/carol")
    check("media still works", go("/carol/media") == "/carol/media?filter=photo")
    ap.evaluate("localStorage.clear()")
    # 옵션으로 끈다. 열려 있는 탭에 바로 반영된다
    page.uncheck("#xPostsAll"); page.wait_for_timeout(500)
    check("posts option off", go("/dave") == "/dave")
    check("media option still on", go("/dave/media") == "/dave/media?filter=photo")
    page.uncheck("#xMediaPhoto"); page.wait_for_timeout(500)
    check("media option off", go("/erin/media") == "/erin/media")
    page.check("#xPostsAll"); page.check("#xMediaPhoto"); page.wait_for_timeout(500)
    check("options on again", go("/frank") == "/frank/all")
    # X 모듈을 끄면 함께 꺼진다
    page.uncheck("#xModule"); page.wait_for_timeout(500)
    check("off with module", go("/gina") == "/gina")
    page.check("#xModule"); page.wait_for_timeout(500)
    ap.close()

    # ---- 일괄 저장 폴더 선택 ----
    page.evaluate("""async () => { const m = await import('./common.js'); const root = await navigator.storage.getDirectory();
      await m.addDir(await root.getDirectoryHandle('picked', {create:true})); await m.setActiveDir(0); }""")
    active = lambda: page.evaluate("async () => (await (await import('./common.js')).getSettings()).activeDir")
    pn = panel_after(lambda: click(gp, "panel"))
    opts = pn.evaluate("[...document.querySelector('#dir').options].map(o => [o.value, o.text])")
    check("folder list", [o[0] for o in opts] == ["0", "1", "pick"] and opts[1][1] == "picked")
    check("default folder selected", pn.input_value("#dir") == "0")
    pn.fill("#minSize", "0")   # 미리보기가 작은 주소라 기본 최소 크기에 걸린다
    pn.select_option("#dir", "1"); pn.evaluate("() => { const b = document.querySelector('#save'); b.click(); b.click(); }"); pn.wait_for_timeout(3000)
    check("saved to chosen folder", [f.split()[0] for f in page.evaluate(LIST, "picked")] == ["DIR1.jpg", "DIR2.jpg"])
    check("default folder unchanged", active() == 0)
    # 다른 폴더 선택: 고른 폴더가 등록되고 그 폴더로 저장된다 (폴더 선택 창은 자동화할 수 없어 대역을 쓴다)
    pn.evaluate("() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('fresh', {create:true}); }")
    pn.select_option("#dir", "pick"); pn.wait_for_timeout(800)
    check("picked folder listed", pn.evaluate("(() => { const s = document.querySelector('#dir'); return [s.value, s.selectedOptions[0].text]; })()") == ["2", "fresh"])
    pn.click("#save"); pn.wait_for_timeout(3000)
    check("saved to picked folder", [f.split()[0] for f in page.evaluate(LIST, "fresh")] == ["DIR1.jpg", "DIR2.jpg"])
    # 폴더 선택 창을 취소하면 고르기 전 값으로 돌아간다
    pn.select_option("#dir", "1")
    pn.evaluate("() => { window.showDirectoryPicker = async () => { throw new DOMException('cancel', 'AbortError'); }; }")
    pn.select_option("#dir", "pick"); pn.wait_for_timeout(500)
    check("cancel keeps selection", pn.input_value("#dir") == "1")
    pn.close()

    ctx.close()

print("FAILED:", fails) if fails else print("ALL OK")
sys.exit(1 if fails else 0)
