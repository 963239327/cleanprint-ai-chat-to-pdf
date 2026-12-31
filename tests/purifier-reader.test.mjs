// purifier.js, part 2: the reader overlay it draws over the page, its toolbar, printing, Markdown export and status.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPage, createRealm, runScript, flush, closePages } from './helpers/dom.mjs';
import { createExtensionApi, callsTo, plain } from './helpers/extension-api.mjs';
import { ARTICLE, CHATGPT, CURRENT_CHATS, MATH_CHAT, NESTED_LIST_CHAT } from './helpers/fixtures.mjs';
import { readDocx } from './helpers/docx.mjs';

const pages = [];
afterEach(() => closePages(pages));

/** A tab showing `body`, with purifier.js injected; `chrome` is the content script's extension API, if any. */
function openTab({ url = 'https://blog.example/post', body = ARTICLE, title, now, chrome, beforeLoad } = {}) {
  const page = createPage({ url, body, title, now });
  pages.push(page);
  if (chrome) page.window.chrome = chrome;
  beforeLoad?.(page);
  page.load('docx.js');
  page.load('purifier.js');
  const { document } = page;
  const overlay = () => document.getElementById('cleanprint-studio-root');
  const button = (label) => [...overlay().querySelectorAll('.cp-toolbar button')].find((b) => b.textContent.startsWith(label));
  return Object.assign(page, {
    studio: page.window.__CleanPrintStudio,
    overlay,
    button,
    style: () => document.getElementById('cleanprint-studio-style')?.textContent,
    feedback: () => overlay().querySelector('.cp-tb-feedback').textContent,
    texts: (selector) => [...overlay().querySelectorAll(selector)].map((n) => n.textContent),
  });
}

const RICH = `
  <article>
    <h1>Rendering Check</h1>
    <p>Intro with <code>inline code</code>, <strong>bold</strong>, <em>italic</em>, a <a href="https://ref.example/">link</a>,<br>then more.</p>
    <h1>Second top-level heading</h1><h4>Fourth level</h4><h6>Sixth level</h6>
    <pre><code class="language-js">const x = 1;</code></pre>
    <table><tr><td>Head A</td><td>Head B</td></tr><tr><th>Row head</th><td>Cell</td></tr><tr><td>Plain</td><td>Cell 2</td></tr></table>
    <blockquote>Quote with <strong>emphasis</strong></blockquote>
    <ol><li>One</li><li>Two</li></ol><ul><li>Bullet</li></ul>
    <img src="fig.png" alt="Figure caption"><img src="bare.png">
    <hr>
    <p><noscript>Please enable JavaScript to view the comments.</noscript></p>
  </article>`;

test('the toolbar speaks the language the popup passes and follows a switch (#29)', () => {
  const tab = openTab();
  tab.studio.activate({ lang: 'zh' }, false);
  const bar = () => tab.document.querySelector('.cp-toolbar');
  assert.deepEqual(tab.texts('.cp-toolbar button'), ['省墨模式：开', '图片：显示', 'A-', 'A+', '+ 加入队列 (Pro)', '导出 .md', '导出 .docx', '打印 / 导出矢量 PDF', '退出阅读模式']);
  assert.equal(bar().getAttribute('aria-label'), 'CleanPrint 控制栏');
  tab.document.querySelector('[data-cp-btn="queue"]').click();
  assert.deepEqual(tab.texts('.cp-tb-feedback'), ['请点工具栏里的 CleanPrint 图标解锁 Pro']);

  tab.studio.updateSettings({ lang: 'en', lowInk: false, hideImages: true }, true);
  assert.deepEqual(tab.texts('.cp-toolbar button'), ['Eco Low-Ink: OFF', 'Images: Hidden', 'A-', 'A+', '+ Queue PDF', 'Export .md', 'Export .docx', 'Print / Save Vector PDF', 'Exit Reader']);
  assert.equal(bar().getAttribute('aria-label'), 'CleanPrint Controls');
});

test('activate draws the reader over the page and reports its status', () => {
  const tab = openTab();
  Object.defineProperty(tab.window, 'scrollY', { value: 640, configurable: true });
  const status = plain(tab.studio.activate({ fontSize: 13 }, false));

  assert.equal(status.active, true);
  assert.equal(status.platform, 'Web Article');
  assert.equal(status.clutterRemoved, 4);
  assert.equal(status.inkSavedPct, 52);
  assert.deepEqual(status.settings, { lowInk: true, hideImages: false, fontSize: 13, theme: 'standard', removeHeaderFooter: false, lang: 'en' });

  assert.equal(tab.document.documentElement.classList.contains('cleanprint-studio-active'), true);
  assert.equal(tab.overlay().className, 'cp-theme-standard cp-low-ink');
  assert.deepEqual(tab.texts('.cp-doc-kicker'), ['Web Article · CleanPrint Edition']);
  assert.deepEqual(tab.texts('.cp-doc-title'), ['Field Notes on Vector PDFs']);
  assert.deepEqual(tab.texts('.cp-doc-meta span'), ['Source: blog.example', `${status.wordCount} words · ~1 pg`, 'Purified: 2026-12-06']);
  assert.equal(tab.overlay().querySelectorAll('.cp-content-flow .cp-para').length, 3);
  assert.deepEqual(tab.texts('.cp-toolbar button'), ['Eco Low-Ink: ON', 'Images: Shown', 'A-', 'A+', '+ Queue (Pro)', 'Export .md', 'Export .docx', 'Print / Save Vector PDF', 'Exit Reader']);
  assert.match(tab.style(), /--cp-font-size: 13pt;/);
  assert.deepEqual(tab.scrolls, [[0, 0]]);
});

test('only short code blocks are kept in one piece when printed (#15)', () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');
  const tab = openTab({ body: RICH.replace('const x = 1;', lines(20)).replace('<table>', `<pre><code class="language-py">${lines(21)}</code></pre><table>`) });
  tab.studio.activate({}, false);
  const blocks = [...tab.overlay().querySelectorAll('.cp-code-block')];
  assert.deepEqual(blocks.map((b) => [b.className, b.querySelector('code').textContent.split('\n').length]), [
    ['cp-code-block cp-avoid-break', 20],
    ['cp-code-block', 21],
  ]);
  assert.match(tab.style(), /\.cp-code-header \{[^}]*break-after: avoid;/);
  assert.doesNotMatch(tab.style(), /#cleanprint-studio-root pre[ ,{]/, 'no rule keeps every pre in one piece');
});

test('every extracted block type is rendered for print', () => {
  const tab = openTab({ body: RICH });
  tab.studio.activate({}, false);
  const flow = tab.overlay().querySelector('.cp-content-flow');
  const html = (sel) => [...flow.querySelectorAll(sel)].map((n) => n.outerHTML);

  assert.equal(
    flow.querySelector('.cp-para').innerHTML,
    'Intro with <code class="cp-inline-code">inline code</code>, <strong>bold</strong>, <em>italic</em>, a ' +
      '<a class="cp-link" href="https://ref.example/" target="_blank" rel="noopener noreferrer">link</a>,<br>then more.',
  );
  assert.deepEqual([...flow.querySelectorAll('.cp-heading')].map((h) => `${h.tagName}.${h.className}:${h.textContent}`), [
    'H2.cp-heading cp-h2:Second top-level heading', 'H4.cp-heading cp-h4:Fourth level', 'H4.cp-heading cp-h4:Sixth level',
  ]);
  assert.deepEqual(html('.cp-code-block'), ['<div class="cp-code-block cp-avoid-break"><div class="cp-code-header"><span class="cp-code-lang">JS</span></div><pre class="cp-pre"><code>const x = 1;</code></pre></div>']);
  assert.deepEqual([...flow.querySelectorAll('.cp-table tr')].map((tr) => [...tr.children].map((c) => `${c.tagName}:${c.textContent}`).join(' ')), [
    'TH:Head A TH:Head B', 'TH:Row head TH:Cell', 'TD:Plain TD:Cell 2',
  ]);
  assert.deepEqual(html('.cp-quote'), ['<blockquote class="cp-quote cp-avoid-break">Quote with <strong>emphasis</strong></blockquote>']);
  assert.deepEqual(html('.cp-list'), ['<ol class="cp-list"><li>One</li><li>Two</li></ol>', '<ul class="cp-list"><li>Bullet</li></ul>']);
  assert.deepEqual(html('.cp-figure'), [
    '<figure class="cp-figure cp-avoid-break"><img class="cp-image" src="https://blog.example/fig.png" alt="Figure caption"><figcaption class="cp-figcaption">Figure caption</figcaption></figure>',
    '<figure class="cp-figure cp-avoid-break"><img class="cp-image" src="https://blog.example/bare.png" alt=""></figure>',
  ]);
  assert.deepEqual(html('hr'), ['<hr class="cp-hr">']);
  assert.equal(flow.lastElementChild.outerHTML, '<p class="cp-para">Please enable JavaScript to view the comments.</p>', 'text with no readable inline nodes is kept as plain text');
});

test('formulas are drawn as native MathML once, or as TeX when the page had no MathML (#17)', () => {
  const tab = openTab({
    url: 'https://chatgpt.com/c/1',
    body: MATH_CHAT.replace('</table>', '</table><div class="math-block" data-math="a+b">a+b</div><p>Gemini <span class="math-inline" data-math="e^x">ex</span> here.</p>'),
  });
  tab.studio.activate({}, false);
  const root = tab.overlay();
  const drawn = [...root.querySelectorAll('math.cp-math')];
  assert.deepEqual(drawn.map((m) => `${m.getAttribute('display')}:${m.textContent}`), [
    'inline:x2', 'inline:ab', 'inline:x2', 'block:∑i=1ni', 'block:(1001)', 'inline:x2', 'inline:x2', 'inline:ab',
  ], 'formulas in headings, bold text, lists and table cells are drawn too');
  assert.equal(drawn[1].namespaceURI, 'http://www.w3.org/1998/Math/MathML');
  assert.equal(drawn[4].querySelector('mtable').getAttribute('columnalign'), 'center center');
  assert.equal(root.querySelector('annotation, .katex-html, [aria-hidden]'), null, 'neither the TeX annotation nor the visual layer is copied');
  assert.equal(root.querySelector('.cp-qa-assistant .cp-para').textContent, 'The ratio ab is x2 small.');
  assert.equal(root.querySelector('.cp-qa-assistant .cp-para strong').textContent, ' small');
  assert.deepEqual(tab.texts('.cp-qa-assistant .cp-table td'), ['x2', '4']);
  assert.deepEqual([...root.querySelectorAll('.cp-math-block')].map((d) => d.className), ['cp-math-block cp-avoid-break', 'cp-math-block cp-avoid-break']);
  assert.deepEqual(tab.texts('.cp-math-tex'), ['$$a+b$$', '$e^x$']);
  assert.match(tab.style(), /math\.cp-math\[display="block"\] \{[^}]*break-inside: avoid/);
});

test('an image inside a <figure> is printed with the figure caption', () => {
  const tab = openTab({ body: `<article><p>${'Body text long enough to be read as the main content. '.repeat(4)}</p>
    <figure><img src="chart.png" alt="Chart"><figcaption>Figure 1: sales by quarter</figcaption></figure></article>` });
  tab.studio.activate({}, false);
  assert.deepEqual([...tab.overlay().querySelectorAll('.cp-figure')].map((f) => f.outerHTML), [
    '<figure class="cp-figure cp-avoid-break"><img class="cp-image" src="https://blog.example/chart.png" alt="Figure 1: sales by quarter">' +
      '<figcaption class="cp-figcaption">Figure 1: sales by quarter</figcaption></figure>',
  ]);
});

test('AI chats are printed as numbered prompt and response cards', () => {
  const tab = openTab({ url: 'https://chatgpt.com/c/42', body: CHATGPT, title: 'SQLite WAL' });
  const status = plain(tab.studio.activate({}, true));
  assert.equal(status.inkSavedPct, 64);
  assert.deepEqual(tab.texts('.cp-doc-kicker'), ['ChatGPT Conversation Transcript']);
  assert.deepEqual([...tab.overlay().querySelectorAll('.cp-qa-card')].map((c) => c.className), ['cp-qa-card cp-qa-user', 'cp-qa-card cp-qa-assistant']);
  assert.deepEqual(tab.texts('.cp-qa-badge'), ['PROMPT #1 · You', 'RESPONSE #2 · ChatGPT']);
  assert.deepEqual(tab.texts('.cp-qa-assistant .cp-code-lang'), ['SQL']);
});

test('the reader unlocks a page locked to one viewport and shields code from the page styles (#11, #12)', () => {
  const tab = openTab({ url: 'https://chatgpt.com/c/42', body: CHATGPT, beforeLoad: ({ document }) => {
    const host = document.createElement('style');
    host.textContent = 'html, body { height: 100%; overflow: hidden; position: fixed; } pre { background: #0d0d0d; max-height: 200px; overflow: auto; } pre code { white-space: pre; color: #eeeeee; padding: 12px; }';
    document.head.appendChild(host);
  } });
  const css = (node) => tab.window.getComputedStyle(node);
  tab.studio.activate({ lowInk: true }, true);
  for (const node of [tab.document.documentElement, tab.document.body]) {
    assert.deepEqual([css(node).overflow, css(node).height, css(node).position], ['visible', 'auto', 'static']);
  }
  const pre = tab.overlay().querySelector('.cp-pre');
  assert.deepEqual([css(pre).backgroundColor, css(pre).maxHeight, css(pre).overflow], ['transparent', 'none', 'visible']);
  const code = pre.querySelector('code');
  assert.deepEqual([css(code).whiteSpace, css(code).backgroundColor, css(code).padding], ['pre-wrap', 'transparent', '0px']);
});

test('a Gemini answer nested in <model-response> is printed as one response card', () => {
  const tab = openTab({ url: 'https://gemini.google.com/app/1', body: `
    <user-query><p>What is WAL?</p></user-query>
    <model-response><message-content><p>WAL is a journaling mode.</p></message-content></model-response>` });
  tab.studio.activate({}, true);
  assert.deepEqual(tab.texts('.cp-qa-badge'), ['PROMPT #1 · You', 'RESPONSE #2 · Gemini']);
});

test('the toolbar toggles low-ink and images and steps the font size within 10–17 pt', () => {
  const tab = openTab();
  tab.studio.activate({ fontSize: 16 }, false);

  tab.button('Eco Low-Ink').click();
  assert.equal(tab.button('Eco Low-Ink').textContent, 'Eco Low-Ink: OFF');
  assert.equal(tab.button('Eco Low-Ink').className, 'cp-tb-btn');
  tab.button('Images').click();
  assert.equal(tab.button('Images').textContent, 'Images: Hidden');
  assert.equal(tab.button('Images').className, 'cp-tb-btn cp-tb-active');
  assert.equal(tab.overlay().className, 'cp-theme-standard cp-hide-images');

  for (let i = 0; i < 4; i++) tab.button('A+').click();
  assert.equal(tab.overlay().querySelector('[data-cp-label="fontSize"]').textContent, '17pt');
  for (let i = 0; i < 20; i++) tab.button('A-').click();
  assert.equal(tab.overlay().querySelector('[data-cp-label="fontSize"]').textContent, '10pt');
  assert.match(tab.style(), /--cp-font-size: 10pt;/);
  assert.equal(tab.document.head.querySelectorAll('#cleanprint-studio-style').length, 1, 'one stylesheet, updated in place');

  tab.button('Eco Low-Ink').click();
  tab.button('Images').click();
  assert.equal(tab.overlay().className, 'cp-theme-standard cp-low-ink');
});

test('print page rules follow the theme and the header/footer option', () => {
  const tab = openTab();
  const pageRule = () => tab.style().split('\n')[0];
  const sheetPadding = () => /padding: (.*) !important;\n {2}\}\n {2}#cleanprint-studio-root \.cp-link/.exec(tab.style())[1];

  tab.studio.activate({}, true);
  assert.equal(pageRule(), '@page { margin: 14mm 15mm; }');
  assert.equal(sheetPadding(), '0');
  tab.studio.updateSettings({ theme: 'booklet-2up' }, true);
  assert.equal(pageRule(), '@page { size: landscape; margin: 10mm; }');
  tab.studio.updateSettings({ theme: 'booklet-2up', removeHeaderFooter: true }, true);
  assert.equal(pageRule(), '@page { size: landscape; margin: 0mm; }');
  tab.studio.updateSettings({ theme: 'academic-serif', removeHeaderFooter: true }, true);
  assert.equal(pageRule(), '@page { margin: 0mm; }');
  assert.equal(sheetPadding(), '14mm 15mm');
  assert.equal(tab.overlay().className, 'cp-theme-academic-serif cp-low-ink');
  tab.studio.updateSettings({ theme: '' }, true);
  assert.equal(tab.overlay().className, 'cp-theme-standard cp-low-ink', 'a blank theme falls back to the standard look');
});

test('Print prints the page; Exit Reader restores it and the scroll position', () => {
  const tab = openTab();
  Object.defineProperty(tab.window, 'scrollY', { value: 640, configurable: true });
  tab.studio.activate({}, false);

  tab.button('Print').click();
  assert.deepEqual(tab.printed, ['print']);

  tab.button('Exit Reader').click();
  assert.equal(tab.overlay(), null);
  assert.equal(tab.style(), undefined);
  assert.equal(tab.document.documentElement.classList.contains('cleanprint-studio-active'), false);
  assert.deepEqual(tab.scrolls, [[0, 0], [0, 640]]);
  assert.equal(tab.studio.getStatus().active, false);
});

test('Escape closes an open reader and does nothing otherwise', () => {
  const tab = openTab();
  const press = (key) => tab.document.dispatchEvent(new tab.window.KeyboardEvent('keydown', { key }));

  press('Escape');
  assert.deepEqual(tab.scrolls, []);
  tab.studio.activate({}, false);
  press('Enter');
  assert.notEqual(tab.overlay(), null);
  press('Escape');
  assert.equal(tab.overlay(), null);
  assert.deepEqual(tab.scrolls, [[0, 0], [0, 0]]);
});

test('+ Queue asks free users to unlock and sends Pro clips to the extension', async () => {
  const free = openTab({ chrome: createExtensionApi() });
  free.studio.activate({}, false);
  free.button('+ Queue (Pro)').click();
  assert.equal(free.feedback(), 'Unlock Pro in toolbar icon');
  assert.deepEqual(callsTo(free.window.chrome, 'runtime.sendMessage'), []);

  const api = createExtensionApi();
  api.runtime.messageHandler = () => ({ ok: true, count: 3 });
  const pro = openTab({ chrome: api });
  pro.studio.activate({}, true);
  pro.button('+ Queue PDF').click();
  await flush();
  assert.equal(pro.feedback(), 'Queued (3)');
  const [[msg]] = callsTo(api, 'runtime.sendMessage');
  assert.equal(msg.type, 'APPEND_CLIP_FROM_PAGE');
  assert.equal(msg.clip.title, 'Field Notes on Vector PDFs');
  assert.equal(msg.clip.blocks.length, 3);

  for (const answer of [{ ok: false, reason: 'pro_required' }, undefined]) {
    api.runtime.messageHandler = () => answer;
    pro.overlay().querySelector('.cp-tb-feedback').textContent = '';
    pro.button('+ Queue PDF').click();
    await flush();
    assert.equal(pro.feedback(), '', 'a refused clip shows no success message');
  }

  api.runtime.messageHandler = () => ({ ok: false, reason: 'queue_full', count: 40 });
  pro.button('+ Queue PDF').click();
  await flush();
  assert.equal(pro.feedback(), 'Queue full (40): remove one in Queue & TOC', 'a full queue says so (#39)');
  pro.studio.activate({ lang: 'zh' }, true);
  pro.button('+ 加入打印队列').click();
  await flush();
  assert.equal(pro.feedback(), '队列已满（40 条），请先在合并打印台移除一条');

  api.runtime.messageHandler = () => ({ ok: false, reason: 'not_saved', count: 4 });
  pro.button('+ 加入打印队列').click();
  await flush();
  assert.equal(pro.feedback(), '没有保存：队列空间已满，请先打印或移除一条剪藏');
  pro.studio.activate({ lang: 'en' }, true);
  pro.button('+ Queue PDF').click();
  await flush();
  assert.equal(pro.feedback(), 'Not saved: the queue is out of space. Print or remove a clip first', 'a full storage says so (#54)');
});

test('+ Queue does nothing for Pro users when there is no extension messaging', () => {
  for (const chrome of [undefined, { runtime: { id: 'x' } }]) {
    const tab = openTab({ chrome });
    tab.studio.activate({}, true);
    tab.button('+ Queue PDF').click();
    assert.equal(tab.feedback(), '');
  }
});

test("Firefox's browser.* messaging is used when present", async () => {
  const api = createExtensionApi({ style: 'promise' });
  api.runtime.messageHandler = () => ({ ok: true, count: 1 });
  const tab = openTab({ beforeLoad: (page) => { page.window.browser = api; } });
  tab.studio.activate({}, true);
  tab.button('+ Queue PDF').click();
  await flush();
  assert.equal(tab.feedback(), 'Queued (1)');
});

test('Export .md downloads the page as Markdown named after its title', async () => {
  const tab = openTab({ url: 'https://chatgpt.com/c/42', body: CHATGPT, title: 'SQLite WAL: 打印 & Export!' });
  tab.studio.activate({}, false);
  tab.button('Export .md').click();

  assert.equal(tab.feedback(), 'Saved .md!');
  assert.equal(tab.downloads.length, 1);
  const [download] = tab.downloads;
  assert.equal(download.download, 'sqlite-wal-打印-export.md');
  assert.equal(download.attached, true);
  assert.equal(tab.document.querySelector('a[download]'), null, 'the temporary link is removed');

  const { blob, revoked } = tab.blobs.get(download.href);
  assert.equal(revoked, false);
  assert.equal(blob.type, 'text/markdown;charset=utf-8');
  const md = await blob.text();
  assert.match(md, /^---\ntitle: "SQLite WAL: 打印 & Export!"\nsource: "https:\/\/chatgpt.com\/c\/42"\nplatform: "ChatGPT"\n/);
  assert.match(md, /## Prompt #1 \(You\)\n\nHow do I enable WAL mode in SQLite\?/);
  assert.match(md, /## Response #2 \(ChatGPT\)\n\nRun this once per database:\n\n```sql\nPRAGMA journal_mode = WAL;\n```/);

  assert.deepEqual(tab.runTimers(), [1500]);
  assert.equal(tab.blobs.get(download.href).revoked, true);
});

test('a typed prompt keeps its line breaks and indents in the reader, .md and .docx (#53)', async () => {
  const lines = ['Fix this:', '', 'def add(a):', '    if a:', '        return a', '- keep the name'];
  const answer = '<div data-message-author-role="assistant"><p>An ordinary\n  paragraph stays\n  one line.</p></div>';
  const read = async (style, prompt) => {
    const tab = openTab({ url: 'https://chatgpt.com/c/42', title: 'Fix', body: `<div data-message-author-role="user"><div style="white-space: ${style}">${prompt}</div></div>${answer}` });
    tab.studio.activate({}, false);
    const [shown, ordinary] = [...tab.overlay().querySelectorAll('.cp-para')].map((p) => p.innerHTML.replace(/<span class="cp-indent">( +)<\/span>/g, '$1').split('<br>'));
    tab.button('Export .md').click();
    tab.button('Export .docx').click();
    const [md, docx] = tab.downloads.map((d) => tab.blobs.get(d.href).blob);
    const word = readDocx(new Uint8Array(await docx.arrayBuffer())).text('Normal');
    return { shown, ordinary, md: await md.text(), word };
  };

  for (const [style, prompt] of [['pre-wrap', lines.join('\n')], ['break-spaces', lines.join('\n').replace(/ {4}/g, '\t')]]) {
    const out = await read(style, prompt);
    assert.deepEqual(out.shown, lines);
    assert.equal(out.ordinary.length, 1);
    assert.ok(out.md.includes(`(You)\n\n${lines.join('  \n')}\n\n## Response`), out.md);
    assert.ok(out.md.includes('An ordinary paragraph stays one line.'));
    assert.ok(out.word.includes(lines.join('\n')), JSON.stringify(out.word));
    assert.ok(out.word.includes('An ordinary paragraph stays one line.'));
  }
  assert.deepEqual((await read('pre-line', 'One\n    two')).shown, ['One', 'two'], 'pre-line keeps breaks, not indents');
});

test('pages without a usable title export as cleanprint-export.md', async () => {
  for (const [body, title] of [['<h1>???</h1><p>Body text long enough to read.</p>', 'x'], ['<h1> </h1><p>Body text long enough to read.</p>', '']]) {
    const tab = openTab({ body, title });
    tab.studio.activate({}, false);
    tab.button('Export .md').click();
    assert.equal(tab.downloads[0].download, 'cleanprint-export.md');
  }
});

test('an untitled page exports with the default Markdown heading', async () => {
  const tab = openTab({ body: '<h1> </h1><p>Body text long enough to read.</p>', title: '' });
  tab.studio.activate({}, false);
  tab.button('Export .md').click();
  const md = await [...tab.blobs.values()][0].blob.text();
  assert.match(md, /^---\ntitle: "CleanPrint Export"\n/);
  assert.match(md, /\n# CleanPrint Export\n\nBody text long enough to read\.\n$/);
});

test('the reader and the Word file carry the date on the user\'s clock, not the UTC one (#58)', async (t) => {
  const { TZ } = process.env;
  t.after(() => { if (TZ === undefined) delete process.env.TZ; else process.env.TZ = TZ; });
  for (const [zone, now, date] of [
    ['America/Los_Angeles', '2026-12-31T07:11:00Z', '2026-12-30'],
    ['Asia/Shanghai', '2027-01-01T23:30:00Z', '2027-01-02'],
  ]) {
    process.env.TZ = zone;
    const tab = openTab({ now: Date.parse(now) });
    tab.studio.activate({}, true);
    assert.equal(tab.texts('.cp-doc-meta span').at(-1), `Purified: ${date}`);
    tab.button('Export .docx').click();
    const doc = readDocx(new Uint8Array(await tab.blobs.get(tab.downloads[0].href).blob.arrayBuffer()));
    assert.match(doc.text('Subtitle')[0], new RegExp(`Exported ${date} `));
  }
});

test('Export .docx downloads the chat as a Word file named after its title (#24)', async () => {
  const tab = openTab({ url: 'https://chatgpt.com/c/42', body: CHATGPT, title: 'SQLite WAL: 打印 & Export!' });
  tab.studio.activate({}, false);
  tab.button('Export .docx').click();

  assert.equal(tab.feedback(), 'Saved .docx!');
  const [download] = tab.downloads;
  assert.equal(download.download, 'sqlite-wal-打印-export.docx');
  assert.equal(download.attached, true);
  assert.equal(tab.document.querySelector('a[download]'), null, 'the temporary link is removed');
  const { blob } = tab.blobs.get(download.href);
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

  const doc = readDocx(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(doc.text('Title'), ['SQLite WAL: 打印 & Export!']);
  assert.deepEqual(doc.text('Subtitle'), ['ChatGPT · https://chatgpt.com/c/42 · Exported 2026-12-06 · CleanPrint Studio']);
  assert.deepEqual(doc.text('Heading1'), ['Prompt #1 (You)', 'Response #2 (ChatGPT)']);
  assert.deepEqual(doc.text('Code'), ['PRAGMA journal_mode = WAL;']);
  assert.deepEqual(doc.text('Normal'), ['How do I enable WAL mode in SQLite?', 'Run this once per database:', 'WAL lets readers continue while a writer appends.']);
  assert.deepEqual(tab.runTimers(), [1500]);
  assert.equal(tab.blobs.get(download.href).revoked, true);
});

test('the reader, Markdown and Word keep links in headings and table cells (#44)', async () => {
  const body = `<main><div data-message-author-role="assistant"><div class="markdown prose">
    <h3>From <a href="https://ref.example/ledger">the ledger</a></h3>
    <table><tr><th>Folio</th><th><a href=" JavaScript:alert(1)">Ships</a></th></tr>
      <tr><td><strong><a href="/archive/3">A|B</a></strong><br>1871</td><td>12</td></tr></table>
  </div></div></main>`;
  const tab = openTab({ url: 'https://chatgpt.com/c/44', body, title: 'Sources' });
  tab.studio.activate({}, false);
  const links = [...tab.overlay().querySelectorAll('.cp-heading a, .cp-table a')];
  assert.deepEqual(links.map((a) => [a.textContent, a.href]), [
    ['the ledger', 'https://ref.example/ledger'], ['A|B', 'https://chatgpt.com/archive/3'],
  ]);

  tab.button('Export .md').click();
  tab.button('Export .docx').click();
  const md = await tab.blobs.get(tab.downloads[0].href).blob.text();
  assert.ok(md.endsWith([
    '### From [the ledger](https://ref.example/ledger)',
    '',
    '| Folio | Ships |',
    '| --- | --- |',
    '| [A\\|B](https://chatgpt.com/archive/3)<br>1871 | 12 |',
    '',
  ].join('\n')), md);

  const doc = readDocx(new Uint8Array(await tab.blobs.get(tab.downloads[1].href).blob.arrayBuffer()));
  const linked = doc.paragraphs.filter((p) => p.xml.includes('<w:hyperlink'));
  assert.deepEqual(linked.map((p) => [p.style, p.text]), [['Heading3', 'From the ledger'], ['TableText', 'A|B\n1871']]);
  const rels = doc.parts['word/_rels/document.xml.rels'];
  assert.match(rels, /Target="https:\/\/ref.example\/ledger"/);
  assert.match(rels, /Target="https:\/\/chatgpt.com\/archive\/3"/);
});

test('a linked H1 used as the document title keeps its link without repeating the heading (#44)', async () => {
  const tab = openTab({ body: '<article><h1>Read <a href="/ledger">the ledger</a></h1><p>Entries for 1871.</p></article>' });
  tab.studio.activate({}, false);
  assert.equal(tab.overlay().querySelector('.cp-doc-title a')?.href, 'https://blog.example/ledger');
  assert.deepEqual(tab.texts('.cp-heading'), []);

  tab.button('Export .md').click();
  tab.button('Export .docx').click();
  const md = await tab.blobs.get(tab.downloads[0].href).blob.text();
  assert.match(md, /^---\ntitle: "Read the ledger"\n/);
  assert.ok(md.endsWith('\n# Read [the ledger](https://blog.example/ledger)\n\nEntries for 1871.\n'), md);
  const doc = readDocx(new Uint8Array(await tab.blobs.get(tab.downloads[1].href).blob.arrayBuffer()));
  assert.deepEqual(doc.text('Title'), ['Read the ledger']);
  assert.match(doc.paragraphs[0].xml, /<w:hyperlink /);
  assert.match(doc.parts['word/_rels/document.xml.rels'], /Target="https:\/\/blog.example\/ledger"/);
});

test('Export .md keeps images like the reader and Word, in lists too, and drops them when images are hidden (#40)', async () => {
  const body = `<main>
    <div data-message-author-role="user"><div class="whitespace-pre-wrap">Chart the sales.</div></div>
    <div data-message-author-role="assistant"><div class="markdown prose">
      <p>Here is the chart:</p><img src="https://cdn.example/img/chart (v2).png" alt="Sales [Q4] chart" width="400" height="300">
      <ol><li><p>Step one</p><img src="https://cdn.example/step.png" alt="" width="200" height="100"></li><li>Step two <a href="https://cdn.example/full.png"><img src="https://cdn.example/thumb.png" alt="Thumb" width="300" height="200"></a></li></ol>
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="Inline plot" width="400" height="300">
    </div></div>
  </main>`;
  const tab = openTab({ url: 'https://chatgpt.com/c/40', body, title: 'Chart' });
  tab.studio.activate({}, false);
  assert.equal(tab.overlay().querySelectorAll('img.cp-image').length, 4, 'the reader shows all four images');

  tab.button('Export .md').click();
  const md = await tab.blobs.get(tab.downloads[0].href).blob.text();
  assert.ok(md.endsWith([
    '## Response #2 (ChatGPT)',
    '',
    'Here is the chart:',
    '',
    '![Sales \\[Q4\\] chart](https://cdn.example/img/chart%20%28v2%29.png)',
    '',
    '1. Step one',
    '',
    '   ![](https://cdn.example/step.png)',
    '2. Step two',
    '',
    '   ![Thumb](https://cdn.example/thumb.png)',
    '',
    '[Image: Inline plot]',
    '',
  ].join('\n')), md);
  assert.doesNotMatch(md, /data:image/);
  tab.button('Export .docx').click();
  const doc = readDocx(new Uint8Array(await tab.blobs.get(tab.downloads[1].href).blob.arrayBuffer()));
  assert.deepEqual(doc.text('Caption'), ['[Image: Sales [Q4] chart] https://cdn.example/img/chart%20(v2).png', '[Image] https://cdn.example/step.png', '[Image: Thumb] https://cdn.example/thumb.png', '[Image: Inline plot]']);

  tab.button('Images').click();
  tab.button('Export .md').click();
  const hidden = await tab.blobs.get(tab.downloads[2].href).blob.text();
  assert.doesNotMatch(hidden, /Image|!\[|cdn\.example/);
  assert.match(hidden, /Here is the chart:\n\n1\. Step one\n2\. Step two\n$/);
});

test('steps keep their nested list and code in the reader, Markdown and Word, like the code outside the list (#32)', async () => {
  const tab = openTab({ url: 'https://chatgpt.com/c/32', body: NESTED_LIST_CHAT, title: 'Steps' });
  tab.studio.activate({}, false);
  const answer = tab.overlay().querySelector('.cp-qa-assistant .cp-qa-body');
  const steps = answer.querySelector(':scope > ol.cp-list');
  assert.equal(steps.getAttribute('start'), '4');
  assert.deepEqual([...steps.children].map((li) => li.firstChild.textContent), ['Prep:', 'Run this script', 'Finish']);
  assert.deepEqual([...steps.children[0].querySelectorAll(':scope > ul.cp-list > li')].map((li) => li.textContent), ['Open', 'Choose the folder']);
  const code = 'if ready:\n    print(1)\nprint(2)';
  assert.equal(steps.children[1].querySelector(':scope > .cp-code-block code').textContent, code);
  assert.deepEqual([...answer.querySelectorAll('.cp-code-block code')].map((c) => c.textContent), [code, code]);
  assert.equal(answer.textContent.split('Choose the folder').length, 2, 'nested text appears once');

  tab.button('Export .md').click();
  tab.button('Export .docx').click();
  const md = await tab.blobs.get(tab.downloads[0].href).blob.text();
  assert.ok(md.endsWith([
    '## Response #2 (ChatGPT)',
    '',
    '4. Prep:',
    '   - Open',
    '   - Choose the folder',
    '5. Run this script',
    '   ```python',
    '   if ready:',
    '       print(1)',
    '   print(2)',
    '   ```',
    '6. Finish',
    '',
    'Outside list:',
    '',
    '```python',
    code,
    '```',
    '',
  ].join('\n')), md);

  const doc = readDocx(new Uint8Array(await tab.blobs.get(tab.downloads[1].href).blob.arrayBuffer()));
  const ilvl = (p) => /<w:ilvl w:val="(\d)"\/>/.exec(p.xml)?.[1];
  assert.deepEqual(doc.paragraphs.slice(5).map((p) => [p.style, p.text, ilvl(p)]), [
    ['ListParagraph', 'Prep:', '0'],
    ['ListParagraph', 'Open', '1'],
    ['ListParagraph', 'Choose the folder', '1'],
    ['ListParagraph', 'Run this script', '0'],
    ['Code', code, undefined],
    ['ListParagraph', 'Finish', '0'],
    ['Normal', 'Outside list:', undefined],
    ['Code', code, undefined],
  ]);
  assert.match(doc.paragraphs[9].xml, /<w:ind w:left="840" w:right="120"\/>/, "the step's code sits under its text");
  assert.doesNotMatch(doc.paragraphs[12].xml, /<w:ind /, 'the code outside the list keeps the Code style indent');
  assert.match(doc.parts['word/numbering.xml'], /<w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"\/><\/w:lvlOverride>/);
});

test('Export .docx keeps formulas as LaTeX and names untitled pages cleanprint-export', async () => {
  const chat = openTab({ url: 'https://chatgpt.com/c/7', body: MATH_CHAT });
  chat.studio.activate({}, false);
  chat.button('Export .docx').click();
  const math = readDocx(new Uint8Array(await chat.blobs.get(chat.downloads[0].href).blob.arrayBuffer()));
  assert.ok(math.text('Code').includes('$$\n\\sum_{i=1}^{n} i\n$$'));
  assert.ok(math.text('TableText').includes('$x^2$'));

  const untitled = openTab({ body: '<h1> </h1><p>Body text long enough to read.</p>', title: '' });
  untitled.studio.activate({}, false);
  untitled.button('Export .docx').click();
  assert.equal(untitled.downloads[0].download, 'cleanprint-export.docx');
  const doc = readDocx(new Uint8Array(await untitled.blobs.get(untitled.downloads[0].href).blob.arrayBuffer()));
  assert.deepEqual(doc.text('Title'), ['CleanPrint Export']);
});

test('updateSettings restyles an open reader and is harmless otherwise', () => {
  const tab = openTab();
  const closed = plain(tab.studio.updateSettings({ lowInk: false, fontSize: 11 }, false));
  assert.equal(closed.active, false);
  assert.equal(closed.inkSavedPct, 28);
  assert.equal(tab.overlay(), null);

  tab.studio.activate({}, false);
  tab.studio.updateSettings({ hideImages: true }, false);
  assert.equal(tab.overlay().className, 'cp-theme-standard cp-low-ink cp-hide-images');

  tab.overlay().remove();
  assert.equal(plain(tab.studio.updateSettings({}, false)).active, true, 'the page removed the overlay: nothing to restyle');
});

test('toggle opens and closes the reader; triggerPrint prints after a short delay', () => {
  const tab = openTab();
  assert.equal(tab.studio.toggle({}, false).active, true);
  assert.equal(tab.studio.toggle({}, false).active, false);

  assert.equal(tab.studio.triggerPrint({ lowInk: false }, false).active, true);
  assert.equal(tab.overlay().className, 'cp-theme-standard');
  assert.equal(tab.studio.triggerPrint({ lowInk: true }, false).active, true, 'an open reader is reused');
  assert.equal(tab.overlay().className, 'cp-theme-standard cp-low-ink');
  assert.equal(tab.document.querySelectorAll('#cleanprint-studio-root').length, 1);
  assert.deepEqual(tab.runTimers(), [90, 90]);
  assert.deepEqual(tab.printed, ['print', 'print']);
});

test('activating again re-renders in place and keeps the original scroll position', () => {
  const tab = openTab();
  Object.defineProperty(tab.window, 'scrollY', { value: 300, configurable: true });
  tab.studio.activate({}, false);
  Object.defineProperty(tab.window, 'scrollY', { value: 0, configurable: true });
  tab.studio.activate({ hideImages: true }, false);

  assert.equal(tab.document.querySelectorAll('#cleanprint-studio-root').length, 1);
  tab.studio.deactivate();
  assert.deepEqual(tab.scrolls.at(-1), [0, 300]);
});

test('clipping while the reader is open never copies the reader itself', () => {
  const tab = openTab({ body: '<span>Loose text on a page with no article container.</span>' });
  tab.studio.activate({}, true);
  const { clip } = plain(tab.studio.extractClip(true));
  assert.deepEqual(clip.blocks.map((b) => b.text), ['Loose text on a page with no article container.']);

  const short = openTab({ body: '<div>Press reset.</div><div>Wait 3 s.</div>' });
  short.studio.activate({}, true);
  assert.deepEqual(plain(short.studio.extractClip(true)).clip.blocks.map((b) => b.text), ['Press reset.', 'Wait 3 s.']);
});

test('getStatus estimates the page before the reader opens and reports the parse after', () => {
  const tab = openTab();
  const before = plain(tab.studio.getStatus());
  assert.deepEqual(
    { active: before.active, pageType: before.pageType, platform: before.platform, clutterRemoved: before.clutterRemoved, wordCount: before.wordCount, estPages: before.estPages },
    { active: false, pageType: 'article', platform: 'Web Article', clutterRemoved: 4, wordCount: 80, estPages: 1 },
  );

  const long = openTab({ body: `<article>${'<p>word </p>'.repeat(2000)}</article>` });
  assert.equal(long.studio.getStatus().wordCount, Math.round(long.document.body.innerText.length / 6));

  const after = plain(tab.studio.activate({}, false));
  assert.equal(after.wordCount, tab.studio.extractClip(true).clip.wordCount);
});

test('a chat read only in part says so in the popup status and above the sheet, never in print (#49)', () => {
  const url = 'https://claude.ai/chat/1';
  const oneSided = [
    '<div data-testid="user-message">Where is my answer?</div>',
    '<div class="font-claude-response"><p>An answer without its prompt.</p></div>',
    `<article>${'<p>Chat text in markup CleanPrint does not know.</p>'.repeat(4)}</article>`,
  ];
  for (const body of oneSided) {
    const tab = openTab({ url, body });
    assert.equal(tab.studio.getStatus().incomplete, true, 'known before the reader opens');
    tab.studio.activate({ lang: 'zh' }, false);
    assert.equal(tab.studio.getStatus().incomplete, true);
    assert.deepEqual(tab.texts('.cp-notice'), ['这段对话有一部分没能读取，保存或打印前请和原网页核对。']);
    tab.studio.updateSettings({ lang: 'en' }, false);
    assert.deepEqual(tab.texts('.cp-notice'), ['Part of this conversation could not be read. Compare it with the page before you save or print it.']);
    assert.match(tab.style().slice(tab.style().indexOf('@media print')), /\.cp-notice \{ display: none !important; \}/);
  }

  for (const complete of [openTab({ url: CURRENT_CHATS.ChatGPT.url, body: CURRENT_CHATS.ChatGPT.body }), openTab()]) {
    complete.studio.activate({}, false);
    assert.equal(complete.studio.getStatus().incomplete, false);
    assert.deepEqual(complete.texts('.cp-notice'), []);
  }
});

test('getStatus works on a page without <body> and outside any page', () => {
  const tab = openTab({ url: 'https://img.example/logo.svg' });
  tab.document.documentElement.removeChild(tab.document.body);
  assert.equal(tab.studio.getStatus().wordCount, 80);

  const realm = createRealm();
  runScript('purifier.js', realm);
  assert.deepEqual(plain(realm.__CleanPrintStudio.getStatus()), {
    active: false, pageType: 'article', platform: 'Headless', clutterRemoved: 0, wordCount: 0, estPages: 1,
  });
});

test('browsers that reject case-insensitive selectors still get a clutter estimate', () => {
  const tab = openTab({
    beforeLoad: (page) => {
      const original = page.document.querySelectorAll.bind(page.document);
      page.document.querySelectorAll = (selector) => {
        if (/ i\]/.test(selector)) throw new page.window.DOMException('not a valid selector', 'SyntaxError');
        return original(selector);
      };
    },
  });
  assert.equal(tab.studio.getStatus().clutterRemoved, 4);
});

test('injecting the purifier twice keeps the first copy; an older copy is replaced', () => {
  const tab = openTab();
  const first = tab.window.__CleanPrintStudio;
  tab.load('purifier.js');
  assert.equal(tab.window.__CleanPrintStudio, first);

  const old = openTab({ beforeLoad: (page) => { page.window.__CleanPrintStudio = { version: '1.0.0' }; } });
  assert.equal(old.window.__CleanPrintStudio.version, '1.1.0');
});

test('every finished print and export is counted for the rating ask, whatever storage does (#35)', async () => {
  const EXPORTS = 'cleanprint_exports_v1';
  const exportAll = async (tab) => {
    tab.studio.activate({}, false);
    for (const label of ['Print', 'Export .md', 'Export .docx']) {
      tab.button(label).click();
      await flush();
    }
    tab.studio.triggerPrint({}, false);
    tab.runTimers();
    await flush();
    assert.deepEqual(tab.printed, ['print', 'print'], 'the exports themselves always happen');
    assert.equal(tab.downloads.length, 2);
  };

  for (const style of ['callback', 'promise']) {
    const api = createExtensionApi({ storage: { [EXPORTS]: 2 }, style });
    await exportAll(openTab({ chrome: api }));
    assert.equal(api.data[EXPORTS], 6, style);
  }
  const corrupt = createExtensionApi({ storage: { [EXPORTS]: 'many' } });
  const tab = openTab({ chrome: corrupt });
  tab.studio.activate({}, false);
  tab.button('Print').click();
  await flush();
  assert.equal(corrupt.data[EXPORTS], 1, 'a corrupted count starts again');

  // Read twice (callback and promise) but written once; failed or refused writes stay quiet.
  const sets = [];
  const both = { runtime: { id: 'x' }, storage: { local: {
    get: (keys, callback) => { callback({ [EXPORTS]: 4 }); return Promise.resolve({ [EXPORTS]: 4 }); },
    set: (patch) => { sets.push(patch); return Promise.reject(new Error('quota')); },
  } } };
  const twice = openTab({ chrome: both });
  twice.studio.activate({}, false);
  twice.button('Print').click();
  await flush();
  assert.deepEqual(sets.map(plain), [{ [EXPORTS]: 5 }]);

  for (const [read, write] of [['throw', 'callback'], ['reject', 'callback'], ['callback', 'throw']]) {
    const api = createExtensionApi({ style: read });
    api.storage.local.writeStyle = write;
    await exportAll(openTab({ chrome: api }));
    assert.equal(api.data[EXPORTS], undefined, `${read}/${write}`);
  }
  await exportAll(openTab());
});
