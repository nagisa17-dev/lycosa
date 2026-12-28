# Lycosa 의 일괄 저장, 파일명 규칙, 원본 주소, 폴더 여러 개를 확인하는 스크립트
import pathlib, threading, tempfile, http.server, functools
from PIL import Image
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parent.parent)
web = tempfile.mkdtemp()
small = Image.new("RGBA", (40, 30), (200, 30, 30, 128))
big = Image.new("RGB", (400, 300), (30, 30, 200))
small.save(f"{web}/a.avif", "AVIF"); small.save(f"{web}/b.webp", "WEBP"); small.save(f"{web}/d.png", "PNG")
small.convert("RGB").save(f"{web}/c.jpg", "JPEG")
small.save(f"{web}/t_300x300.png", "PNG"); big.save(f"{web}/t.png", "PNG")      # Shopify 식 썸네일과 원본
small.save(f"{web}/q.png", "PNG")                                              # 쿼리로 크기를 정하는 주소
open(f"{web}/hot.png", "wb").write(open(f"{web}/d.png", "rb").read())
open(f"{web}/g.html", "w").write('<div id="g" style="padding:30px"><img src="http://127.0.0.1:PORT/a.avif"><img src="b.webp"><img src="hot.png"><img src="missing.png"><i style="display:block;width:9px;height:9px;background:url(c.jpg)"></i></div>')

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith("/hot") and "localhost" not in (self.headers.get("Referer") or ""):
            self.send_error(403); return
        if self.path.startswith("/q.png") and "?" not in self.path:   # 쿼리를 떼면 실패 -> 원래 주소로 폴백
            self.send_error(404); return
        super().do_GET()
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=web))
threading.Thread(target=srv.serve_forever, daemon=True).start()
port = srv.server_port
s = open(f"{web}/g.html").read().replace("PORT", str(port)); open(f"{web}/g.html", "w").write(s)
ip, lh = f"http://127.0.0.1:{port}", f"http://localhost:{port}"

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

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    page = ctx.new_page(); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(f"chrome-extension://{ext_id}/options.html"); page.wait_for_timeout(500)
    print("options errors:", errs, "| dirs:", page.locator("#dirs").inner_text(), "| rule:", page.input_value("#nameRule"),
          "| hires:", page.is_checked("#hires"), "| rules lines:", len(page.input_value("#hiresRules").splitlines()))
    print("hiresUrl:", page.evaluate("""async () => { const m = await import('./common.js'); const r = m.DEFAULT_RULES;
        return ['https://m.media-amazon.com/images/I/71abc._AC_SX300_.jpg', 'https://m.media-amazon.com/images/I/71abc.jpg',
                'https://cdn.shopify.com/s/files/p_300x300.jpg?v=1', 'https://x.jp/a/b.jpg?w=300&fm=avif', 'https://x.jp/a/b.jpg'].map(u => m.hiresUrl(u, r)); }"""))
    # v1.2 방식 단일 폴더(dirHandle) 이어받기 확인용으로 OPFS 를 등록, 하위 폴더를 두 번째 폴더로 추가
    page.evaluate("""async () => { const m = await import('./common.js');
        const root = await navigator.storage.getDirectory();
        await m.idbSet('dirHandle', root);
        const before = (await m.getDirs()).length;
        await m.addDir(root); await m.addDir(await root.getDirectoryHandle('sub', {create:true})); await m.setActiveDir(0);
        return before; }""")
    page.wait_for_timeout(500)
    print("dirs after add:", page.locator("#dirs").inner_text().replace("\n", " / "))

    gp = ctx.new_page(); gp.goto(lh + "/g.html"); gp.bring_to_front()
    gid = sw.evaluate("async () => (await chrome.tabs.query({active:true}))[0].id")
    def click(menu, url=None, wait=1500):
        sw.evaluate("([m,u,t,p]) => chrome.contextMenus.onClicked.dispatch({menuItemId:m, srcUrl:u, frameId:0, pageUrl:p}, {id:t})",
                    [menu, url, gid, lh + "/g.html"])
        gp.wait_for_timeout(wait)
        return sw.evaluate("async () => [await chrome.action.getBadgeText({}), await chrome.action.getTitle({})]")

    print("hires shopify:", click("auto", ip + "/t_300x300.png"))
    print("hires fallback:", click("auto", ip + "/q.png?w=40"))
    print("root:", page.evaluate(LIST, None))

    # 파일명 규칙 + 일괄 저장 (missing.png 1장은 실패해야 함)
    page.fill("#nameRule", "item_{host}_{n}"); page.dispatch_event("#nameRule", "change"); page.wait_for_timeout(300)
    gp.bring_to_front(); gp.click("#g", button="right", position={"x": 5, "y": 5}); gp.keyboard.press("Escape")
    print("saveall:", click("saveall", wait=4000))
    print("root:", page.evaluate(LIST, None))

    # 다른 등록 폴더로 저장 -> 그 폴더가 고정됨
    print("dir:1:", click("dir:1", ip + "/d.png"))
    print("sub:", page.evaluate(LIST, "sub"), "| active:", page.evaluate("async () => (await (await import('./common.js')).getSettings()).activeDir"))
    print("options radios:", page.evaluate("[...document.querySelectorAll('input[name=activeDir]')].map(r => r.checked)"))

    # 권한 없는 폴더 대역이 없으므로, 폴더 미등록 상태의 일괄 저장이 저장 창으로 넘어가는지 확인
    page.evaluate("async () => { const m = await import('./common.js'); await m.idbSet('dirs', []); }")
    with ctx.expect_page() as pi:
        gp.bring_to_front(); click("saveall", wait=3000)
    sp = pi.value; sp.wait_for_load_state(); sp.wait_for_timeout(500)
    print("batch window | name:", sp.locator("#name").inner_text(), "| button:", sp.locator("#main").inner_text())
    ctx.close()
