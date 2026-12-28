# Lycosa 의 캡처, 드래그 해제, UA, 패널, 하위 폴더, 단축키 저장, Markdown 을 확인하는 스크립트
import pathlib, threading, tempfile, http.server, functools, sys
from PIL import Image
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parent.parent)
OUT = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
web = tempfile.mkdtemp()
Image.new("RGBA", (300, 200), (200, 30, 30, 255)).save(f"{web}/a.avif", "AVIF")
Image.new("RGB", (300, 200), (30, 160, 30)).save(f"{web}/b.webp", "WEBP")
Image.new("RGB", (20, 20), (0, 0, 0)).save(f"{web}/icon.png", "PNG")
open(f"{web}/p.html", "w", encoding="utf-8").write("""<!doctype html><meta charset=utf-8><title>Test: Page/1</title>
<style>body{margin:0;user-select:none} header{position:fixed;top:0;left:0;right:0;height:40px;background:#fc0}
section{height:900px} footer{position:fixed;bottom:0;left:0;right:0;height:30px;background:#0cf}</style>
<header>HEAD</header><article><h1>Test: Page/1</h1><p>Hello <b>bold</b> and <a href="/x">link</a>. Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.</p>
<ul><li>one</li><li>two</li></ul><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>
<section style="background:linear-gradient(#fff,#f00)"><img id=i1 src="a.avif"><img src="b.webp"><img src="icon.png"></section>
<section style="background:linear-gradient(#f00,#00f)"></section><section style="background:linear-gradient(#00f,#0f0)"></section></article>
<footer>FOOT</footer>
<script>document.addEventListener('contextmenu', e => { e.preventDefault(); window.blocked = (window.blocked||0)+1; });
document.addEventListener('copy', e => { e.preventDefault(); window.copyBlocked = 1; });
document.title; window.uaAtLoad = navigator.userAgent;</script>""")

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == "/ua":
            b = (self.headers.get("User-Agent") or "").encode()
            self.send_response(200); self.send_header("Content-Type", "text/plain"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
        super().do_GET()
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(H, directory=web))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://localhost:{srv.server_port}"

LIST = """async () => {
    const out = [];
    const walk = async (d, prefix) => { for await (const [n, h] of d.entries()) {
        if (h.kind === 'directory') { await walk(h, prefix + n + '/'); continue; }
        const f = await h.getFile(); const bmp = await createImageBitmap(f).catch(() => null);
        const headTxt = new TextDecoder().decode(await f.slice(0, 5).arrayBuffer()).replace(/[^ -~]/g, '.');
        out.push(prefix + n + ' | ' + f.size + 'B | ' + (bmp ? bmp.width + 'x' + bmp.height : headTxt));
    } };
    await walk(await navigator.storage.getDirectory(), '');
    return out.sort();
}"""
CLEAR = "async () => { const d = await navigator.storage.getDirectory(); for await (const n of d.keys()) await d.removeEntry(n, {recursive:true}); }"
SET = "async (patch) => { const m = await import('./common.js'); await m.saveSettings({ ...(await m.getSettings()), ...patch }); }"

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel="chromium", headless=True, viewport={"width": 800, "height": 600},
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    sw_errs = []; sw.on("console", lambda m: sw_errs.append(m.text) if m.type == "error" else None)
    opt = ctx.new_page(); errs = []
    opt.on("pageerror", lambda e: errs.append("options: " + str(e)))
    opt.goto(f"chrome-extension://{ext_id}/options.html"); opt.wait_for_timeout(400)
    pop = ctx.new_page(); pop.on("pageerror", lambda e: errs.append("popup: " + str(e)))
    pop.goto(f"chrome-extension://{ext_id}/popup.html"); pop.wait_for_timeout(400)
    print("page errors:", errs, "| popup text:", " ".join(pop.inner_text("body").split())[:160])
    pop.close()
    opt.evaluate("async () => { const m = await import('./common.js'); await m.addDir(await navigator.storage.getDirectory()); }")

    tab = ctx.new_page(); tab.goto(base + "/p.html"); tab.bring_to_front()
    tid = sw.evaluate("async () => (await chrome.tabs.query({active:true}))[0].id")
    def msg(m, wait=1500):
        sw.evaluate("async ([m, t]) => { const tab = await chrome.tabs.get(t); const {capture} = self.__t || {}; }", [m, tid])
    def command(cmd, wait=1500):
        sw.evaluate("async ([c, t]) => chrome.commands.onCommand.dispatch(c, await chrome.tabs.get(t))", [cmd, tid])
        tab.wait_for_timeout(wait)
        return sw.evaluate("async () => [await chrome.action.getBadgeText({}), await chrome.action.getTitle({})]")
    def menu(mid, wait=1500, **info):
        sw.evaluate("async ([i, t]) => chrome.contextMenus.onClicked.dispatch(i, await chrome.tabs.get(t))", [{"menuItemId": mid, "frameId": 0, "pageUrl": base + "/p.html", **info}, tid])
        tab.wait_for_timeout(wait)
        return sw.evaluate("async () => [await chrome.action.getBadgeText({}), await chrome.action.getTitle({})]")

    # C 캡처
    print("C full png:", menu("cap-full", 6000))
    opt.evaluate(SET, {"captureFormat": "pdf"}); print("C full pdf:", menu("cap-full", 6000))
    opt.evaluate(SET, {"captureFormat": "jpg"})
    menu("cap-area", 500); tab.mouse.move(100, 100); tab.mouse.down(); tab.mouse.move(400, 300, steps=4); tab.mouse.up(); tab.wait_for_timeout(2000)
    print("C area jpg:", sw.evaluate("chrome.action.getBadgeText({})"), "| scroll restored:", tab.evaluate("scrollY"),
          "| fixed restored:", tab.evaluate("getComputedStyle(document.querySelector('header')).visibility"))
    files = opt.evaluate(LIST); print("\n".join("  " + f for f in files))
    pdf = opt.evaluate("""async () => { const d = await navigator.storage.getDirectory(); for await (const [n, h] of d.entries()) if (n.endsWith('.pdf')) return [...new Uint8Array(await (await h.getFile()).arrayBuffer())]; }""")
    open(OUT + "/cap.pdf", "wb").write(bytes(pdf))
    png = opt.evaluate("""async () => { const d = await navigator.storage.getDirectory(); for await (const [n, h] of d.entries()) if (n.endsWith('.png')) return [...new Uint8Array(await (await h.getFile()).arrayBuffer())]; }""")
    open(OUT + "/cap.png", "wb").write(bytes(png))
    opt.evaluate(CLEAR)

    # A 드래그/우클릭 해제
    tab.click("h1", button="right"); tab.keyboard.press("Escape")
    before = [tab.evaluate("window.blocked"), tab.evaluate("getComputedStyle(document.body).userSelect")]
    r = command("toggle-dragfree", 800)
    tab.click("h1", button="right"); tab.keyboard.press("Escape")
    print("A before:", before, "| toggle:", r[0], "| after:", [tab.evaluate("window.blocked"), tab.evaluate("getComputedStyle(document.querySelector('p')).userSelect")],
          "| hosts:", opt.evaluate("async () => (await (await import('./common.js')).getSettings()).dragfreeHosts"))
    print("A toggle off:", command("toggle-dragfree", 800)[0], "| userSelect:", tab.evaluate("getComputedStyle(document.querySelector('p')).userSelect"))

    # B User-Agent
    ua = opt.evaluate("async () => { const m = await import('./common.js'); return m.parseUaTemplates(m.DEFAULT_UA)[0].ua; }")
    opt.evaluate(SET, {"uaSites": {"localhost": ua}}); opt.wait_for_timeout(1000)
    tab.reload(); tab.wait_for_timeout(500)
    print("B header iPhone:", "iPhone" in tab.evaluate("fetch('/ua').then(r => r.text())"), "| nav.userAgent iPhone:", "iPhone" in tab.evaluate("navigator.userAgent"),
          "| at load:", "iPhone" in tab.evaluate("window.uaAtLoad"), "| platform:", tab.evaluate("navigator.platform"), "| uaData:", tab.evaluate("typeof navigator.userAgentData"))
    opt.evaluate(SET, {"uaSites": {}}); opt.wait_for_timeout(1000); tab.reload(); tab.wait_for_timeout(500)
    print("B off header:", "iPhone" in tab.evaluate("fetch('/ua').then(r => r.text())"), "| nav:", "iPhone" in tab.evaluate("navigator.userAgent"))

    # E 하위 폴더 + 단축키 저장, Markdown
    opt.evaluate(SET, {"subfolder": "title"})
    tab.bring_to_front(); tab.hover("#i1")
    print("E hover save:", command("save-hover", 2000))
    print("MD save:", menu("md-save", 1500))
    # D 패널
    panel = ctx.new_page(); panel.on("pageerror", lambda e: errs.append("panel: " + str(e)))
    panel.goto(f"chrome-extension://{ext_id}/panel.html?tab={tid}"); panel.wait_for_timeout(1500)
    print("D panel:", " ".join(panel.inner_text("body").split())[:200])
    panel.get_by_text("선택 저장").click(); panel.wait_for_timeout(3000)
    print("D after save:", " ".join(panel.inner_text("body").split())[:120], "| errors:", errs)
    files = opt.evaluate(LIST); print("\n".join("  " + f for f in files))
    md = opt.evaluate("""async () => { const walk = async (d) => { for await (const [n, h] of d.entries()) { if (h.kind === 'directory') { const r = await walk(h); if (r) return r; } else if (n.endsWith('.md')) return (await h.getFile()).text(); } }; return walk(await navigator.storage.getDirectory()); }""")
    print("--- md ---\n" + (md or "")[:600])
    print("sw console errors:", sw_errs[:5])
    ctx.close()
