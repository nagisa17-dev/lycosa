<p align="center"><img src="icons/icon128.png" width="96" alt="Lycosa"></p>

# Lycosa

A Chrome extension (Manifest V3) for collecting things from web pages into your own folders: images in the format you want, page captures, and Markdown. It also removes the usual obstacles on the way: AVIF/WebP-only downloads, blocked right-click and text selection, and User-Agent based page switching.

No build step, no dependencies, no network calls of its own. The UI is in English and Korean, chosen by the browser language.

[한국어 설명](#한국어)

![Options page](docs/options.png)

## Features

- **Save images in a chosen format.** Detects the real format from the file bytes and converts per a source-format table (default: AVIF and WebP become PNG). Right-click menu: auto, PNG, JPG, WebP, original.
- **Save location that sticks.** Writes straight into folders you register (File System Access API), with no dialog. Several folders can be registered and picked from the right-click menu. A classic save dialog mode is also available.
- **Bulk save and URL copy.** Save or copy the URLs of every image under the element you right-clicked, or open the image picker panel to filter by size, choose (Shift+click selects a range), and pick which registered folder to save into.
- **Original-resolution fetch.** Rewrites thumbnail URLs with editable regex rules and falls back to the original URL when that fails.
- **File name rules and subfolders.** `{name}`, `{n}`, `{date}`, `{host}`; optional subfolder per page title or domain.
- **Page capture.** Full page, visible area, or a dragged region, saved as PNG, JPG or PDF.
- **Markdown export.** Saves or copies the page (or the current selection) as Markdown.
- **Re-enable right-click, selection and copy.** Per site, toggled with `Alt+1`.
- **User-Agent switcher.** Pick from editable templates, per site or for all sites.
- **X (Twitter) extras.** Saves X images at original size, saves X videos as MP4 from the right-click menu, and bulk-saves the photos (or, on the Videos filter, the videos) of a profile's Media tab by scrolling it for you. Also opens profiles on All posts and Photos instead of X's defaults. Each part can be turned off in the options.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click "Load unpacked" and select the repository folder.
4. Reload tabs that were already open.

Shortcuts (`Alt+1` toggle right-click/selection unblock, `Alt+2` save the image under the cursor) can be changed at `chrome://extensions/shortcuts`.

## Permissions and privacy

Lycosa sends nothing anywhere. It has no server, no analytics and no remote code. Settings stay in the browser's local extension storage.

On x.com the X features read the responses X itself has already loaded, inside the page, to find image and video addresses. Lycosa makes no requests to X's API of its own and sends that data nowhere. Turn off "Enable X features" in the options and nothing is injected into x.com.

| Permission | Why |
| --- | --- |
| Access to all sites | Fetch images, read the page for capture and Markdown, and run the per-site features on any page |
| `declarativeNetRequestWithHostAccess` | Set the `User-Agent` header when you enable it, and send a `Referer` when an image host refuses hotlinked downloads |
| `scripting` | Run the capture, collection and Markdown code in the page |
| `contextMenus`, `storage`, `clipboardWrite` | Right-click menu, settings, copying URLs and Markdown |

## Limits

- The folder picker rejects system folders such as Downloads or Desktop themselves; pick a subfolder. Folder permission may need one click to re-grant after the browser restarts.
- Full-page capture stops at 50 screens, only follows the main document scroll, and may miss images that load lazily.
- Unblocking does not remove transparent overlays placed over images.
- Sites that detect mobile devices by screen size or touch support may ignore the User-Agent change.
- Converting animated images to another format keeps only the first frame.
- X features depend on how X's site works today and may stop working when X changes. Reload X tabs that were open before the extension was installed or the X option was turned on.
- X bulk save only covers what the Media tab loads while scrolling, and stops at 2000 items. It collects photos on the Photos filter and videos on the Videos filter, one kind per run. Photos from other accounts can slip in right after switching tabs; untick them in the panel. Videos are saved one at a time, and videos without an MP4 version (live streams) are not supported.
- On X videos the browser's right-click menu replaces X's own video menu while the X option is on.
- The X tab defaults rewrite profile addresses (`/{user}` to `/{user}/all`, `/{user}/media` to `/{user}/media?filter=photo`). If X answers that the page does not exist, Lycosa reverts and pauses that rewrite for 30 minutes. A choice you make in X's own dropdown is left alone.

## Responsible use

Saving content, re-enabling copy and changing the User-Agent can conflict with a site's terms of use or with copyright. You are responsible for how you use this tool and for the content you save.

## Development

Plain JavaScript modules; edit and reload the extension. Smoke scripts in `tests/` load the extension into Playwright's bundled Chromium and print what each feature produced (they print results, they are not assertions). `tests/test_x.py` is different: it serves a fake x.com from a local HTTPS server, checks each result and exits non-zero on failure. It needs `openssl` on the PATH. `tests/test_ui.py` checks the popup, options and panel layout the same way.

```
pip install playwright pillow
playwright install chromium
python tests/test_basic.py
python tests/test_batch.py
python tests/test_features.py
python tests/test_x.py
python tests/test_frames.py
python tests/test_ui.py
```

Native folder and save dialogs cannot be automated, so the scripts use the origin private file system as the target folder.

## License

MIT. See [LICENSE](LICENSE).

`x-tabs.js` is adapted from [Photos First for X](https://github.com/stland6338/x-profile-tab-defaults) by tland, MIT License.

---

## 한국어

웹 페이지에서 이미지, 캡처, 글을 내 폴더로 가져오는 Chrome 확장입니다. AVIF/WebP 로만 저장되는 문제, 우클릭과 드래그 차단, User-Agent 에 따른 페이지 분기도 함께 풀어 줍니다. 자체 서버나 통계 수집이 없고 데이터를 외부로 보내지 않습니다.

### 설치

1. 이 저장소를 내려받습니다.
2. `chrome://extensions` 에서 개발자 모드를 켭니다.
3. "압축해제된 확장 프로그램을 로드합니다" 로 저장소 폴더를 선택합니다.
4. 이미 열려 있던 탭은 새로고침합니다.

### 사용

- 이미지 우클릭: 자동 형식/PNG/JPG/WebP/원본 저장, 등록한 다른 폴더에 저장, 폴더를 골라 저장.
- 페이지 우클릭: 하위 이미지 일괄 저장, 하위 이미지 주소 복사, 이미지 선택 패널, 전체 페이지 캡처, 선택 영역 캡처, Markdown 저장.
- 툴바 아이콘: 캡처(형식 선택), 이미지 선택 패널, Markdown 저장/복사, 드래그/우클릭 해제, User-Agent, 설정.
- X(x.com): 이미지는 원본 크기로 저장됩니다. 동영상 위에서 우클릭하면 "X 동영상 저장"(가장 높은 화질의 mp4), 프로필 미디어탭에서 우클릭 또는 툴바 아이콘으로 "X 미디어탭 일괄 저장"(자동으로 스크롤하며 사진을 모아 선택 패널에 표시, 최대 2000장. 미디어 탭의 [동영상]에서 실행하면 동영상을 모아 mp4 로 저장). X 가 받아온 응답을 페이지 안에서 읽기만 하며 X 로 따로 요청을 보내지 않습니다. 옵션의 "X 기능 사용" 으로 끌 수 있고, 켜기 전에 열려 있던 X 탭은 새로고침해야 합니다. X 가 바뀌면 동작하지 않을 수 있습니다.
- X 프로필: 게시물 탭은 [전체], 미디어 탭은 [사진]으로 열립니다. 드롭다운에서 직접 고른 것은 그대로 두며, 옵션에서 각각 끌 수 있습니다.
- 이미지 선택 패널: "저장 위치" 에서 등록한 폴더를 골라 저장할 수 있습니다. 등록한 폴더를 고르면 기본 폴더는 바뀌지 않습니다.
- 팝업 위쪽의 "저장 폴더" 에서 기본 저장 폴더를 바로 바꿀 수 있습니다. 선택 패널에서는 Shift+클릭으로 범위를 선택합니다. 화면은 시스템의 다크 모드를 따릅니다.
- 단축키: Alt+1 드래그/우클릭 해제, Alt+2 마우스가 올라간 이미지 저장. `chrome://extensions/shortcuts` 에서 변경.

### 저장 위치

- 폴더 고정: 등록한 폴더에 대화상자 없이 저장합니다. 폴더는 여러 개 등록할 수 있습니다.
- 매번 저장 대화상자: 마지막으로 저장한 위치에서 대화상자가 열립니다.
- 폴더 권한이 풀렸거나 폴더가 없으면 작은 창이 떠서 한 번 클릭을 요구합니다.

### 사용 책임

콘텐츠 저장, 복사 차단 해제, User-Agent 변경은 사이트 약관이나 저작권과 부딪힐 수 있습니다. 사용에 따른 책임은 사용자에게 있습니다.

변경 내역은 [CHANGELOG.md](CHANGELOG.md) 를 참고하세요.
