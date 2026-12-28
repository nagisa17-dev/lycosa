# Lycosa 확장을 번들 Chromium 에 로드해 이미지 저장 기본 흐름을 확인하는 스크립트
import pathlib, io, sys, threading, tempfile, http.server, functools
from PIL import Image
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parent.parent)
web = tempfile.mkdtemp()
img = Image.new("RGBA", (40, 30), (200, 30, 30, 128))
made = []
for name, fmt in [("a.avif", "AVIF"), ("b.webp", "WEBP"), ("c.jpg", "JPEG"), ("d.png", "PNG")]:
    try:
        (img.convert("RGB") if fmt == "JPEG" else img).save(f"{web}/{name}", fmt)
        made.append(name)
    except Exception as e:
        print("skip", name, e)
# 확장자는 jpg 인데 실제 내용은 webp 인 경우
open(f"{web}/fake.jpg", "wb").write(open(f"{web}/b.webp", "rb").read()); made.append("fake.jpg")

open(f"{web}/hot.png", "wb").write(open(f"{web}/d.png", "rb").read()); made.append("hot.png")
open(f"{web}/page.jpg", "wb").write(b"<html><body>login</body></html>"); made.append("page.jpg")

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        # Referer 없으면 거부하는 핫링크 차단 흉내
        if self.path.startswith("/hot") and "localhost" not in (self.headers.get("Referer") or ""):
            self.send_error(403); return
        super().do_GET()
    def guess_type(self, path):
        return "text/html" if path.endswith("page.jpg") else super().guess_type(path)
handler = functools.partial(H, directory=web)
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{srv.server_port}"

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(
        tempfile.mkdtemp(), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(f"chrome-extension://{ext_id}/options.html")
    page.wait_for_timeout(500)
    print("options errors:", errs, "| selects:", page.locator("select").count(),
          "| radios:", page.locator("input[type=radio]").count())
    # OPFS 폴더를 고정 폴더 대역으로 등록
    page.evaluate("""async () => {
        const m = await import('./common.js');
        await m.idbSet('dirHandle', await navigator.storage.getDirectory());
    }""")
    page_url = f"http://localhost:{srv.server_port}/d.png"
    tab = ctx.new_page(); tab.goto(page_url)
    tab_id = sw.evaluate("async () => (await chrome.tabs.query({active:true}))[0].id")

    def click(menu, name):
        sw.evaluate("([m,u,t,p]) => chrome.contextMenus.onClicked.dispatch({menuItemId:m, srcUrl:u, frameId:0, pageUrl:p}, {id:t})",
                    [menu, f"{base}/{name}", tab_id, page_url])
        page.wait_for_timeout(1200)
        return sw.evaluate("async () => [await chrome.action.getBadgeText({}), await chrome.action.getTitle({})]")

    for menu, name in [("auto", n) for n in made] + [("jpg", "d.png"), ("orig", "b.webp"), ("auto", "d.png")]:
        if name in ("c.jpg", "fake.jpg", "page.jpg"): continue
        print(menu, name, "->", click(menu, name))

    files = page.evaluate("""async () => {
        const m = await import('./common.js');
        const d = await navigator.storage.getDirectory(); const out = [];
        for await (const [n, h] of d.entries()) {
            const f = await h.getFile();
            out.push(n + ' = ' + m.detectFormat(new Uint8Array(await f.slice(0,512).arrayBuffer())) + ' ' + f.size);
        }
        return out.sort();
    }""")
    print("\n".join(files))

    # 대화상자 모드: save.html 창이 뜨는지
    page.evaluate("async () => { const m = await import('./common.js'); const s = await m.getSettings(); s.mode='dialog'; await m.saveSettings(s); }")
    with ctx.expect_page() as pi:
        click("auto", "a.avif" if "a.avif" in made else "b.webp")
    sp = pi.value; sp.wait_for_load_state(); sp.wait_for_timeout(500)
    print("save window:", sp.url.split("/")[-1], "| name:", sp.locator("#name").inner_text(),
          "| button:", sp.locator("#main").inner_text(), "| focused:", sp.evaluate("document.activeElement.id"))
    with ctx.expect_page() as pi:
        click("pick", "b.webp")
    sp = pi.value; sp.wait_for_load_state(); sp.wait_for_timeout(500)
    print("pick window | name:", sp.locator("#name").inner_text(), "| button:", sp.locator("#main").inner_text(),
          "| other hidden:", sp.locator("#other").is_hidden())
    # 하위 이미지 주소 복사
    open(web + "/g.html", "w").write('<div id="g" style="padding:30px"><img src="d.png"><img src="b.webp"><i style="display:block;width:9px;height:9px;background:url(c.jpg)"></i></div><p id="t">text</p>')
    ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    gp = ctx.new_page(); gp.goto(f"http://localhost:{srv.server_port}/g.html"); gp.bring_to_front()
    gid = sw.evaluate("async () => (await chrome.tabs.query({active:true}))[0].id")
    for sel, pos in [("#g", {"x": 5, "y": 5}), ("#g img", None), ("#t", None)]:
        gp.click(sel, button="right", position=pos); gp.keyboard.press("Escape")
        sw.evaluate("t => chrome.contextMenus.onClicked.dispatch({menuItemId:'urls', frameId:0}, {id:t})", gid)
        gp.wait_for_timeout(800)
        print("urls", sel, "-> badge", sw.evaluate("chrome.action.getBadgeText({})"), "| clip:", gp.evaluate("navigator.clipboard.readText()").split("\n"))
    ctx.close()
