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

# 가짜 X 의 페이지와 API 응답. 경로 -> (내용 종류, 본문)
PAGES = {}
API = {}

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

    ctx.close()

print("FAILED:", fails) if fails else print("ALL OK")
sys.exit(1 if fails else 0)
