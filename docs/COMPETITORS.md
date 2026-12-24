# Competitors

Last checked: 2026-12-23

Refresh this page at least every 30 days from the stores' own pages (AMO public API `https://addons.mozilla.org/api/v5/addons/addon/<slug>/` for users and ratings, each competitor's own pricing page). Change a number only after reading it there.

| Competitor | Users / rating (AMO) | Price | Formats and sites |
|---|---|---|---|
| [AI Exporter](https://addons.mozilla.org/en-US/firefox/addon/ai-exporter-chatgpt-to-pdf/) ([saveai.net](https://saveai.net/pricing)) | 5,671 / 4.18★ (65) | Free plan capped (PDF 3/day, Word 8/day, Notion 8/day); Pro $5.88/month or $46.56/year | PDF, Word, Markdown, TXT, JSON, Notion sync; 18+ AI sites incl. Google Search AI Mode |
| [AI Chat Exporter](https://addons.mozilla.org/en-US/firefox/addon/ai-chat-export/) ([ace.covai.org](https://ace.covai.org/)) | 2,547 / 4.76★ (17) | Free, open source, GitHub Sponsors | Markdown, JSON, HTML, PDF, Word (.doc), PNG; 15+ models; Obsidian/Logseq/Bear deep links |
| [ChatGPT Export](https://addons.mozilla.org/en-US/firefox/addon/chatgpt-export-pdf-word-html/) | 1,709 / 4.59★ (17) | Free | PDF (print dialog), Word (.docx), Markdown, HTML, TXT, CSV, JSON; ChatGPT + Gemini; whole-history ZIP |
| [PrintFriendly](https://addons.mozilla.org/en-US/firefox/addon/print-friendly-pdf/) | 50,587 / 4.27★ (699) | Free (paid Pro on its site) | General web pages to clean print/PDF, removes ads; not AI-chat aware |

CleanPrint for comparison (2026-12-23): AMO 1 daily user, 0 ratings; Edge 0 active installs; Chrome Web Store unpublished since 2026-12-20; Pro $5.99 one-time on Gumroad, 0 sales.

## What they do better

- Word export: all three AI-chat rivals offer it; AI Exporter charges for unlimited Word.
- Site coverage: 15–18 AI sites against our 6 (ChatGPT, Claude, Copilot, Gemini, DeepSeek, Perplexity).
- One-click export from the chat page (an Export button, and `Alt+Shift+E` in ChatGPT Export); we need a toolbar click (pinning) first.
- AI Exporter: cover page, clickable table of contents, selective export of chosen turns, model and timestamp metadata.
- ChatGPT Export: images kept in exports, alternative answers, a warning when an export contains secrets.
- Ratings and reach: 17–699 ratings each; we have none, and we are not on the Chrome Web Store.

## What we do better

- Selectable vector PDF with code blocks and tables wrapped and kept on one page (no cut-off lines), plus the Low-Ink mode for dark chats.
- Least privilege: `activeTab`, `scripting` and `storage` only, no host permissions; nothing leaves the device.
- Works on any article (GitHub READMEs, MDN, blogs), not only AI chats; Pro Queue Studio binds many pages into one PDF with a table of contents.
- One-time $5.99 instead of a subscription; no daily export caps.

## Gaps that cost us users or sales

1. No Word export ([#24](https://github.com/963239327/cleanprint-ai-chat-to-pdf/issues/24); built 2026-12-23, free and uncapped, ships in the next store update).
2. Not on the Chrome Web Store (owner choice on 2026-12-20, publisher slot limit; [#21](https://github.com/963239327/cleanprint-ai-chat-to-pdf/issues/21)).
3. Fewer sites (Grok, Google AI Mode: [#19](https://github.com/963239327/cleanprint-ai-chat-to-pdf/issues/19), closed as later).
4. No ratings, so we rank low in store search.
