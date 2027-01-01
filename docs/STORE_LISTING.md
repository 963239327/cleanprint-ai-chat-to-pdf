# CleanPrint — store listings (Edge Add-ons, Chrome Web Store, Firefox AMO)

Copy re-read against the code at `v1.1.11` (2026-12-26). Package: `npm run pack` → `dist/cleanprint-studio-edge-chromium-v<version>.zip` (Chrome, Edge) and `dist/cleanprint-studio-firefox-amo-v<version>.zip` (AMO); `npm run pack` audits the manifests, the code and the release links in README and docs/ first (README's tag and download links name the packed version; nothing versioned under `releases/latest/download/`, #8). Rebuilds of the same `src/` are byte-identical from v1.1.10 on (fixed entry times and modes, #31), so a store package matches its tag by sha256; zips up to v1.1.9 differ only in entry times (compare by `unzip` + `diff -r`). `node tests/e2e-extension.mjs` loads the packed Chromium zip in muted headless Chromium and reads back the A4 PDF it prints of a numbered tutorial with nested steps and code (#33).

## Status

| Store | Id | Version | Status |
| --- | --- | --- | --- |
| Firefox AMO | `cleanprint-ai-chat-to-pdf` | 1.1.11 live on Firefox and Firefox for Android (version id 6932523, public API 2026-12-26) | Title, summary and description (en-US and zh-CN) are the copy below (description updated 2026-12-23, #24) |
| Microsoft Edge Add-ons | Product ID `a77ccfdc-bce3-4231-9a3b-09fe4b27c6ec` · Store ID `0RDCKDRKNLTC` · CRX `niahhcohdbfbndndfabaffkojngfldag` | 1.1.8 live (public product API, 2026-12-30); next: the newest tag, 1.1.12 (1.1.9 to 1.1.11 skipped) | 1.1.8 submitted 2026-12-23 by API v1.1; the Partner Center description and the seven keywords are the copy below (saved 2026-12-23, read back, #24) |
| Chrome Web Store | Item `hhddimollfaefjikonpjepfbnnoomejb` | Unpublished 2026-12-20 (was 1.1.7 live from 2026-12-18) | Taken down to free the publisher's second published-item slot for PasteShield; existing installs keep working, the 1.1.7 draft stays in the dashboard. Republishing is the owner's call (it takes PasteShield's or RedacStep's slot). Chrome users load the unpacked release zip (README, #21) |

Link a store from the README only once its listing answers HTTP 200, and drop the link when the listing goes away: `npm run pack` fails on any link to the unpublished Chrome item in README, docs/ or src/ (#21).

## Listing

- **Title (≤ 75, = `manifest.name`):** `CleanPrint: Save ChatGPT to PDF, Word & MD` (42; ≤ 45 for addons-linter). Keep "Save" in it: AMO rank for `save chatgpt pdf` was 28 with it (2026-12-25) and 110 without it (1.1.11, 2026-12-30; likely cause, not proven, #47)
- **Summary (≤ 132, = `manifest.description`):** `Print or save web articles and AI chats as clean vector PDF, Word or Markdown. Strips clutter, saves ink. 100% local, zero tracking.` (132)
- **One AI product name in the whole text, in the title** (#9): store search matches names, and on AMO every listing in the top results for "chatgpt to pdf" and "save chatgpt" names ChatGPT in its title (2026-12-09), while the old title `CleanPrint & AI-Chat to PDF Studio` ranked nowhere in the top 50. The summary and the description stay brand-free; `npm run pack` fails on a second AI product name or on a title or summary that differs from the manifests.
- **No lists of sites or brands** in the summary or the description: the Chrome Web Store rejected 1.1.2 for keyword spam (Yellow Argon) over the list of six AI chat sites. Say "AI chats" or "AI chat sites"; a single brand only inside a real sentence.
- **Category:** Productivity (Edge: Productivity; Chrome: Productivity → Tools); AMO: Download Management, Feeds, News & Blogging, Appearance with tags `chat`, `download` (#27, as PrintFriendly; set by `PATCH /api/v5/addons/addon/cleanprint-ai-chat-to-pdf/` with `categories.firefox` slugs `download-management`, `feeds-news-blogging`, `appearance`)
- **Keywords (Edge, max 7):** `print`, `pdf`, `chatgpt pdf`, `clean print`, `chatgpt to word`, `ai chat export`, `markdown export` (`chatgpt to word` replaced `reader view` with the Word export, #24)
- **Homepage / support:** `https://963239327.github.io/craftleaf-studio/extensions/cleanprint/` · `…/cleanprint/#support`
- **Privacy policy:** `https://963239327.github.io/craftleaf-studio/extensions/cleanprint/#privacy`
- **Screenshots (1280×800, AMO and Edge, in this order; real captures of the packed build, #36):**
  1. `assets/screenshot_1_chat_to_pdf.png`: "An AI chat or article becomes a clean page: print it or save it as a vector PDF." / 「AI 对话或网页文章变成干净的阅读页，可直接打印或存成矢量 PDF。」
  2. `assets/screenshot_2_word_export.png`: "Export .docx: headings, tables and code open in Word, ready to edit." / 「导出 .docx：标题、表格和代码原样在 Word 中打开，可直接编辑。」
  3. `assets/screenshot_3_low_ink_before_after.png`: "Eco Low-Ink: dark code blocks, sidebars and ads stay off the paper." / 「省墨模式：深色代码块、侧栏和广告都不会印到纸上。」
  4. `assets/screenshot_4_pro_binder.png`: "Pro: collect pages from many tabs into one binder with a table of contents." / 「Pro：把多个标签页收进一本带目录的合集，一次打印或导出。」

  Retake them when the reader, the popup or an export changes visibly: load the packed Chromium zip in muted headless Chromium as `tests/e2e-extension.mjs` does, with Pro unlocked by a test hook only (no purchase); render the `.docx` and the PDF with macOS Quick Look (`qlmanage -t`). AMO: `POST …/previews/` (`image`, `position`), then `PATCH …/previews/<id>/` with `caption` per locale. The 2026-12-07 mock-ups `assets/promo_1…3_*.png` stay for the README only.
- **AMO icon:** `src/icons/icon128.png`, uploaded separately: AMO ignores the manifest's icons and shows its default puzzle piece until the listing has its own. Send it alone as the multipart field `icon` in `PATCH /api/v5/addons/addon/cleanprint-studio@craftleaf.studio/`, then read `icon_url` back until it contains `/addon_icons/`. AMO drops the transparency (white corners). Repeat it when the icon changes (#76).
- **Other images:** `assets/store/small-promo-440x280.png` (Chrome small tile); `assets/store/edge-logo-300x300.png` (Edge logo).
- **Chrome distribution:** Non-Trader, the 30 EEA countries excluded — the same choice as RedacStep (`redacstep/docs/STORE_LISTING.md`), recorded here (#6).

### Description

```text
Print or save any web article or AI chat as a clean, selectable vector PDF, or export it as Word or Markdown, entirely inside your browser.

FREE
• Purify Article / AI Chat: removes navigation bars, sidebars, ads, cookie banners and floating widgets, and keeps headings, lists, tables, code blocks, quotes and images.
• AI chats become numbered prompt and response cards, on the common AI chat sites.
• Code blocks wrap instead of being cut off at the page edge, with a language badge; tables and short code blocks stay on one page.
• Math formulas print as real math, and the Markdown export keeps them as LaTeX.
• Eco Low-Ink mode replaces dark backgrounds and code fills with thin borders.
• Font size from 10 to 17 pt, a Hide Images switch, and Print / Save as PDF with the browser's own vector PDF engine.
• Export .md: Markdown with front matter (title, source, platform, date) for your notes app.
• Export .docx: an editable Word document with headings, lists, real tables and code blocks; no daily limit.

PRO ($5.99 one-time lifetime key from Gumroad)
• Multi-tab print queue: clip whole pages, AI chats or selections from several tabs and print them as one binder with a clickable table of contents, or export the binder as one Word (.docx) file.
• Four extra binder themes: Academic Serif, Minimalist Swiss Grid, Compact Two-Column Study Sheet, 2-Up Landscape Booklet.
• Removes the browser's URL and date header/footer from queue prints.

PRIVACY
• Pages are processed locally; nothing you clip or print leaves your device.
• No analytics, no ads, no tracking. Settings, queued clips and your licence key are kept in the browser's local extension storage.
• The only network request is the licence check you start when you enter a Pro key (Gumroad's /v2/licenses/verify), repeated when an extension page opens to confirm the key is still valid.
• Permissions: activeTab, scripting and storage only — no access to your sites until you click the extension.
```

## zh-CN (AMO)

AMO's `zh-CN` translation of the listing (#26), set by `PATCH /api/v5/addons/addon/cleanprint-ai-chat-to-pdf/` with `{name|summary|description: {"zh-CN": …}}`; the package has no `_locales`, so an upload never changes it. The same rules apply: one AI product, in the name (DeepSeek, the AI site Chinese users search for most), no site lists, and the Pro price as the US$ Gumroad price the popup shows (#13), never CNY. `npm run pack` checks the name (≤ 50, AMO), the summary (≤ 132) and the brand count.

- **Name (≤ 50):** `CleanPrint：DeepSeek 对话导出 PDF、Word 和 Markdown`
- **Summary (≤ 132):** `把 AI 对话和网页文章存成干净的矢量 PDF、Word 或 Markdown：去掉广告和侧栏，长代码自动换行，省墨打印。全部在本地处理，不追踪。`

### Description (zh-CN)

```text
在浏览器里把任意网页文章或 AI 对话打印或保存为干净、文字可选中的矢量 PDF，或导出为 Word 和 Markdown，全程在本地完成。

免费
• 一键净化网页 / AI 对话：去掉导航栏、侧栏、广告、Cookie 提示和悬浮控件，保留标题、列表、表格、代码块、引用和图片。
• 在常见的 AI 对话网站上，对话排成带编号的提问卡片和回答卡片。
• 代码块自动换行，不会在页面边缘被截断，并标出语言；表格和较短的代码块不跨页拆开。
• 数学公式按真正的数学排版打印，导出 Markdown 时保留为 LaTeX。
• Eco 省墨模式：用细边框代替深色背景和代码底色。
• 字号 10 到 17 pt 可调，可隐藏图片，用浏览器自带的矢量 PDF 引擎打印或另存为 PDF。
• 导出 .md：带 front matter（标题、来源、平台、日期）的 Markdown，直接放进你的笔记软件。
• 导出 .docx：可编辑的 Word 文档，保留标题、列表、真正的表格和代码块，不限每日次数。

PRO（US$5.99，在 Gumroad 一次性购买终身密钥）
• 多标签页打印队列：从多个标签页收集整页、AI 对话或选中内容，合并打印成一本带可点击目录的合集，或把整本合集导出为一个 Word（.docx）文件。
• 四种额外的合集主题：学术论文衬线、极简瑞士网格、紧凑双栏复习页、横向双页对折小册子。
• 打印队列时去掉浏览器自带的网址和日期页眉页脚。

隐私
• 页面在本地处理；你收集或打印的内容不会离开你的设备。
• 没有统计，没有广告，不追踪。设置、队列中的内容和你的授权密钥都保存在浏览器的本地扩展存储里。
• 唯一的网络请求是你输入 Pro 密钥时发起的授权验证（Gumroad 的 /v2/licenses/verify），之后每次打开扩展页面会再次确认密钥仍然有效。
• 权限只有 activeTab、scripting 和 storage：在你点击扩展之前，它无法访问你的任何网站。
```

### Single purpose

> CleanPrint formats the page or AI chat in the active tab, when the user clicks it, into a clean print layout for printing, saving as PDF or exporting as Markdown.

### Notes for certification / reviewers

```text
CleanPrint v1.1.11 — unminified, dependency-free JavaScript, HTML and CSS; no remote code.

Test steps
1. Open any article or a ChatGPT / Claude / Gemini chat, click the CleanPrint toolbar icon, then "Purify Article / AI Chat". The page is replaced by a clean reader with a toolbar (Low-Ink, Images, font size, Print, Export .md, Export .docx, Exit Reader).
2. "Print / Save PDF" opens the browser's print dialog.
3. On first install a local welcome tab opens (extension files only, no network); it never opens on an update or a reload.
4. Pro: open Queue Studio from the popup and click "+ Sample Pack" to see a multi-article binder with a table of contents without a licence key.

Network
- Free features make no network requests.
- The only request is POST https://api.gumroad.com/v2/licenses/verify, sent when the user enters a Pro licence key and again when an extension page opens while a key is saved, to confirm it is still valid (refunded or charged-back purchases are rejected). No analytics.

Permissions
- activeTab: access to the current tab only after the user clicks the extension, to read the page they want to print.
- scripting: injects purifier.js into that tab on the click to build the reader view.
- storage: saves print settings, queued clips and the licence key locally.
```

## Promotion

- 2026-12-09 PT: 少数派 (Sspai) Matrix article 「Cmd+P 只打出一页？把 AI 长对话存成干净的 PDF」 — https://sspai.com/post/120303 (#10). Source: `docs/promo/sspai-cleanprint.md`. Posted as iCodeWoods with the 利益相关声明 (developer) and tags 效率工具 / 浏览器 / 人工智能; store links carry `utm_source=sspai&utm_medium=article&utm_campaign=cleanprint-sspai-1`. Sspai holds a new author's first 3 posts for manual review, so the page is not public until that review passes.

## Submission log

- 2026-11-14: AMO 1.0.0 listed (public). Edge draft created; Publish was locked pending identity verification.
- 2026-12-07 PT: 1.1.2 released on GitHub (`v1.1.2`, 675d8cc). AMO: 1.1.2 uploaded by API v5 (listed, awaiting review). Edge: draft package by API v1.1, then Partner Center → Publish with the certification notes above → "In review" (#5). The Edge listing copy is the 2026-11-14 text; it says 10–16 pt (the code allows 10–17 pt) and omits Markdown export — replace it with the description above at the next update.
- 2026-12-07 PT: Chrome Web Store item `hhddimollfaefjikonpjepfbnnoomejb` created in the developer dashboard with the 1.1.2 zip (the first version cannot go through the API); the isolated browser's Google sign-in was still valid, so the owner did not have to sign in. Listing as above (category Tools, language English, 3 screenshots flattened to 24-bit PNG because the dashboard rejects alpha, the 440×280 tile, homepage and support URLs); privacy tab: single purpose and the three permission reasons above, no user data collected, the three certifications, the privacy URL; distribution: free, public, the 30 EEA countries excluded (as RedacStep); test notes: the steps above in 437 characters. Submitted with "publish automatically after review"; API v2 `:fetchStatus` → `PENDING_REVIEW` 1.1.2. Later versions go through API v2 (`cwsAccessToken()`).
- 2026-12-07 PT: Chrome rejected 1.1.2 — Yellow Argon, "excessive keywords in the description", citing "ChatGPT, Claude, Microsoft Copilot, Gemini, DeepSeek and Perplexity". The description above replaced the two brand lists in the dashboard; 1.1.3 changes only `manifest.description` (the summary listed five sites too, and Google's examples name "a long list of the different sites on which the extension works"). The resubmitted draft was cancelled through API v2, 1.1.3 uploaded and submitted with `:publish`. Edge keeps 1.1.2 in review and AMO serves 1.1.2 (approved 2026-12-07 22:06 PT; API v5 `versions/1.1.2/` → `file.status: public`); give both this copy and 1.1.3 at their next update.
- 2026-12-08 PT: AMO: 1.1.3 uploaded by API v5 (the GitHub release's `cleanprint-studio-firefox-amo-v1.1.3.zip`, identical to `npm run pack`; listed, version id 6825763, `file.status: unreviewed`; validation 0 errors, 1 warning `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION`). The AMO summary and description were replaced by `PATCH /addons/addon/cleanprint-ai-chat-to-pdf/` with the copy above (no site or brand lists); categories unchanged. Edge keeps 1.1.2 in review with the 2026-11-14 copy until it ends (#7).
- 2026-12-09 PT: 1.1.4 (#9): the title becomes `CleanPrint: Save ChatGPT to PDF & Markdown`; nothing else changes. GitHub release `v1.1.4` (ebc488e). AMO: uploaded by API v5 (version id 6833317, validation 0 errors, the same 1 warning) and the listing name PATCHed; the public API served 1.1.4 and the new name within minutes. Chrome: API v2 `:upload` + `:publish` → `PENDING_REVIEW` 1.1.4 while 1.1.3 stays published; if Google rejects the title, put the old title back and record the reason in Studio HQ's `playbooks/channels/chrome-web-store.md`. Edge: API v1.1 draft package + submission with the notes above (this also ships 1.1.3's brand-free summary, #7). Baseline for the experiment (review 2026-12-23): AMO 0 daily users, Edge 0 active installs, Chrome about 1 user (the public page shows no count); first posts: Bluesky and Threads, campaign `cleanprint-aso-1`.
- 2026-12-10 PT: 1.1.5 (fixes #11–#15). GitHub release `v1.1.5` (9735827), zips identical to `npm run pack`. AMO: uploaded by API v5 (version id 6835800, 0 errors, the same 1 warning, `unreviewed`), and the description PATCHed to the copy above (read back equal). Edge: the public product API served 1.1.4 and the new title (the 1.1.4 review took under a day); 1.1.5 went up by API v1.1 (draft package, then submission 1152921505702664363). Chrome: 1.1.4 still `PENDING_REVIEW`, so 1.1.5 waits.
- 2026-12-23 PT: 1.1.8 (#24, Word export). GitHub release `v1.1.8` (f07484d), zips identical to `npm run pack` (Chromium sha256 `7937758…2681`, AMO `c3937e1…e60d`). AMO: uploaded by API v5 (version id 6917119, 0 errors, the same 1 warning), public within minutes; en-US and zh-CN descriptions PATCHed and read back equal. Edge: the Partner Center listing had no search terms, so all seven above were added with the new description (Save draft, read back in a fresh session); then API v1.1 draft package + submission, overview shows `In review`.
- 2026-12-24 PT: 1.1.9 (#28 Pro theme kept, #29 Chinese UI everywhere, #30 named controls). GitHub release `v1.1.9` (cb96433), zips identical to `npm run pack` (Chromium sha256 `5dd7608…be76`, AMO `74a7ca4…a121`). AMO: uploaded by API v5 (version id 6920984, 0 errors, the same 1 warning), public within minutes. Edge: not sent; 1.1.8 still in review (public 1.1.7), so 1.1.9 follows once 1.1.8 is public.
- 2026-12-25 PT: 1.1.10 (#32 nested steps and code stay inside chat lists). GitHub release `v1.1.10` (e827c61), zips identical to `npm run pack` (Chromium sha256 `cc9b28c…ec5b`, AMO `96addc3…d75b`). AMO: uploaded by API v5 (version id 6926709, 0 errors, the same 1 warning), public within 10 minutes. Edge: not sent; 1.1.8 still in review (public 1.1.7), so 1.1.10 follows once 1.1.8 is public.
- 2026-12-26 PT: 1.1.11 (#34 Word in the store name, #35 one-time rating ask, #36 new screenshots, #37 Firefox for Android, #38 reader toolbar, #40 .md keeps images). GitHub release `v1.1.11` (78bcf96), zips from the gated build (Chromium sha256 `2561255…caae`, AMO `fdb2fe9…9c37`). AMO: uploaded by API v5 with `compatibility: ['firefox', 'android']` (version id 6932523, 0 errors, 0 warnings; Android min 142.0), public within 15 minutes with `compatibility.android`; the signed-out Android page answers 200. Edge: not sent; 1.1.8 still in review (public 1.1.7), so 1.1.11 follows once 1.1.8 is public.
- 2026-12-30 PT: name `CleanPrint: Save ChatGPT to PDF, Word & MD` (#47): both manifests here; the AMO en-US name is PATCHed by API as soon as this is on main; the package name reaches AMO and Edge with the next release (1.1.12). Edge serves 1.1.8 now, and 1.1.11 is skipped so its review does not hold up 1.1.12.
- 2026-12-31 PT: AMO listing icon uploaded by API (#76); the public API's `icon_url` now contains `/addon_icons/`, nothing else in the listing changed. No new version.
