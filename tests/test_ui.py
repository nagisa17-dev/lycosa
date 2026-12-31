# 팝업, 옵션, 선택 패널의 화면 구성(공통 스타일, 다크 모드, 옵션 묶음, 폴더 전환, 범위 선택)을 확인하는 스크립트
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

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith("/i"): body, ctype = jpeg(300, 200), "image/jpeg"
        else: body, ctype = "".join(f'<img src="/i{n}.jpg">' for n in range(8)).encode(), "text/html"
        self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext = f"chrome-extension://{sw.url.split('/')[2]}"
    bg = lambda pg: pg.evaluate("getComputedStyle(document.body).backgroundColor")
    WHITE = "rgb(255, 255, 255)"

    site = ctx.new_page(); site.goto(f"http://localhost:{srv.server_port}/"); site.wait_for_timeout(500); site.bring_to_front()
    tid = sw.evaluate("async () => (await chrome.tabs.query({active:true, lastFocusedWindow:true}))[0].id")
    def popup():
        q = ctx.new_page(); q.add_init_script(f"chrome.tabs.query = async () => [await chrome.tabs.get({tid})]")
        q.goto(f"{ext}/popup.html"); q.wait_for_timeout(500); return q

    # ---- 공통 스타일과 다크 모드 ----
    opt = ctx.new_page(); opt.goto(f"{ext}/options.html"); opt.wait_for_timeout(500)
    for name in ["options", "popup", "panel", "save"]:
        pg = ctx.new_page(); pg.goto(f"{ext}/{name}.html"); pg.wait_for_timeout(300)
        check(f"{name} uses shared style", pg.locator('link[rel=stylesheet][href="ui.css"]').count() == 1)
        check(f"{name} light", bg(pg) == WHITE)
        pg.emulate_media(color_scheme="dark")
        check(f"{name} dark", bg(pg) != WHITE)
        pg.close()

    # ---- 옵션 묶음 ----
    inside = lambda group, ids: all(opt.locator(f"#{group} #{i}").count() == 1 for i in ids)
    check("save group", inside("gSave", ["dirs", "addDir", "subfolder", "nameRule"]) and opt.locator('#gSave input[name="mode"]').count() == 2)
    check("image group", inside("gImage", ["map", "quality", "hires", "hiresRules", "minSize"]))
    check("x group", inside("gX", ["xModule", "xPostsAll", "xMediaPhoto"]))
    check("other group", inside("gEtc", ["captureFormat", "uaTemplates", "dragfreeHosts", "dragfreeExclude"]))
    check("group links", opt.evaluate("[...document.querySelectorAll('#nav a')].map(a => a.getAttribute('href'))") == ["#gSave", "#gImage", "#gX", "#gEtc"])
    check("group titles", all(opt.locator(f"#{g} > h2").inner_text().strip() for g in ["gSave", "gImage", "gX", "gEtc"]))

    # ---- 팝업 ----
    q = popup()
    check("no folder row without folders", q.locator("#dirRow").is_hidden())
    check("more is folded", q.locator("#more").get_attribute("open") is None and q.locator("#more #uaSite").count() == 1 and q.locator("#more #editShortcut").count() == 1)
    q.close()
    opt.evaluate("""async () => { const m = await import('./common.js'); const r = await navigator.storage.getDirectory();
      await m.addDir(await r.getDirectoryHandle('Pictures', {create:true})); await m.addDir(await r.getDirectoryHandle('Reference', {create:true})); }""")
    active = lambda: opt.evaluate("async () => (await (await import('./common.js')).getSettings()).activeDir")
    q = popup()
    check("folder shown", q.locator("#dirRow").is_visible() and q.evaluate("[...document.querySelector('#dir').options].map(o => o.text)") == ["Pictures", "Reference"]
          and q.input_value("#dir") == str(active()))
    q.select_option("#dir", "0"); q.wait_for_timeout(500)
    check("folder switched", active() == 0)
    q.close()
    opt.evaluate("async () => { const m = await import('./common.js'); const s = await m.getSettings(); s.mode = 'dialog'; await m.saveSettings(s); }")
    q = popup()
    check("no folder row in dialog mode", q.locator("#dirRow").is_hidden())
    q.close()

    # ---- 선택 패널 ----
    pn = ctx.new_page(); pn.goto(f"{ext}/panel.html?tab={tid}"); pn.wait_for_timeout(1500)
    boxes = lambda: pn.evaluate("[...document.querySelectorAll('.tile input')].map(b => b.checked)")
    pn.click("#none")
    pn.locator(".tile").nth(1).click(); pn.locator(".tile").nth(5).click(modifiers=["Shift"])
    check("shift selects range", boxes() == [False, True, True, True, True, True, False, False])
    pn.locator(".tile").nth(3).click(); pn.locator(".tile").nth(4).click(modifiers=["Shift"])
    check("shift clears range", boxes() == [False, True, True, False, False, True, False, False])
    check("save is the main button", "primary" in (pn.locator("#save").get_attribute("class") or ""))
    ctx.close()

print("FAILED:", fails) if fails else print("ALL OK")
sys.exit(1 if fails else 0)
