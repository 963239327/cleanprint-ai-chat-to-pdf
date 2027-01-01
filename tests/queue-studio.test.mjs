import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPage, pageBody, createRealm, runScript, flush, closePages } from './helpers/dom.mjs';
import { createExtensionApi, callsTo, plain } from './helpers/extension-api.mjs';
import { createSdk, VALID, OFFLINE, REFUNDED, loadRealSdk, resetInOptions, storedText } from './helpers/sdk.mjs';
import { readDocx } from './helpers/docx.mjs';
import { accessibleName, unnamedControls } from './helpers/a11y.mjs';
import { englishWords } from './helpers/i18n.mjs';

const QUEUE = 'cleanprint_queue_v1';
const LICENSE = 'cleanprint_license_v1';
const KEY = 'ABCDEF12-3456-7890-ABCD-EF1234567890';
const LANG = 'cleanprint_lang_v1';

const pages = [];
afterEach(() => closePages(pages));

const clip = (n, extra = {}) => ({
  id: `clip_${n}`,
  title: `Clip ${n}`,
  domain: `site${n}.example`,
  platform: `Platform ${n}`,
  url: `https://site${n}.example/post`,
  wordCount: 100 * n,
  estPages: n,
  blocks: [{ type: 'paragraph', text: `Body of clip ${n}.` }],
  ...extra,
});

/** Opens queue-studio.html with queue-studio.js, a fake extension API and a fake licence SDK. */
async function openStudio({ storage = {}, sdk = createSdk(), apiName = 'chrome', style = 'callback', language, now, beforeLoad, confirmAnswer = true } = {}) {
  const page = createPage({ url: 'chrome-extension://cleanprint-test/queue-studio.html', body: pageBody('queue-studio.html'), now });
  pages.push(page);
  const confirms = [];
  page.window.confirm = (message) => { confirms.push(message); return confirmAnswer; };
  const api = createExtensionApi({ storage, style });
  if (apiName) page.window[apiName] = api;
  if (sdk) page.window.CraftLeafSDK = sdk;
  if (language !== undefined) Object.defineProperty(page.window, 'navigator', { value: { language }, configurable: true });
  beforeLoad?.(page);
  page.load('pages.js');
  page.load('docx.js');
  page.load('queue-studio.js');
  await flush();
  const { document, window } = page;
  const $ = (id) => document.getElementById(id);
  const sheet = () => $('binderSheet');
  const texts = (selector, root = sheet()) => [...root.querySelectorAll(selector)].map((n) => n.textContent);
  const change = async (id, prop, value, type = 'change') => {
    $(id)[prop] = value;
    $(id).dispatchEvent(new window.Event(type));
    await flush();
  };
  const click = async (target) => {
    (typeof target === 'string' ? $(target) : target).click();
    await flush();
  };
  const gateShown = () => !$('proGateBox').classList.contains('hidden');
  const pageRule = () => document.getElementById('cleanprint-binder-page-rule').textContent;
  return { page, api, sdk, $, sheet, texts, change, click, gateShown, pageRule, confirms };
}

test('an empty queue shows the empty binder and the Pro gate', async () => {
  const { $, texts, gateShown, sheet } = await openStudio();

  assert.equal($('lblClipCount').textContent, '0');
  assert.match($('clipItemsList').textContent, /^Queue is empty/);
  assert.equal(gateShown(), true);
  assert.deepEqual(texts('.binder-title'), ['CleanPrint Research & AI-Chat Compendium']);
  assert.deepEqual(texts('.binder-sub'), ['Compiled Locally with CleanPrint Studio · Vector Print Edition']);
  assert.deepEqual(texts('.binder-stats span'), ['0 Clipped Sources', '0 Total Words', 'Compiled: 2026-12-06']);
  assert.deepEqual(texts('.empty-state h2'), ['Your Multi-Article Print Queue is Ready']);
  assert.equal(sheet().querySelector('.binder-toc'), null);
});

test('the binder cover, Word file and its name carry the date on the user\'s clock (#58)', async (t) => {
  const { TZ } = process.env;
  t.after(() => { if (TZ === undefined) delete process.env.TZ; else process.env.TZ = TZ; });
  process.env.TZ = 'America/Los_Angeles';
  const studio = await openStudio({ now: Date.parse('2026-12-31T07:11:00Z'), sdk: createSdk({ unlocked: true }) });
  await studio.click('btnLoadSample');
  assert.equal(studio.texts('.binder-stats span')[2], 'Compiled: 2026-12-30');
  await studio.click('btnDocxCombined');
  const [download] = studio.page.downloads;
  assert.equal(download.download, 'cleanprint-binder-2026-12-30.docx');
  const docx = readDocx(new Uint8Array(await studio.page.blobs.get(download.href).blob.arrayBuffer()));
  assert.match(docx.text('Subtitle')[1], /2026-12-30$/);
});

test('the studio follows the popup language: the saved choice, else the browser language (#29)', async () => {
  const zh = await openStudio({ storage: { [LANG]: 'zh' } });
  const doc = zh.page.document;
  assert.equal(doc.documentElement.lang, 'zh-CN');
  assert.equal(doc.title, 'CleanPrint Pro — 多文章打印队列与小册子工作室');
  assert.deepEqual(englishWords(doc), []);
  assert.deepEqual(zh.texts('.binder-stats span'), ['0 个剪藏来源', '0 字', '编译日期：2026-12-06']);
  assert.equal(accessibleName(zh.$('inpDocTitle')), '合集标题');
  assert.equal(zh.$('inpDocSubtitle').placeholder, '副标题 / 项目名（可选）');

  await zh.click('btnStudioUnlock');
  assert.equal(zh.$('studioGateMsg').textContent, '请粘贴 CleanPrint Pro 或 All-Access 收据里的 Gumroad 激活密钥。');
  zh.$('inpStudioKey').value = KEY;
  await zh.click('btnStudioUnlock');
  assert.match(zh.$('studioGateMsg').textContent, /^Gumroad 激活密钥无效或已退款/);
  await zh.click('btnPrintCombined');
  assert.equal(zh.$('studioGateMsg').textContent, '请先在上方解锁 CleanPrint Pro（$5.99 终身），再导出多标签合并 PDF。');
  await zh.click('btnDocxCombined');
  assert.equal(zh.$('studioGateMsg').textContent, '请先在上方解锁 CleanPrint Pro（$5.99 终身），再导出合并的 Word 文件。');

  const pro = await openStudio({ language: 'zh-CN', sdk: createSdk({ unlocked: true }) });
  await pro.click('btnPrintCombined');
  assert.equal(pro.$('printStatusHint').textContent, '打印前请至少添加 1 条剪藏（或点“+ 示例合集”）。');
  await pro.click('btnDocxCombined');
  assert.equal(pro.$('printStatusHint').textContent, '导出前请至少添加 1 条剪藏（或点“+ 示例合集”）。');
  await pro.click('btnLoadSample');
  assert.deepEqual(pro.texts('.chapter-badge'), ['第 1 节 · ChatGPT', '第 2 节 · MDN Docs']);
  assert.equal(pro.texts('.toc-heading')[0], '目录');
  assert.deepEqual(pro.texts('.b-qa-role'), ['提问 #1 · You', '回答 #2 · ChatGPT']);
  assert.equal(pro.$('clipItemsList').querySelector('button').getAttribute('aria-label').startsWith('上移：1. '), true);
  await pro.click('btnDocxCombined');
  assert.equal(pro.$('printStatusHint').textContent, '已把 2 条剪藏保存为一个 .docx 文件。');
  const docx = readDocx(new Uint8Array(await pro.page.blobs.get(pro.page.downloads[0].href).blob.arrayBuffer()));
  assert.deepEqual(docx.text('Title'), ['CleanPrint 研究与 AI 对话合集']);
  assert.equal(docx.text('Subtitle')[1], '2 个剪藏来源 · 编译于 2026-12-06');
  await pro.click('btnClearQueue');
  assert.match(pro.$('clipItemsList').textContent, /^队列为空/);

  const untitled = await openStudio({ storage: { [LANG]: 'zh', [QUEUE]: [clip(1, { title: '', platform: '' })] }, sdk: createSdk({ unlocked: true }) });
  untitled.$('inpDocTitle').value = '';
  await untitled.change('inpDocTitle', 'value', '', 'input');
  assert.deepEqual(untitled.texts('.binder-title'), ['CleanPrint 研究合集']);
  assert.equal(untitled.texts('.chapter-badge')[0], '第 1 节 · 网页文章');
  await untitled.click('btnDocxCombined');
  const d2 = readDocx(new Uint8Array(await untitled.page.blobs.get(untitled.page.downloads[0].href).blob.arrayBuffer()));
  assert.deepEqual(d2.text('Heading1'), ['未命名剪藏']);

  assert.match((await openStudio({ language: 'zh-CN', storage: { [LANG]: 'en' } })).$('clipItemsList').textContent, /^Queue is empty/);
  assert.equal((await openStudio({ language: '' })).page.document.documentElement.lang, 'en');
});

test('every control has a name, and each clip button names its clip (#30)', async () => {
  const { page, $ } = await openStudio({ storage: { [QUEUE]: [clip(1), clip(2)] } });
  assert.deepEqual(unnamedControls(page.document), []);
  assert.equal(accessibleName($('inpStudioKey')), 'Gumroad License Key');
  assert.equal(accessibleName($('selStudioTheme')), 'LAYOUT & TYPOGRAPHY THEME');
  assert.equal(accessibleName($('rngStudioFont')), 'Body Font Size');
  assert.deepEqual([...$('clipItemsList').querySelectorAll('button')].map(accessibleName), [
    'Move up: 1. Clip 1', 'Move down: 1. Clip 1', 'Remove: 1. Clip 1',
    'Move up: 2. Clip 2', 'Move down: 2. Clip 2', 'Remove: 2. Clip 2',
  ]);
});

test('Pro users do not see the gate', async () => {
  const { gateShown } = await openStudio({ sdk: createSdk({ unlocked: true }) });
  assert.equal(gateShown(), false);
});

test('queued clips are compiled into chapters with a table of contents', async () => {
  const third = clip(3, { platform: '', estPages: 0, url: '', wordCount: 0 });
  const fourth = clip(4, { domain: undefined, url: undefined });
  const { $, sheet, texts } = await openStudio({ storage: { [QUEUE]: [clip(1), clip(2), third, fourth] } });

  assert.equal($('lblClipCount').textContent, '4');
  assert.deepEqual(texts('.clip-name', $('clipItemsList')), ['1. Clip 1', '2. Clip 2', '3. Clip 3', '4. Clip 4']);
  assert.deepEqual(texts('.clip-sub', $('clipItemsList')), ['Platform 1 · 100 words', 'Platform 2 · 200 words', 'site3.example · 0 words', 'Platform 4 · 400 words']);

  assert.deepEqual(texts('.binder-stats span').slice(0, 2), ['4 Clipped Sources', '700 Total Words']);
  assert.deepEqual(texts('.toc-link'), ['1. Clip 1', '2. Clip 2', '3. Clip 3', '4. Clip 4']);
  assert.deepEqual([...sheet().querySelectorAll('.toc-link')].map((a) => a.getAttribute('href')), ['#chapter-1', '#chapter-2', '#chapter-3', '#chapter-4']);
  assert.deepEqual(texts('.toc-meta'), ['Platform 1 · 100w', 'Platform 2 · 200w', 'site3.example · 0w', 'Platform 4 · 400w']);

  assert.deepEqual([...sheet().querySelectorAll('.binder-chapter')].map((s) => s.id), ['chapter-1', 'chapter-2', 'chapter-3', 'chapter-4']);
  assert.deepEqual(texts('.chapter-badge'), ['SECTION 1 · Platform 1', 'SECTION 2 · Platform 2', 'SECTION 3 · WEB ARTICLE', 'SECTION 4 · Platform 4']);
  assert.deepEqual(texts('.chapter-source'), ['site1.example — https://site1.example/post', 'site2.example — https://site2.example/post', 'site3.example', '']);
  assert.deepEqual(texts('.chapter-flow .b-para'), ['Body of clip 1.', 'Body of clip 2.', 'Body of clip 3.', 'Body of clip 4.']);
});

test('a long code block may continue on the next page; a short one stays whole (#15)', async () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');
  const blocks = [{ type: 'code', lang: 'py', text: lines(20) }, { type: 'code', lang: 'py', text: lines(21) }];
  const { sheet } = await openStudio({ storage: { [QUEUE]: [clip(1, { blocks })] } });
  assert.deepEqual([...sheet().querySelectorAll('.b-code')].map((n) => n.className), ['b-code b-keep', 'b-code']);
});

test('every block type a clip can hold is laid out', async () => {
  const blocks = [
    {
      type: 'qa-turn', turnIndex: 1, role: 'user', speaker: 'You',
      blocks: [{ type: 'paragraph', text: 'Question?' }],
    },
    { type: 'qa-turn', turnIndex: 2, role: 'assistant', blocks: [{ type: 'paragraph', text: 'Answer.' }] },
    { type: 'heading', level: 1, text: 'Top' },
    { type: 'heading', level: 3, text: 'Middle' },
    { type: 'heading', level: 6, text: 'Deep' },
    { type: 'heading', text: 'No level' },
    { type: 'paragraph' },
    { type: 'code', lang: 'sql', text: 'SELECT 1;' },
    { type: 'code', text: 'plain' },
    { type: 'math', text: '$$E = mc^2$$', tex: 'E = mc^2' },
    { type: 'table', rows: [{ header: false, cells: ['A', 'B'] }, { header: true, cells: ['C'] }, { cells: ['d'] }, {}] },
    { type: 'table' },
    { type: 'quote', text: 'Quoted' },
    { type: 'list', ordered: true, items: [{ text: 'one' }, {}] },
    { type: 'list', ordered: true, start: 4, items: [{ text: 'Run', blocks: [{ type: 'code', text: 'a\n  b' }, { type: 'list', items: [{ text: 'sub' }] }] }] },
    { type: 'list', items: [{ text: 'bullet' }] },
    { type: 'list' },
    { type: 'image', src: 'https://img.example/a.png', alt: 'Diagram' },
    { type: 'image', src: 'https://img.example/b.png' },
    { type: 'image', alt: 'no source' },
    { type: 'hr' },
  ];
  const { sheet, texts } = await openStudio({ storage: { [QUEUE]: [clip(1, { blocks }), clip(2, { blocks: undefined })] } });
  const flow = sheet().querySelectorAll('.chapter-flow')[0];

  assert.deepEqual([...flow.querySelectorAll('.b-qa')].map((n) => n.className), ['b-qa b-qa-user', 'b-qa b-qa-assistant']);
  assert.deepEqual(texts('.b-qa-role', flow), ['PROMPT #1 · You', 'RESPONSE #2 · ']);
  assert.deepEqual(texts('.b-qa .b-para', flow), ['Question?', 'Answer.']);
  assert.deepEqual([...flow.querySelectorAll('.b-heading')].map((h) => `${h.tagName}:${h.textContent}`), ['H2:Top', 'H3:Middle', 'H4:Deep', 'H2:No level']);
  assert.equal(flow.querySelectorAll('.b-para')[2].textContent, '', 'a paragraph without text stays empty');
  assert.deepEqual(texts('.b-code-head', flow), ['sql', 'code', 'code']);
  assert.deepEqual(texts('.b-code code', flow), ['SELECT 1;', 'plain', 'a\n  b']);
  assert.deepEqual(texts('.b-math', flow), ['$$E = mc^2$$'], 'a formula shows its TeX source (#17)');
  assert.deepEqual([...flow.querySelectorAll('.b-code')].map((n) => n.className), ['b-code b-keep', 'b-code b-keep', 'b-code b-keep']);
  const [table, emptyTable] = flow.querySelectorAll('.b-table');
  assert.deepEqual([...table.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => `${c.tagName}:${c.textContent}`)), [
    ['TH:A', 'TH:B'], ['TH:C'], ['TD:d'], [],
  ]);
  assert.equal(emptyTable.children.length, 0);
  assert.deepEqual(texts('.b-quote', flow), ['Quoted']);
  assert.deepEqual([...flow.querySelectorAll('.b-list')].map((l) => `${l.tagName}:${[...l.children].map((li) => li.textContent).join('|')}`), ['OL:one|', 'OL:Runcodea\n  bsub', 'UL:sub', 'UL:bullet', 'UL:']);
  const steps = flow.querySelectorAll('.b-list')[1];
  assert.equal(steps.getAttribute('start'), '4', 'an ordered list keeps its first number (#32)');
  assert.deepEqual([...steps.children[0].children].map((n) => n.className), ['b-code b-keep', 'b-list']);
  assert.equal(flow.querySelectorAll('.b-list')[0].getAttribute('start'), null);
  assert.deepEqual([...flow.querySelectorAll('.b-figure img')].map((i) => [i.getAttribute('src'), i.getAttribute('alt')]), [
    ['https://img.example/a.png', 'Diagram'], ['https://img.example/b.png', ''],
  ]);
  assert.equal(flow.querySelector('hr'), null, 'unknown block types are skipped');
  assert.equal(sheet().querySelectorAll('.chapter-flow')[1].children.length, 0, 'a clip without blocks has an empty chapter');
});

test('clips can be reordered and removed from the sidebar, and the change is saved', async () => {
  const { $, api, click, texts } = await openStudio({ storage: { [QUEUE]: [clip(1), clip(2), clip(3)] } });
  const order = () => api.data[QUEUE].map((c) => c.id);
  const buttons = (title) => [...$('clipItemsList').querySelectorAll(`button[title="${title}"]`)];

  await click(buttons('Move Up')[0]);
  await click(buttons('Move Down')[2]);
  assert.deepEqual(callsTo(api, 'storage.set'), [], 'moving past either end changes nothing');

  await click(buttons('Move Down')[0]);
  assert.deepEqual(order(), ['clip_2', 'clip_1', 'clip_3']);
  await click(buttons('Move Up')[2]);
  assert.deepEqual(order(), ['clip_2', 'clip_3', 'clip_1']);
  await click(buttons('Remove')[1]);
  assert.deepEqual(order(), ['clip_2', 'clip_1']);

  assert.deepEqual(texts('.clip-name', $('clipItemsList')), ['1. Clip 2', '2. Clip 1']);
  assert.deepEqual(texts('.chapter-title'), ['Clip 2', 'Clip 1']);
  assert.deepEqual(callsTo(api, 'runtime.sendMessage'), [[{ type: 'SYNC_BADGE' }], [{ type: 'SYNC_BADGE' }], [{ type: 'SYNC_BADGE' }]]);
});

test('layout controls restyle the binder and its print page rule', async () => {
  const { $, change, sheet, pageRule, page } = await openStudio({ storage: { [QUEUE]: [clip(1), clip(2)] } });
  assert.equal(sheet().className, 'binder-sheet theme-academic-serif low-ink');
  assert.equal(pageRule(), '@page { margin: 0mm; }\n@media print { .binder-sheet { padding: 13mm 15mm !important; } }');

  await change('selStudioTheme', 'value', 'booklet-2up');
  await change('chkStudioLowInk', 'checked', false);
  await change('chkStudioHideImg', 'checked', true);
  assert.equal(sheet().className, 'binder-sheet theme-booklet-2up hide-images');
  assert.equal(pageRule(), '@page { size: landscape; margin: 0mm; }\n@media print { .binder-sheet { padding: 13mm 15mm !important; } }');

  await change('chkStudioMarginless', 'checked', false);
  assert.equal(pageRule(), '@page { size: landscape; margin: 13mm 15mm; }\n@media print { .binder-sheet { padding: 0 !important; } }');

  await change('chkToc', 'checked', false);
  assert.equal(sheet().querySelector('.binder-toc'), null);
  await change('chkPageBreak', 'checked', true);
  assert.deepEqual([...sheet().querySelectorAll('.binder-chapter')].map((s) => s.className), ['binder-chapter', 'binder-chapter page-break-before']);

  await change('rngStudioFont', 'value', '13', 'input');
  assert.equal($('lblStudioFont').textContent, '13pt');
  assert.equal(sheet().style.getPropertyValue('--binder-font-size'), '13pt');
  assert.equal(page.document.head.querySelectorAll('#cleanprint-binder-page-rule').length, 1, 'one page rule, reused on every render');
});

test('the cover follows the title and subtitle fields', async () => {
  const { change, texts } = await openStudio();
  await change('inpDocTitle', 'value', '  Thesis sources  ', 'input');
  await change('inpDocSubtitle', 'value', '  Chapter 2 reading  ', 'input');
  assert.deepEqual(texts('.binder-title'), ['Thesis sources']);
  assert.deepEqual(texts('.binder-sub'), ['Chapter 2 reading']);

  for (const blank of ['   ', '']) {
    await change('inpDocSubtitle', 'value', blank, 'input');
    assert.deepEqual(texts('.binder-sub'), [], 'a blank subtitle is left out');
  }

  await change('inpDocTitle', 'value', '', 'input');
  assert.deepEqual(texts('.binder-title'), ['CleanPrint Research Compendium']);
});

test('+ Sample Pack loads two demo clips and Clear empties the queue', async () => {
  const { $, api, click, texts, page } = await openStudio();
  await click('btnLoadSample');
  assert.deepEqual(api.data[QUEUE].map((c) => c.title), [
    'Designing Zero-Latency SQLite Write-Ahead Logging (WAL) Systems',
    'Manifest V3 Least-Privilege Architecture Checklist',
  ]);
  assert.deepEqual(plain(page.window.__CleanPrintQueueStudio.buildSampleClips()), api.data[QUEUE]);
  assert.equal(api.data[QUEUE][0].clippedAt, '2026-12-06T12:30:00.000Z');
  assert.deepEqual(texts('.toc-meta'), ['ChatGPT · 310w', 'MDN Docs · 240w']);
  assert.deepEqual(texts('.b-code-head'), ['sql']);

  await click('btnClearQueue');
  assert.deepEqual(api.data[QUEUE], []);
  assert.equal($('lblClipCount').textContent, '0');
});

test('+ Sample Pack adds to the user\'s clips and Clear asks first: a misclick never deletes clips (#41)', async () => {
  const mine = [clip(1), clip(2), clip(3)];
  const first = await openStudio({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: mine }, confirmAnswer: false });
  await first.click('btnLoadSample');
  await first.click('btnLoadSample');
  const titles = ['Clip 1', 'Clip 2', 'Clip 3', 'Designing Zero-Latency SQLite Write-Ahead Logging (WAL) Systems', 'Manifest V3 Least-Privilege Architecture Checklist'];
  assert.deepEqual(first.api.data[QUEUE].map((c) => c.title), titles, 'samples are appended once');
  assert.deepEqual(first.confirms, [], 'adding samples needs no confirmation');

  // Reload the studio on the same storage, as after a tab reload.
  const again = await openStudio({ sdk: createSdk({ unlocked: true }), storage: first.api.data, confirmAnswer: false });
  assert.equal(again.$('lblClipCount').textContent, '5');
  await again.click('btnClearQueue');
  assert.deepEqual(again.confirms, ['Remove all 5 clips from the queue? This cannot be undone.']);
  assert.deepEqual(again.api.data[QUEUE].map((c) => c.title), titles, 'a dismissed Clear keeps every clip');
  assert.deepEqual(callsTo(again.api, 'storage.set'), []);

  const zh = await openStudio({ storage: { [LANG]: 'zh', [QUEUE]: mine } });
  await zh.click('btnClearQueue');
  assert.deepEqual(zh.confirms, ['要从队列中移除全部 3 条剪藏吗？此操作无法撤销。']);
  assert.deepEqual(zh.api.data[QUEUE], [], 'a confirmed Clear empties the queue');
  await zh.click('btnClearQueue');
  assert.equal(zh.confirms.length, 1, 'an empty queue clears without asking');

  const full = Array.from({ length: 39 }, (_, i) => clip(i + 1));
  const nearlyFull = await openStudio({ storage: { [QUEUE]: full } });
  await nearlyFull.click('btnLoadSample');
  assert.equal(nearlyFull.api.data[QUEUE].length, 40, 'the 40-clip cap holds');
  assert.deepEqual(nearlyFull.api.data[QUEUE].slice(0, 39), full, 'no user clip makes room for a sample');
  const over = await openStudio({ storage: { [QUEUE]: Array.from({ length: 41 }, (_, i) => clip(i + 1)) } });
  await over.click('btnLoadSample');
  assert.equal(over.api.data[QUEUE].length, 41, 'an over-full queue is left as it is');
});

test('+ Sample Pack on a full queue says so and writes nothing (#43)', async () => {
  const forty = Array.from({ length: 40 }, (_, i) => clip(i + 1));
  const en = await openStudio({ storage: { [QUEUE]: forty } });
  await en.click('btnLoadSample');
  assert.equal(en.$('queueMsg').textContent, 'Queue is full (40 clips). Remove one first; nothing was replaced.');
  assert.deepEqual(callsTo(en.api, 'storage.set'), []);
  assert.deepEqual(en.api.data[QUEUE], forty);

  const zh = await openStudio({ storage: { [LANG]: 'zh', [QUEUE]: forty } });
  await zh.click('btnLoadSample');
  assert.equal(zh.$('queueMsg').textContent, '队列已满（40 条）。请先移除一条；现有内容没有被替换。');

  await zh.click(zh.$('clipItemsList').querySelector('.icon-btn:last-child'));
  assert.equal(zh.api.data[QUEUE].length, 39);
  assert.equal(zh.$('queueMsg').textContent, '', 'there is room again');

  const withSamples = await openStudio({ storage: { [QUEUE]: forty.slice(0, 38) } });
  await withSamples.click('btnLoadSample');
  const hint = withSamples.$('queueMsg').textContent;
  await withSamples.click('btnLoadSample');
  assert.equal(withSamples.api.data[QUEUE].length, 40);
  assert.equal(withSamples.$('queueMsg').textContent, hint, 'samples already queued: nothing to report');
});

test('Unlock verifies the key with Gumroad, saves it and keeps the studio unlocked', async () => {
  const { $, api, click, sdk, gateShown, page } = await openStudio({ sdk: createSdk({ licenses: { [KEY]: VALID } }), storage: { [QUEUE]: [clip(1)] } });
  $('inpStudioKey').value = `  ${KEY} `;
  await click('btnStudioUnlock');

  assert.deepEqual(sdk.calls.at(-1), ['verifyLicense', 'cleanPrintPro', KEY]);
  assert.deepEqual(api.data[LICENSE], { key: KEY, mode: 'gumroad', cachedAt: '2026-12-06T12:30:00.000Z' });
  assert.equal(gateShown(), false, 'still unlocked after the storage change event for the saved key');
  await click('btnPrintCombined');
  assert.deepEqual(page.printed, ['print']);
  assert.equal(sdk.calls.filter((c) => c[0] === 'verifyLicense').length, 1, 'the key it just verified is not checked again');
});

test('Unlock explains empty, offline and rejected keys', async () => {
  const sdk = createSdk({ licenses: { 'OFFLINE-KEY-1': OFFLINE, 'REFUNDED-KEY-1': REFUNDED, 'NO-ANSWER-1': undefined } });
  const { $, click, gateShown } = await openStudio({ sdk });
  const tryKey = async (key) => {
    $('inpStudioKey').value = key;
    await click('btnStudioUnlock');
    return $('studioGateMsg').textContent;
  };

  assert.equal(await tryKey(''), 'Paste the Gumroad License Key from your CleanPrint Pro or All-Access receipt.');
  assert.equal(await tryKey('OFFLINE-KEY-1'), 'Network unreachable — connect to verify your Gumroad License Key.');
  for (const key of ['REFUNDED-KEY-1', 'NO-ANSWER-1']) {
    assert.equal(await tryKey(key), 'Invalid or refunded Gumroad License Key (XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX).');
  }
  assert.equal(gateShown(), true);
});

test('Unlock needs the licence SDK', async () => {
  const { $, click } = await openStudio({ sdk: null });
  $('inpStudioKey').value = KEY;
  await click('btnStudioUnlock');
  assert.equal($('studioGateMsg').textContent, 'Paste the Gumroad License Key from your CleanPrint Pro or All-Access receipt.');
});

test('printing the combined PDF needs Pro and at least one clip', async () => {
  const locked = await openStudio({ storage: { [QUEUE]: [clip(1)] } });
  await locked.click('btnPrintCombined');
  assert.match(locked.$('studioGateMsg').textContent, /^Please unlock CleanPrint Pro/);
  assert.equal(locked.page.document.activeElement, locked.$('inpStudioKey'));
  assert.deepEqual(locked.page.printed, []);

  const empty = await openStudio({ sdk: createSdk({ unlocked: true }) });
  await empty.click('btnPrintCombined');
  assert.equal(empty.$('printStatusHint').textContent, 'Add at least 1 clip (or click "+ Sample Pack") before printing.');
  assert.deepEqual(empty.page.printed, []);

  const ready = await openStudio({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: [clip(1)] } });
  await ready.click('btnPrintCombined');
  assert.deepEqual(ready.page.printed, ['print']);
});

test('the combined Word export needs Pro and at least one clip (#24)', async () => {
  const locked = await openStudio({ storage: { [QUEUE]: [clip(1)] } });
  await locked.click('btnDocxCombined');
  assert.match(locked.$('studioGateMsg').textContent, /^Please unlock CleanPrint Pro .* combined Word file\.$/);
  assert.equal(locked.page.document.activeElement, locked.$('inpStudioKey'));
  assert.deepEqual(locked.page.downloads, []);

  const empty = await openStudio({ sdk: createSdk({ unlocked: true }) });
  await empty.click('btnDocxCombined');
  assert.equal(empty.$('printStatusHint').textContent, 'Add at least 1 clip (or click "+ Sample Pack") before exporting.');
  assert.deepEqual(empty.page.downloads, []);
});

test('Pro exports the whole binder as one .docx with a heading per clip (#24)', async () => {
  const clips = [clip(1), clip(2, { title: '', platform: '', blocks: [{ type: 'qa-turn', turnIndex: 1, role: 'user', speaker: 'You', blocks: [{ type: 'paragraph', text: 'Hi' }] }] })];
  const studio = await openStudio({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: clips } });
  await studio.click('btnDocxCombined');
  assert.equal(studio.$('printStatusHint').textContent, 'Saved 2 clip(s) as one .docx file.');
  const [download] = studio.page.downloads;
  assert.equal(download.download, 'cleanprint-binder-2026-12-06.docx');
  assert.equal(studio.page.document.querySelector('a[download]'), null);
  const { blob } = studio.page.blobs.get(download.href);
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  let doc = readDocx(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(doc.text('Title'), ['CleanPrint Research & AI-Chat Compendium']);
  assert.deepEqual(doc.text('Subtitle'), ['Compiled Locally with CleanPrint Studio · Vector Print Edition', '2 clipped sources · Compiled 2026-12-06', 'Platform 1 · site1.example · https://site1.example/post', 'site2.example · https://site2.example/post']);
  assert.deepEqual(doc.text('Heading1'), ['Clip 1', 'Untitled clip']);
  assert.deepEqual(doc.text('Heading2'), ['Prompt #1 (You)']);
  assert.deepEqual(doc.text('Normal'), ['Body of clip 1.', 'Hi']);
  assert.deepEqual(studio.page.runTimers(), [1500]);
  assert.equal(studio.page.blobs.get(download.href).revoked, true);

  studio.$('inpDocTitle').value = '  ';
  studio.$('inpDocSubtitle').value = '';
  await studio.click('btnDocxCombined');
  doc = readDocx(new Uint8Array(await studio.page.blobs.get(studio.page.downloads[1].href).blob.arrayBuffer()));
  assert.deepEqual(doc.text('Title'), ['CleanPrint Research Compendium']);
  assert.equal(doc.text('Subtitle')[0], '2 clipped sources · Compiled 2026-12-06');
});

test('the binder and its Word file keep links, styles and line breaks of every clip (#46)', async () => {
  const link = (text, href) => ({ kind: 'link', text, href });
  const clips = [clip(1, {
    title: 'Read the ledger',
    titleRuns: [{ kind: 'text', text: 'Read ' }, link('the ledger', 'https://ref.example/ledger')],
    blocks: [
      { type: 'heading', level: 3, text: 'From A', runs: [{ kind: 'text', text: 'From ' }, link('A', 'http://ref.example/a')] },
      { type: 'paragraph', text: 'x y z $q$ w', runs: [{ kind: 'strong', text: 'x' }, { kind: 'em', text: ' y' }, { kind: 'br' }, { kind: 'indent', text: '  ' }, { kind: 'code', text: 'z' }, { kind: 'math', text: ' $q$ ', tex: 'q', display: false }, { kind: 'text', text: '<b>w</b>' }] },
      { type: 'quote', text: 'mail or run', runs: [link('mail', 'mailto:me@example.org'), { kind: 'text', text: ' or ' }, link('run', 'javascript:alert(1)')] },
      { type: 'list', ordered: false, items: [{ text: 'B', runs: [link('B', 'https://ref.example/b')] }, { text: 'plain', runs: [] }] },
      { type: 'table', rows: [{ header: true, cells: ['H', 'C'], runs: [null, [link('C', 'https://ref.example/c')]] }, { cells: ['1', '2'] }] },
    ],
  })];
  const studio = await openStudio({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: clips } });
  const html = (selector) => [...studio.page.document.querySelectorAll(selector)].map((n) => n.innerHTML);
  const a = (text, href) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  assert.deepEqual(html('.chapter-title'), [`Read ${a('the ledger', 'https://ref.example/ledger')}`]);
  assert.deepEqual(html('.b-heading'), [`From ${a('A', 'http://ref.example/a')}`]);
  assert.deepEqual(html('.b-para'), ['<strong>x</strong><em> y</em><br><span class="b-indent">  </span><code>z</code> $q$ &lt;b&gt;w&lt;/b&gt;']);
  assert.deepEqual(html('.b-quote'), [`${a('mail', 'mailto:me@example.org')} or run`]);
  assert.deepEqual(html('.b-list li'), [a('B', 'https://ref.example/b'), 'plain']);
  assert.deepEqual(html('.b-table th, .b-table td'), ['H', a('C', 'https://ref.example/c'), '1', '2']);

  await studio.click('btnDocxCombined');
  const doc = readDocx(new Uint8Array(await studio.page.blobs.get(studio.page.downloads[0].href).blob.arrayBuffer()));
  assert.deepEqual(doc.text('Heading1'), ['Read the ledger']);
  assert.match(doc.paragraphs.find((p) => p.style === 'Heading1').xml, /<w:hyperlink /);
  assert.match(doc.parts['word/_rels/document.xml.rels'], /Target="https:\/\/ref.example\/ledger"/);
});

test('a saved key is re-verified on open to lift the gate', async () => {
  const valid = await openStudio({ sdk: createSdk({ licenses: { [KEY]: VALID } }), storage: { [LICENSE]: { key: KEY } } });
  assert.equal(valid.gateShown(), false);

  const refunded = await openStudio({ sdk: createSdk({ licenses: { [KEY]: REFUNDED } }), storage: { [LICENSE]: { key: KEY } } });
  assert.equal(refunded.gateShown(), true);

  for (const [storage, sdk] of [[{ [LICENSE]: { key: 'short' } }, createSdk()], [{ [LICENSE]: { key: KEY } }, null]]) {
    const skipped = await openStudio({ storage, sdk });
    assert.equal(skipped.gateShown(), true);
    assert.equal(sdk?.calls.some((c) => c[0] === 'verifyLicense') ?? false, false);
  }
});

test('the studio follows queue changes made in other extension pages', async () => {
  const { $, api, texts } = await openStudio({ storage: { [QUEUE]: [clip(1)] } });
  const fire = async (changes, area = 'local') => {
    api.storage.onChanged.dispatch(changes, area);
    await flush();
  };

  await fire({ [QUEUE]: { newValue: [clip(1), clip(2)] } });
  assert.equal($('lblClipCount').textContent, '2');
  await fire({ [QUEUE]: { newValue: [clip(5)] } }, 'sync');
  assert.equal($('lblClipCount').textContent, '2', 'other storage areas are ignored');
  await fire({ [QUEUE]: { oldValue: [clip(1)] } });
  assert.equal($('lblClipCount').textContent, '0', 'a removed queue empties the studio');
  assert.deepEqual(texts('.binder-title'), ['CleanPrint Research & AI-Chat Compendium']);
});

test('a key saved in another extension page unlocks the open studio once Gumroad verifies it', async () => {
  const sdk = createSdk({ licenses: { [KEY]: VALID } });
  const { api, gateShown } = await openStudio({ sdk });
  const save = async (record) => {
    api.storage.local.set({ [LICENSE]: record }, () => {});
    await flush();
  };

  await save({ key: 'REFUNDED-KEY-0001', mode: 'gumroad', cachedAt: '2026-12-06T12:30:00.000Z' });
  assert.equal(gateShown(), true, 'a key Gumroad rejects does not unlock');
  await save({ unlocked: true });
  assert.equal(gateShown(), true, 'a record without a key is not proof of purchase');
  await save({ key: KEY, mode: 'gumroad', cachedAt: '2026-12-06T12:30:00.000Z' });
  assert.equal(gateShown(), false);
  assert.deepEqual(sdk.calls.filter((c) => c[0] === 'verifyLicense').map((c) => c[2]), ['REFUNDED-KEY-0001', KEY]);
});

test('Reset Key, or a licence the popup removed, locks the open studio', async () => {
  for (const change of [{ newValue: { unlocked: false } }, { oldValue: { key: KEY }, newValue: null }, { oldValue: { key: KEY } }]) {
    const { api, gateShown } = await openStudio({ sdk: createSdk({ unlocked: true }) });
    assert.equal(gateShown(), false);
    api.storage.onChanged.dispatch({ [LICENSE]: change }, 'local');
    await flush();
    assert.equal(gateShown(), true, JSON.stringify(change));
  }
});

test('a reset while Gumroad is still answering leaves no key and no Pro, with the real licence SDK (#65)', async () => {
  for (const permalink of ['cleanprint-pro', 'craftleaf-all-access']) {
    let gumroad;
    const { page, api, gateShown } = await openStudio({
      sdk: null,
      storage: { [LICENSE]: { key: KEY } },
      beforeLoad: (p) => { gumroad = loadRealSdk(p, { permalink, waiting: [] }); },
    });
    assert.deepEqual(gumroad.requests, [KEY]);

    resetInOptions(page.window, api, LICENSE);
    await flush();
    while (gumroad.waiting.length) {
      gumroad.waiting.shift()();
      await flush(20);
    }
    assert.equal(gateShown(), true);
    assert.equal(storedText(page.window, api).includes(KEY), false);
  }
});

test('a reset while the unlocked studio is open removes its copy of the key too (#65)', async () => {
  let gumroad;
  const { page, api, gateShown } = await openStudio({
    sdk: null,
    storage: { [LICENSE]: { key: KEY } },
    beforeLoad: (p) => { gumroad = loadRealSdk(p); },
  });
  await flush(20);
  assert.equal(gateShown(), false);
  assert.equal(storedText(page.window, api).includes(KEY), true);

  api.storage.local.set({ [LICENSE]: { unlocked: false } }, () => {});
  await flush();
  assert.equal(gateShown(), true);
  assert.equal(storedText(page.window, api).includes(KEY), false);
  assert.deepEqual(new Set(gumroad.requests), new Set([KEY]));
});

test('a copy left by a reset in 1.1.11 goes when only the studio is opened (#65)', async () => {
  const leftover = { craftleaf_gumroad_key_v3_cleanPrintPro: JSON.stringify({ slot: 'cleanPrintPro', licenseKey: KEY }) };
  const open = async (saved) => {
    let gumroad;
    const studio = await openStudio({
      sdk: null,
      storage: { [LICENSE]: { unlocked: false } },
      beforeLoad: (p) => { gumroad = loadRealSdk(p, { saved }); },
    });
    await flush(20);
    return { ...studio, gumroad };
  };
  const first = await open(leftover);
  assert.deepEqual(first.gumroad.requests, [KEY], 'the SDK sends it once while loading');
  assert.equal(storedText(first.page.window, first.api).includes(KEY), false);

  const second = await open(Object.fromEntries(Object.entries(first.page.window.localStorage)));
  assert.deepEqual(second.gumroad.requests, []);
  assert.equal(second.gateShown(), true);
});

test("Firefox's promise-based browser.* API works the same", async () => {
  const { $, api, click } = await openStudio({ apiName: 'browser', style: 'promise', storage: { [QUEUE]: [clip(1), clip(2)] } });
  assert.equal($('lblClipCount').textContent, '2');
  await click('btnClearQueue');
  assert.deepEqual(api.data[QUEUE], []);
});

test('storage failures leave an empty, usable studio', async () => {
  for (const style of ['throw', 'reject', 'callback-empty', 'promise-empty']) {
    const { $, api, click } = await openStudio({ style, storage: { [QUEUE]: [clip(1)] } });
    assert.equal($('lblClipCount').textContent, '0', style);

    api.storage.local.writeStyle = 'promise';
    await click('btnLoadSample');
    assert.equal($('lblClipCount').textContent, '2', style);
  }
});

test('a change the browser could not store is undone and reported (#54)', async () => {
  const messages = { en: 'Not saved: the queue is out of space. Remove a clip first.', zh: '没有保存：队列空间已满。请先移除一条剪藏。' };
  for (const [language, style] of [['en', 'throw'], ['zh', 'reject'], ['en', 'callback-empty']]) {
    const { $, api, click, texts } = await openStudio({ language, sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: [clip(1), clip(2)] } });
    api.storage.local.writeStyle = style;
    await click('btnLoadSample');
    assert.equal($('queueMsg').textContent, messages[language], style);
    assert.equal($('lblClipCount').textContent, '2', style);
    assert.equal(texts('.binder-chapter').length, 2, style);
    assert.equal(api.data[QUEUE].length, 2, style);
    assert.deepEqual(callsTo(api, 'runtime.sendMessage'), [], style);

    api.storage.local.writeStyle = 'callback';
    await click('btnLoadSample');
    assert.equal($('queueMsg').textContent, '', style);
    assert.equal(api.data[QUEUE].length, 4, style);
  }
});

test('two quick changes on full storage end on the stored queue, whichever of them was saved (#74)', async () => {
  const quick = async (outcomes, before) => {
    const studio = await openStudio({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: [clip(1), clip(2)] } });
    await before?.(studio);
    const { local } = studio.api.storage;
    const { set } = local;
    local.set = (...args) => {
      local.writeStyle = outcomes.shift();
      return set.apply(local, args);
    };
    studio.$('btnLoadSample').click();
    studio.$('btnLoadSample').click();
    await flush();
    const shown = studio.texts('.binder-chapter .chapter-title').length;
    assert.equal(studio.$('lblClipCount').textContent, String(shown));
    assert.equal(studio.api.data[QUEUE].length, shown, 'the screen shows what is stored');
    return [shown, studio.$('queueMsg').textContent];
  };
  const notSaved = 'Not saved: the queue is out of space. Remove a clip first.';
  assert.deepEqual(await quick(['callback-empty', 'callback-empty']), [2, notSaved]);
  assert.deepEqual(await quick(['callback', 'callback-empty']), [4, notSaved]);
  assert.deepEqual(await quick(['callback-empty', 'callback']), [4, '']);

  // The stored queue changed after the page opened: here, and in another extension page.
  assert.deepEqual(await quick(['callback-empty', 'callback-empty'], (s) => s.click('btnClearQueue')), [0, notSaved]);
  const fromPopup = ({ api }) => { api.storage.local.set({ [QUEUE]: [clip(1), clip(2), clip(3)] }, () => {}); return flush(); };
  assert.deepEqual(await quick(['callback-empty', 'callback-empty'], fromPopup), [3, notSaved]);
});

test('without extension APIs the studio still previews the sample pack', async () => {
  const { $, click } = await openStudio({ apiName: null });
  await click('btnLoadSample');
  assert.equal($('lblClipCount').textContent, '2');

  const noMessaging = await openStudio();
  delete noMessaging.api.runtime.sendMessage;
  await noMessaging.click('btnLoadSample');
  assert.equal(noMessaging.api.data[QUEUE].length, 2);
  assert.deepEqual(callsTo(noMessaging.api, 'runtime.sendMessage'), []);
});

test('while the page is still loading, setup waits for DOMContentLoaded', async () => {
  const { $, page } = await openStudio({
    storage: { [QUEUE]: [clip(1)] },
    beforeLoad: (p) => Object.defineProperty(p.document, 'readyState', { value: 'loading', configurable: true }),
  });
  assert.equal($('lblClipCount').textContent, '0');
  page.document.dispatchEvent(new page.window.Event('DOMContentLoaded'));
  await flush();
  assert.equal($('lblClipCount').textContent, '1');
});

test('evaluated without a page (no window or document) only the sample pack is exposed', () => {
  const api = createExtensionApi();
  const realm = createRealm({ chrome: api });
  runScript('queue-studio.js', realm);
  assert.equal(realm.__CleanPrintQueueStudio.buildSampleClips().length, 2);
  assert.deepEqual(api.calls, []);
});

test('chat turns may break across pages; only the role label stays with the first lines (#16)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../src/queue-studio.css', import.meta.url), 'utf8');
  const rule = (selector) => css.match(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')} \\{([^}]*)\\}`))[1];
  assert.doesNotMatch(rule('.b-qa'), /break-inside/);
  assert.match(rule('.b-qa-role'), /break-after: avoid;/);
});

test('combined prints and Word exports count toward the rating ask; gated clicks do not (#35)', async () => {
  const EXPORTS = 'cleanprint_exports_v1';
  const locked = await openStudio({ storage: { [QUEUE]: [clip(1)] } });
  await locked.click('btnPrintCombined');
  await locked.click('btnDocxCombined');
  assert.equal(locked.api.data[EXPORTS], undefined);

  const ready = await openStudio({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: [clip(1)], [EXPORTS]: 1 } });
  await ready.click('btnPrintCombined');
  assert.equal(ready.api.data[EXPORTS], 2);
  await ready.click('btnDocxCombined');
  assert.equal(ready.api.data[EXPORTS], 3);

  const fresh = await openStudio({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: [clip(1)] } });
  await fresh.click('btnPrintCombined');
  assert.equal(fresh.api.data[EXPORTS], 1);
});

test('a valid key the browser could not save unlocks this page only, and says so (#66)', async () => {
  for (const [language, style, message] of [
    ['en', 'callback-empty', /^Pro is on for now, but the browser could not save your key/],
    ['zh', 'reject', /^本次已激活 Pro，但浏览器没能保存密钥/],
  ]) {
    const { $, api, click, gateShown } = await openStudio({ language, sdk: createSdk({ licenses: { [KEY]: VALID } }), storage: { [QUEUE]: [clip(1)] } });
    api.storage.local.writeStyle = style;
    $('inpStudioKey').value = KEY;
    await click('btnStudioUnlock');
    assert.equal(gateShown(), false);
    assert.match($('queueMsg').textContent, message);
    assert.equal(api.data[LICENSE], undefined);
  }
});

test('an owner whose saved key could not be checked is told why the gate is back, and can retry (#71)', async () => {
  const messages = {
    en: 'Network unreachable — connect to verify your Gumroad License Key.',
    zh: '网络不可用，请联网后再验证 Gumroad 激活密钥。',
  };
  const storage = { [LICENSE]: { key: KEY } };
  for (const [lang, message] of Object.entries(messages)) {
    const { $ } = await openStudio({ sdk: createSdk({ licenses: { [KEY]: OFFLINE } }), storage: { ...storage, [LANG]: lang } });
    assert.equal($('studioGateMsg').textContent, message);
  }
  for (const licence of [undefined, { unlocked: false }]) {
    const free = await openStudio({ storage: licence && { [LICENSE]: licence } });
    assert.equal(free.$('studioGateMsg').textContent, '');
  }
  const refused = await openStudio({ sdk: createSdk({ licenses: { [KEY]: REFUNDED } }), storage });
  assert.equal(refused.$('studioGateMsg').textContent, '', 'the network was fine');

  const licenses = { [KEY]: OFFLINE };
  const owner = await openStudio({ sdk: createSdk({ licenses }), storage });
  await owner.click('btnStudioUnlock');
  assert.equal(owner.$('studioGateMsg').textContent, messages.en);
  licenses[KEY] = VALID;
  await owner.click('btnStudioUnlock');
  assert.equal(owner.gateShown(), false);
  assert.equal(owner.api.data[LICENSE].key, KEY);
});

test('a check on open that fails late replaces no newer message, and a reset clears it (#71)', async () => {
  const answers = [];
  const sdk = { isUnlocked: () => false, verifyLicense: () => new Promise((resolve) => answers.push(resolve)) };
  const printing = await openStudio({ sdk, storage: { [LICENSE]: { key: KEY } } });
  await printing.click('btnPrintCombined');
  answers[0](OFFLINE);
  await flush();
  assert.match(printing.$('studioGateMsg').textContent, /^Please unlock CleanPrint Pro/);

  const reset = await openStudio({ sdk, storage: { [LICENSE]: { key: KEY } } });
  await reset.click('btnStudioUnlock');
  answers[1](OFFLINE);
  await flush();
  assert.match(reset.$('studioGateMsg').textContent, /^Network unreachable/);
  const licence = { unlocked: false };
  resetInOptions(reset.page.window, reset.api, LICENSE);
  reset.api.storage.onChanged.dispatch({ [LICENSE]: { newValue: licence } }, 'local');
  await flush();
  assert.equal(reset.$('studioGateMsg').textContent, '');
  answers[2](VALID);
  await flush();
  assert.equal(reset.gateShown(), true);
  assert.equal(reset.$('studioGateMsg').textContent, 'Paste the Gumroad License Key from your CleanPrint Pro or All-Access receipt.');
  assert.deepEqual(plain(reset.api.data[LICENSE]), licence);
});
