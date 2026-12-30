# 프레임 안의 이미지, 지연 로딩 이미지, 네이버 원본 주소를 확인하는 스크립트
import io, sys, pathlib, tempfile, threading, http.server
from PIL import Image
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parent.parent)
fails = []

def check(name, cond):
    print("OK  " if cond else "FAIL", name)
    if not cond: fails.append(name)

def jpeg(w, h):
    buf = io.BytesIO(); Image.new("RGB", (w, h), (30, 90, 160)).save(buf, "JPEG"); return buf.getvalue()

SIZES = {"/top.jpg": (300, 200), "/plain.jpg": (320, 240), "/small.jpg": (80, 80), "/big.jpg": (400, 300)}
PAGES = {
    # 네이버 블로그처럼 본문이 프레임 안에 있는 페이지
    "/": '<img src="/top.jpg"><iframe id="mainFrame" src="/frame.html" width="600" height="400"></iframe>',
    # 지연 로딩: src 는 작은 미리보기, 진짜 주소는 data-lazy-src
    "/frame.html": '<div id="post"><img id="lz" src="/small.jpg?type=w80_blur" data-lazy-src="/big.jpg?type=w966"><img src="/plain.jpg"></div>',
}

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        path = self.path.split("?")[0]
        if path in SIZES: body, ctype = jpeg(*SIZES[path]), "image/jpeg"
        elif path in PAGES: body, ctype = PAGES[path].encode(), "text/html"
        else: body, ctype = b"", "text/plain"
        self.send_response(200 if body else 404); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://localhost:{srv.server_port}"

LIST = """async () => {
    const d = await navigator.storage.getDirectory(); const out = [];
    for await (const [n, h] of d.entries()) if (h.kind === 'file') { const b = await createImageBitmap(await h.getFile()); out.push(n + ' ' + b.width + 'x' + b.height); }
    return out.sort();
}"""

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext = f"chrome-extension://{sw.url.split('/')[2]}"
    opt = ctx.new_page(); opt.goto(f"{ext}/options.html"); opt.wait_for_timeout(500)
    opt.evaluate("async () => { const m = await import('./common.js'); await m.addDir(await navigator.storage.getDirectory()); }")

    # ---- 네이버 원본 주소 ----
    got = opt.evaluate("""async () => { const m = await import('./common.js'); return [
      'https://postfiles.pstatic.net/MjAy/MDAx.abc.JPEG/0.jpg?type=w80_blur',
      'https://postfiles.pstatic.net/MjAy/MDAx.abc.JPEG/0.jpg?type=w966',
      'https://postfiles.pstatic.net/MjAy/MDAx.abc.JPEG/0.jpg',
      'https://ssl.pstatic.net/static/blog/a.gif',
      'https://example.com/a.jpg?type=w966',
    ].map(m.naverOrigUrl); }""")
    O = "https://postfiles.pstatic.net/MjAy/MDAx.abc.JPEG/0.jpg?type=w3840"
    check("naver original url", got == [O, O, O, None, None])

    site = ctx.new_page(); site.goto(base + "/"); site.wait_for_timeout(800); site.bring_to_front()
    tid = sw.evaluate("async () => (await chrome.tabs.query({active:true, lastFocusedWindow:true}))[0].id")

    # ---- 선택 패널: 프레임 안의 이미지도 모으고, 지연 로딩은 진짜 주소를 쓴다 ----
    pn = ctx.new_page(); pn.goto(f"{ext}/panel.html?tab={tid}"); pn.wait_for_timeout(1500)
    srcs = sorted(s.replace(base, "") for s in pn.evaluate("[...document.querySelectorAll('.tile img')].map(i => i.src)"))
    check("images from frames", srcs == ["/big.jpg?type=w966", "/plain.jpg", "/top.jpg"])
    pn.close()

    # ---- 프레임 안에서 우클릭 일괄 저장: 작은 미리보기 때문에 지연 로딩 이미지가 빠지지 않는다 ----
    frame_id = sw.evaluate("""async (t) => (await chrome.scripting.executeScript({target:{tabId:t, allFrames:true}, func:() => location.pathname}))
      .find(r => r.result === '/frame.html').frameId""", tid)
    site.bring_to_front(); site.frame_locator("#mainFrame").locator("#post").click(button="right", position={"x": 5, "y": 5}); site.keyboard.press("Escape")
    sw.evaluate("([t, f, u]) => chrome.contextMenus.onClicked.dispatch({menuItemId:'saveall', frameId:f, pageUrl:u}, {id:t, url:u})", [tid, frame_id, base + "/"])
    site.wait_for_timeout(3000)
    files = opt.evaluate(LIST)
    check("lazy image saved from real address", files == ["big.jpg 400x300", "plain.jpg 320x240"])
    ctx.close()

print("FAILED:", fails) if fails else print("ALL OK")
sys.exit(1 if fails else 0)
