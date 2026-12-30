# Lycosa 의 X 모듈(원본 주소, 응답 가로채기, 동영상 저장, 미디어탭 일괄 저장)을 가짜 X 로 확인하는 스크립트
# x.com, api.x.com, pbs.twimg.com, video.twimg.com 을 로컬 HTTPS 서버로 돌린다. openssl 이 필요하다
import io, json, pathlib, shutil, ssl, subprocess, sys, tempfile, threading, http.server
from urllib.parse import urlparse, parse_qs
from PIL import Image
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parent.parent)
HOSTS = ["x.com", "api.x.com", "pbs.twimg.com", "video.twimg.com"]
fails = []

def check(name, cond):
    print("OK  " if cond else "FAIL", name)
    if not cond: fails.append(name)

def jpeg(w, h):
    buf = io.BytesIO(); Image.new("RGB", (w, h), (30, 30, 200)).save(buf, "JPEG"); return buf.getvalue()
BIG, SMALL = jpeg(400, 300), jpeg(40, 30)
VIDEO_SIZES = {"hi": 300_000, "lo": 10_000, "gif": 5_000, "v2a": 20_000, "v2b": 30_000}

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
    tweet("1007", [video("https://pbs.twimg.com/amplify_video_thumb/7/img/V3.jpg", [(832000, "fail/v3")])])])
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
<p id="plain">plain text</p>
<script>window.pageSaw = 0; document.addEventListener('contextmenu', (e) => { window.pageSaw++; e.preventDefault(); }, true);</script>
""" % (VID % ("v1", "ext_tw_video_thumb/9/pu/img/V1"), VID % ("v2a", "amplify_video_thumb/8/img/V2A"),
       VID % ("v2b", "amplify_video_thumb/8/img/V2B"), VID % ("v3", "amplify_video_thumb/7/img/V3"))
PAGES["/tester/media"] = "<p id=log></p>" + ARTICLES + "<script>" + LOAD + """
(async () => { document.getElementById('log').textContent = [await xhr('UserMedia?p=1'), await viaFetch('UserMedia?p=2'),
  await xhr('Broken'), await viaFetch('Broken'), await xhr('Blob', 'blob')].join(' '); })();
</script>"""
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
            name = url.path.split("/")[-1].split(".")[0]
            return self.send(200, "video/mp4", b"v" * VIDEO_SIZES[name])
        if host == "x.com" and url.path in PAGES: return self.send(200, "text/html; charset=utf-8", PAGES[url.path].encode())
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
open(f"{plain}/g.html", "w", encoding="utf-8").write('<p id="g">plain</p>')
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
    check("store ids", [i["tweetId"] for i in items] == ["1001", "1002", "1003", "1004", "1006", "1007"])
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
    check("on again", len(xp.evaluate("window.__isaX.list('/tester/media')")) == 6)

    # ---- 우클릭 동영상 저장 ----
    sizes = lambda: page.evaluate("""async () => { const d = await navigator.storage.getDirectory(); const o = {};
      for await (const [n, h] of d.entries()) if (n.endsWith('.mp4')) o[n] = (await h.getFile()).size; return o; }""")
    rclick(xp, "#ov1")
    check("best variant", 300_000 in sizes().values())
    # X 가 막는 우클릭을 동영상 위에서만 푼다
    check("menu unblocked on video", xp.evaluate("window.pageSaw") == 0)
    rclick(xp, "#v2b")
    check("second video of tweet", 30_000 in sizes().values() and 20_000 not in sizes().values())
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

    ctx.close()

print("FAILED:", fails) if fails else print("ALL OK")
sys.exit(1 if fails else 0)
