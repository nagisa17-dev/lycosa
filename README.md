<p align="center"><img src="icons/icon128.png" width="96" alt="Lycosa"></p>

# Lycosa

A Chrome extension (Manifest V3) for collecting things from web pages into your own folders: images in the format you want, page captures, and Markdown. It also removes the usual obstacles on the way: AVIF/WebP-only downloads, blocked right-click and text selection, and User-Agent based page switching.

No build step, no dependencies, no network calls of its own. The UI is in English and Korean, chosen by the browser language.

[한국어 설명](#한국어)

![Options page](docs/options.png)

## Features

- **Save images in a chosen format.** Detects the real format from the file bytes and converts per a source-format table (default: AVIF and WebP become PNG). Right-click menu: auto, PNG, JPG, WebP, original.
- **Save location that sticks.** Writes straight into folders you register (File System Access API), with no dialog. Several folders can be registered and picked from the right-click menu. A classic save dialog mode is also available.
- **Bulk save and URL copy.** Save or copy the URLs of every image under the element you right-clicked, or open the image picker panel to filter by size and choose.
- **Original-resolution fetch.** Rewrites thumbnail URLs with editable regex rules and falls back to the original URL when that fails.
- **File name rules and subfolders.** `{name}`, `{n}`, `{date}`, `{host}`; optional subfolder per page title or domain.
- **Page capture.** Full page, visible area, or a dragged region, saved as PNG, JPG or PDF.
- **Markdown export.** Saves or copies the page (or the current selection) as Markdown.
- **Re-enable right-click, selection and copy.** Per site, toggled with `Alt+1`.
- **User-Agent switcher.** Pick from editable templates, per site or for all sites.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on Developer mode.
3. Click "Load unpacked" and select the repository folder.
4. Reload tabs that were already open.

Shortcuts (`Alt+1` toggle right-click/selection unblock, `Alt+2` save the image under the cursor) can be changed at `chrome://extensions/shortcuts`.

## Permissions and privacy

Lycosa sends nothing anywhere. It has no server, no analytics and no remote code. Settings stay in the browser's local extension storage.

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

## Responsible use

Saving content, re-enabling copy and changing the User-Agent can conflict with a site's terms of use or with copyright. You are responsible for how you use this tool and for the content you save.

## Development

Plain JavaScript modules; edit and reload the extension. Smoke scripts in `tests/` load the extension into Playwright's bundled Chromium and print what each feature produced (they print results, they are not assertions).

```
pip install playwright pillow
playwright install chromium
python tests/test_basic.py
python tests/test_batch.py
python tests/test_features.py
```

Native folder and save dialogs cannot be automated, so the scripts use the origin private file system as the target folder.

## License

MIT. See [LICENSE](LICENSE).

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
- 단축키: Alt+1 드래그/우클릭 해제, Alt+2 마우스가 올라간 이미지 저장. `chrome://extensions/shortcuts` 에서 변경.

### 저장 위치

- 폴더 고정: 등록한 폴더에 대화상자 없이 저장합니다. 폴더는 여러 개 등록할 수 있습니다.
- 매번 저장 대화상자: 마지막으로 저장한 위치에서 대화상자가 열립니다.
- 폴더 권한이 풀렸거나 폴더가 없으면 작은 창이 떠서 한 번 클릭을 요구합니다.

### 사용 책임

콘텐츠 저장, 복사 차단 해제, User-Agent 변경은 사이트 약관이나 저작권과 부딪힐 수 있습니다. 사용에 따른 책임은 사용자에게 있습니다.

변경 내역은 [CHANGELOG.md](CHANGELOG.md) 를 참고하세요.
