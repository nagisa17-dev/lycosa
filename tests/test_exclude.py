# 드래그/우클릭 해제 미적용 사이트 설정(우선순위, 하위 도메인, 프레임, 단축키, 팝업, 입력 정리)을 확인하는 스크립트
import sys, pathlib, tempfile, threading, http.server
from playwright.sync_api import sync_playwright

EXT = str(pathlib.Path(__file__).resolve().parent.parent)
fails = []

def check(name, cond):
    print("OK  " if cond else "FAIL", name)
    if not cond: fails.append(name)

class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        body = b"<style>p{user-select:none}</style><p>text</p>"
        if self.path == "/outer": body += f'<iframe src="http://b.test:{srv.server_port}/"></iframe>'.encode()
        self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Length", str(len(body)))
        self.end_headers(); self.wfile.write(body)

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}", "--host-resolver-rules=MAP *.test 127.0.0.1"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext = f"chrome-extension://{sw.url.split('/')[2]}"
    opt = ctx.new_page(); errs = []; opt.on("pageerror", lambda e: errs.append(str(e)))
    opt.goto(f"{ext}/options.html"); opt.wait_for_timeout(500)
    def fill(i, text): opt.fill(f"#{i}", text); opt.locator(f"#{i}").blur(); opt.wait_for_timeout(400)
    saved = lambda k: opt.evaluate("async (k) => (await (await import('./common.js')).getSettings())[k]", k)
    url = lambda host, path="/": f"http://{host}:{srv.server_port}{path}"
    free = lambda f: f.evaluate("getComputedStyle(document.querySelector('p')).userSelect") == "text"

    a = ctx.new_page(); a.goto(url("a.test")); sub = ctx.new_page(); sub.goto(url("www.a.test"))
    b = ctx.new_page(); b.goto(url("b.test")); outer = ctx.new_page(); outer.goto(url("a.test", "/outer")); outer.wait_for_timeout(500)
    inner = outer.frames[1]

    fill("dragfreeHosts", "a.test\nb.test")
    check("unblocked before exclusion", all(map(free, [a, sub, b, outer, inner])))
    fill("dragfreeExclude", " https://A.test:8080/path?x=1 \n\n")
    check("input reduced to domain", saved("dragfreeExclude") == ["a.test"] and opt.input_value("#dragfreeExclude") == "a.test")
    check("excluded site stays blocked", not free(a) and not free(outer))
    check("subdomain excluded", not free(sub))
    check("frame inside excluded site", not free(inner))
    check("other site still unblocked", free(b))

    def toggle(page):
        page.bring_to_front(); tid = sw.evaluate("async () => (await chrome.tabs.query({active:true, lastFocusedWindow:true}))[0].id")
        sw.evaluate("async (t) => chrome.commands.onCommand.dispatch('toggle-dragfree', await chrome.tabs.get(t))", tid); page.wait_for_timeout(600)
        return tid, sw.evaluate("chrome.action.getBadgeText({})")
    def popup(tid):
        q = ctx.new_page(); q.add_init_script(f"chrome.tabs.query = async () => [await chrome.tabs.get({tid})]")
        q.goto(f"{ext}/popup.html"); q.wait_for_timeout(500)
        r = q.is_checked("#dragfree"), q.is_disabled("#dragfree"), q.is_visible("#dragExcluded"); q.close(); return r
    tid, badge = toggle(a)
    check("shortcut refused", badge == "ERR" and not free(a) and saved("dragfreeHosts") == ["a.test", "b.test"])
    check("popup locked with note", popup(tid) == (False, True, True))
    tid, badge = toggle(b)
    check("shortcut works elsewhere", badge == "OFF" and not free(b))
    check("popup normal elsewhere", popup(tid) == (False, False, False))
    fill("dragfreeExclude", "")
    check("removing exclusion restores", free(a) and free(sub))
    check("no page errors", not errs)
    ctx.close()

print("FAILED:", fails) if fails else print("ALL OK")
sys.exit(1 if fails else 0)
