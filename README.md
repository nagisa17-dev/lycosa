<p align="center"><img src="icons/icon128.png" width="96" alt="Lycosa"></p>

# Lycosa

One Chrome extension instead of six. Lycosa (Manifest V3) puts the page tools that usually need separate extensions behind one icon: saving images in the format you want, bulk image download, page capture, Markdown export, right-click unblocking, a User-Agent switcher, and media saving on X.

No build step, no dependencies, no server, no analytics. The UI is in English and Korean, chosen by the browser language, and follows the system light or dark theme.

[한국어 설명](#한국어)

| Popup | Image picker panel |
| --- | --- |
| <img src="docs/popup.png" width="260" alt="Popup"> | <img src="docs/panel.png" width="560" alt="Image picker panel"> |

| Options | Dark theme |
| --- | --- |
| <img src="docs/options.png" width="410" alt="Options page"> | <img src="docs/options_dark.png" width="410" alt="Options page in the dark theme"> |

## What it replaces

| Usually a separate extension | In Lycosa |
| --- | --- |
| "Save image as PNG/JPG" | Right-click an image and save it in the format you choose; AVIF and WebP become PNG by default |
| Bulk image downloader | Save every image under an element, or pick from a panel filtered by size |
| Full-page screenshot | Full page, visible area or a dragged region, as PNG, JPG or PDF |
| Page to Markdown | Save or copy the page or the selection as Markdown |
| "Enable right-click / copy" | Per site, toggled with `Alt+1` |
| User-Agent switcher | Per site or for all sites, from editable templates |
| X / Twitter media downloader | Original-size images, MP4 videos, bulk save of a profile's Media tab |

## Features

### Images

- **Save in a chosen format.** Detects the real format from the file bytes and converts per a source-format table (default: AVIF and WebP become PNG). Right-click menu: auto, PNG, JPG, WebP, original.
- **Save location that sticks.** Writes straight into folders you register (File System Access API), with no dialog. Register several folders, switch the default one from the popup, or send a single image to another folder from the right-click menu. A classic save dialog mode is also available.
- **Bulk save and URL copy.** Save or copy the URLs of every image under the element you right-clicked.
- **Image picker panel.** Shows every image on the page, including those inside frames (such as Naver Blog posts) and lazy-loaded ones that have not been scrolled into view yet. Filter by minimum size, select a range with Shift+click, choose which registered folder to save into, and watch the progress while it saves.
- **Original-resolution fetch.** Rewrites thumbnail URLs with editable regex rules and falls back to the original URL when that fails. X and Naver Blog images have built-in handling.
- **File name rules and subfolders.** `{name}`, `{n}`, `{date}`, `{host}`; optional subfolder per page title or domain.
- **Save the image under the cursor** with `Alt+2`.

### Pages

- **Page capture.** Full page, visible area, or a dragged region, saved as PNG, JPG or PDF.
- **Markdown export.** Saves or copies the page (or the current selection) as Markdown.
- **Re-enable right-click, selection and copy.** Per site, toggled with `Alt+1`.
- **User-Agent switcher.** Pick from editable templates, per site or for all sites.

### X (Twitter)

- **Original-size images.** Any X image is saved at `name=orig`.
- **Video save.** Right-click a video and save the highest-quality MP4.
- **Media tab bulk save.** Scrolls a profile's Media tab for you and opens the picker panel with what it collected: photos on the Photos filter, videos (and GIFs, as MP4) on the Videos filter.
- **Tab defaults.** Opens profiles on All posts instead of Posts, and the Media tab on Photos. A choice you make in X's own dropdown is left alone.
- Each part can be turned off in the options.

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
- The image picker panel collects from every frame, so images from ad or widget frames can appear too; the size filter removes most of them.
- Naver Blog originals are fetched for `postfiles.pstatic.net` only; images on Naver's older image hosts are saved at the size the page shows.
- Full-page capture stops at 50 screens, only follows the main document scroll, and may miss images that load lazily.
- Unblocking does not remove transparent overlays placed over images. Sites where it should never run can be listed in Settings.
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
python tests/test_exclude.py
```

Native folder and save dialogs cannot be automated, so the scripts use the origin private file system as the target folder.

## License

MIT. See [LICENSE](LICENSE).

`x-tabs.js` is adapted from [Photos First for X](https://github.com/stland6338/x-profile-tab-defaults) by tland, MIT License.

---

## 한국어

확장 프로그램 여러 개를 하나로 합친 Chrome 확장입니다. 원하는 형식으로 이미지 저장, 이미지 일괄 저장, 페이지 캡처, Markdown 저장, 드래그/우클릭 해제, User-Agent 변경, X 미디어 저장을 아이콘 하나에 담았습니다. 자체 서버나 통계 수집이 없고 데이터를 외부로 보내지 않습니다.

### 설치

1. 이 저장소를 내려받습니다.
2. `chrome://extensions` 에서 개발자 모드를 켭니다.
3. "압축해제된 확장 프로그램을 로드합니다" 로 저장소 폴더를 선택합니다.
4. 이미 열려 있던 탭은 새로고침합니다.

### 사용

- **이미지 우클릭:** 자동 형식/PNG/JPG/WebP/원본 저장, 등록한 다른 폴더에 저장, 폴더를 골라 저장.
- **페이지 우클릭:** 하위 이미지 일괄 저장, 하위 이미지 주소 복사, 이미지 선택 패널, 전체 페이지 캡처, 선택 영역 캡처, Markdown 저장.
- **툴바 아이콘(팝업):** 저장 폴더 전환, 캡처(형식 선택), 이미지 선택 패널, Markdown 저장/복사, 드래그/우클릭 해제. 단축키 변경과 User-Agent 는 "더 보기" 안에 있습니다.
- **이미지 선택 패널:** 페이지의 이미지를 모두 보여 줍니다. 네이버 블로그처럼 본문이 프레임 안에 있는 페이지와 스크롤 전의 지연 로딩 이미지도 모읍니다. 최소 크기로 거르고, Shift+클릭으로 범위를 선택하고, "저장 위치" 에서 등록한 폴더를 골라 저장합니다(등록한 폴더를 고르면 기본 폴더는 바뀌지 않습니다).
- **원본 해상도:** 썸네일 주소를 규칙으로 원본 주소로 바꿔 받습니다. X 와 네이버 블로그 이미지는 따로 처리합니다.
- **X(x.com):** 이미지는 원본 크기로 저장됩니다. 동영상 위에서 우클릭하면 "X 동영상 저장"(가장 높은 화질의 mp4). 프로필 미디어탭에서 우클릭 또는 툴바 아이콘으로 "X 미디어탭 일괄 저장": 자동으로 스크롤하며 [사진]에서는 사진을, [동영상]에서는 동영상을 모아 선택 패널에 보여 줍니다(최대 2000개). 프로필의 게시물 탭은 [전체], 미디어 탭은 [사진]으로 열리며 드롭다운에서 직접 고른 것은 그대로 둡니다. X 가 받아온 응답을 페이지 안에서 읽기만 하고 X 로 따로 요청을 보내지 않습니다. 옵션에서 각각 끌 수 있고, 켜기 전에 열려 있던 X 탭은 새로고침해야 합니다. X 가 바뀌면 동작하지 않을 수 있습니다.
- **해제 미적용 사이트:** 설정의 기타 묶음에 도메인을 적으면 그 사이트에서는 드래그/우클릭 해제가 켜지지 않습니다.
- **단축키:** Alt+1 드래그/우클릭 해제, Alt+2 마우스가 올라간 이미지 저장. `chrome://extensions/shortcuts` 에서 변경.
- 화면은 시스템의 밝은/어두운 설정을 따릅니다.

| 팝업 | 이미지 선택 패널 |
| --- | --- |
| <img src="docs/popup_ko.png" width="260" alt="팝업"> | <img src="docs/panel_ko.png" width="560" alt="이미지 선택 패널"> |

### 저장 위치

- 폴더 고정: 등록한 폴더에 대화상자 없이 저장합니다. 폴더는 여러 개 등록할 수 있습니다.
- 매번 저장 대화상자: 마지막으로 저장한 위치에서 대화상자가 열립니다.
- 폴더 권한이 풀렸거나 폴더가 없으면 작은 창이 떠서 한 번 클릭을 요구합니다.

### 사용 책임

콘텐츠 저장, 복사 차단 해제, User-Agent 변경은 사이트 약관이나 저작권과 부딪힐 수 있습니다. 사용에 따른 책임은 사용자에게 있습니다.

변경 내역은 [CHANGELOG.md](CHANGELOG.md) 를 참고하세요.
