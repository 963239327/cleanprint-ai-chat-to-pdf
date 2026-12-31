// purifier.js, part 1: what it reads from a page — platform detection, settings, article and AI-chat extraction,
// selections and Markdown. The reader overlay and toolbar are in purifier-reader.test.mjs.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPage, FIXED_NOW, closePages } from './helpers/dom.mjs';
import { plain } from './helpers/extension-api.mjs';
import { ARTICLE, CHATGPT, CURRENT_CHATS, MATH_CHAT } from './helpers/fixtures.mjs';

const pages = [];
afterEach(() => closePages(pages));

/** A browser tab showing `body` at `url`, with purifier.js injected the way the popup injects it. */
function openTab({ url = 'https://blog.example/post', body = '', title, chrome } = {}) {
  const page = createPage({ url, body, title });
  pages.push(page);
  if (chrome) page.window.chrome = chrome;
  page.load('purifier.js');
  return Object.assign(page, { studio: page.window.__CleanPrintStudio });
}

/** What a Pro clip of the tab contains (the parsed page). */
const clipOf = (tab) => plain(tab.studio.extractClip(true));
const blocksOf = (body, opts = {}) => clipOf(openTab({ body, ...opts })).clip.blocks;
const P = (text, runs = [{ kind: 'text', text }]) => ({ type: 'paragraph', text, runs });

test('detectPlatform recognises AI chats by host name or page structure', () => {
  const tab = openTab();
  const { detectPlatform } = tab.studio;
  const doc = (html) => new tab.window.DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const at = (hostname, pathname = '/') => ({ hostname, pathname });
  const cases = [
    [at('chatgpt.com'), null, 'ai-chat', 'ChatGPT'],
    [at('chat.openai.com'), null, 'ai-chat', 'ChatGPT'],
    [at('intranet.example'), doc('<div data-message-author-role="user">hi</div>'), 'ai-chat', 'ChatGPT'],
    [at('claude.ai'), null, 'ai-chat', 'Claude'],
    [at('intranet.example'), doc('<div data-testid="user-message">hi</div>'), 'ai-chat', 'Claude'],
    [at('intranet.example'), doc('<div class="font-claude-message">hi</div>'), 'ai-chat', 'Claude'],
    [at('copilot.microsoft.com'), null, 'ai-chat', 'Copilot'],
    [at('github.com', '/copilot/c/123'), null, 'ai-chat', 'Copilot'],
    [at('intranet.example'), doc('<div data-content="ai-message">hi</div>'), 'ai-chat', 'Copilot'],
    [at('intranet.example'), doc('<div class="copilot-chat-message">hi</div>'), 'ai-chat', 'Copilot'],
    [at('chat.deepseek.com'), null, 'ai-chat', 'DeepSeek'],
    [at('gemini.google.com'), null, 'ai-chat', 'Gemini'],
    [at('intranet.example'), doc('<user-query>hi</user-query>'), 'ai-chat', 'Gemini'],
    [at('www.perplexity.ai'), null, 'ai-chat', 'Perplexity'],
    [at('GitHub.com', '/owner/repo'), null, 'article', 'GitHub Docs / Repo'],
    [at('blog.example'), doc('<div class="markdown-body">doc</div>'), 'article', 'Web Article'],
    [at('blog.example'), doc('<p>plain</p>'), 'article', 'Web Page'],
    [null, null, 'article', 'Web Page'],
    [{}, doc('<p>plain</p>'), 'article', 'Web Page'],
  ];
  for (const [loc, document, pageType, platform] of cases) {
    assert.deepEqual(plain(detectPlatform(loc, document)), { pageType, platform }, JSON.stringify(loc));
  }
});

test('normalizeSettings clamps the font size and keeps Pro options for Pro users only', () => {
  const { normalizeSettings } = openTab().studio;
  const free = (raw) => plain(normalizeSettings(raw, false));

  assert.deepEqual(free(undefined), { lowInk: true, hideImages: false, fontSize: 12, theme: 'standard', removeHeaderFooter: false, lang: 'en' });
  assert.deepEqual(free({ lowInk: 0, hideImages: 'yes', fontSize: '13.3' }), { lowInk: false, hideImages: true, fontSize: 13.5, theme: 'standard', removeHeaderFooter: false, lang: 'en' });
  assert.equal(free({ fontSize: 'big' }).fontSize, 10);
  assert.equal(free({ fontSize: 4 }).fontSize, 10);
  assert.equal(free({ fontSize: 40 }).fontSize, 17);
  assert.deepEqual(free({ theme: 'booklet-2up', removeHeaderFooter: true }), { lowInk: true, hideImages: false, fontSize: 12, theme: 'standard', removeHeaderFooter: false, lang: 'en' });
  assert.equal(free({ lang: 'zh' }).lang, 'zh');
  assert.equal(free({ lang: 'fr' }).lang, 'en', 'unknown languages fall back to English');
  assert.equal(free({ theme: 'my-custom' }).theme, 'my-custom', 'only the four Pro themes are locked');

  const pro = plain(normalizeSettings({ theme: 'booklet-2up', removeHeaderFooter: 1 }, true));
  assert.equal(pro.theme, 'booklet-2up');
  assert.equal(pro.removeHeaderFooter, true);
});

test('an article page is reduced to its readable content', () => {
  const { ok, fromSelection, clip } = clipOf(openTab({ body: ARTICLE }));
  assert.equal(ok, true);
  assert.equal(fromSelection, false);
  assert.equal(clip.id, `clip_${FIXED_NOW}_4fzzz`);
  assert.equal(clip.clippedAt, '2026-12-06T12:30:00.000Z');
  assert.deepEqual(
    { title: clip.title, url: clip.url, domain: clip.domain, pageType: clip.pageType, platform: clip.platform, estPages: clip.estPages },
    { title: 'Field Notes on Vector PDFs', url: 'https://blog.example/post', domain: 'blog.example', pageType: 'article', platform: 'Web Article', estPages: 1 },
  );
  assert.deepEqual(clip.blocks.map((b) => b.type), ['paragraph', 'paragraph', 'paragraph'], 'nav, banner, sidebar and the repeated H1 are dropped');
  assert.equal(clip.wordCount, clip.blocks.reduce((n, b) => n + b.text.split(' ').length, 0));
});

test('inline formatting and links survive inside paragraphs', () => {
  const [para] = blocksOf(`<article><p>Use <code>npm ci</code>, <strong>never</strong> <b>skip</b> <em>tests</em> <i>ever</i>;
    see <a href="/docs">the docs</a>, <a href="javascript:alert(1)">this</a>, <a>anchor</a>, <a href="http://exa mple.com/">bad link</a>.<br>Next
    <span>nested <em>words</em></span><span> </span><!-- note --><svg><text>icon</text></svg>
    ${'filler '.repeat(30)}</p></article>`);
  const runs = para.runs.filter((r) => r.kind !== 'text' || r.text.trim());
  assert.deepEqual(runs, [
    { kind: 'text', text: 'Use ' },
    { kind: 'code', text: 'npm ci' },
    { kind: 'text', text: ', ' },
    { kind: 'strong', text: 'never' },
    { kind: 'strong', text: 'skip' },
    { kind: 'em', text: 'tests' },
    { kind: 'em', text: 'ever' },
    { kind: 'text', text: ';\n    see ' },
    { kind: 'link', text: 'the docs', href: 'https://blog.example/docs' },
    { kind: 'text', text: ', ' },
    { kind: 'text', text: 'this' },
    { kind: 'text', text: ', ' },
    { kind: 'text', text: 'anchor' },
    { kind: 'text', text: ', ' },
    { kind: 'link', text: 'bad link', href: 'http://exa mple.com/' },
    { kind: 'text', text: '.' },
    { kind: 'br' },
    { kind: 'text', text: 'Next\n    ' },
    { kind: 'text', text: 'nested ' },
    { kind: 'em', text: 'words' },
    { kind: 'text', text: `\n    ${'filler '.repeat(30)}` },
  ]);
});

test('code blocks keep their text and detect the language', () => {
  const blocks = blocksOf(`<article>
    <pre><code class="language-Python">print("hi")\n</code></pre>
    <pre class="lang-rust"><code>fn main() {}</code></pre>
    <div>c++ (gcc)</div><pre><code>int main() {}</code></pre>
    <div>Copy code</div><pre><code>echo copy</code></pre>
    <div>a caption that is far too long to be a language</div><pre><code>echo long</code></pre>
    <div></div><pre>plain pre text</pre>
    <pre><code>   </code></pre><pre><code></code></pre>
  </article>`);
  assert.deepEqual(blocks, [
    { type: 'code', lang: 'python', text: 'print("hi")' },
    { type: 'code', lang: 'rust', text: 'fn main() {}' },
    { type: 'code', lang: 'c++', text: 'int main() {}' },
    { type: 'code', lang: 'code', text: 'echo copy' },
    P('a caption that is far too long to be a language'),
    { type: 'code', lang: 'code', text: 'echo long' },
    { type: 'code', lang: 'code', text: 'plain pre text' },
  ], 'short label divs are not paragraphs; empty <pre> blocks are dropped');
});

test('tables, quotes, lists, headings, rules and images are extracted', () => {
  const blocks = blocksOf(`<article>
    <h2>Results   overview</h2><h3> </h3><h5>Deep detail</h5>
    <table><tr><th>Mode</th><th>Readers</th></tr><tr><td>WAL</td><td>Non   blocking</td></tr><tr><td> </td><td></td></tr></table>
    <table><tr><td></td></tr></table>
    <blockquote>Quoted <em>words</em></blockquote><blockquote> </blockquote><blockquote></blockquote><p></p>
    <ul><li>First <strong>point</strong></li><li> </li><div>not an item</div></ul>
    <ol><li>Step one</li></ol><ul><li></li></ul>
    <hr>
    <img src="chart.png" width="640" height="480" alt=" Sales chart ">
    <img src="nosize.png">
    <img src="icon.png" width="16" height="16"><img src="strip.png" width="300" height="20">
    <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><img alt="no source">
    <p>A photo inside a paragraph: <img src="inline.jpg" width="200" height="100" alt=""></p>
  </article>`);
  assert.deepEqual(blocks, [
    { type: 'heading', level: 2, text: 'Results overview' },
    { type: 'heading', level: 5, text: 'Deep detail' },
    { type: 'table', rows: [{ header: true, cells: ['Mode', 'Readers'] }, { header: false, cells: ['WAL', 'Non blocking'] }] },
    { type: 'quote', text: 'Quoted words', runs: [{ kind: 'text', text: 'Quoted ' }, { kind: 'em', text: 'words' }] },
    { type: 'list', ordered: false, items: [{ text: 'First point', runs: [{ kind: 'text', text: 'First ' }, { kind: 'strong', text: 'point' }], blocks: [P('not an item')] }] },
    { type: 'list', ordered: true, items: [{ text: 'Step one', runs: [{ kind: 'text', text: 'Step one' }] }] },
    { type: 'hr' },
    { type: 'image', src: 'https://blog.example/chart.png', alt: 'Sales chart' },
    { type: 'image', src: 'https://blog.example/nosize.png', alt: '' },
    P('A photo inside a paragraph:', [{ kind: 'text', text: 'A photo inside a paragraph: ' }]),
    { type: 'image', src: 'https://blog.example/inline.jpg', alt: '' },
  ]);
});

test('images inside <figure> and <picture> are kept; a figcaption becomes the caption', () => {
  const blocks = blocksOf(`<article>
    <p>${'Some article text that is long enough to be picked as the main content. '.repeat(3)}</p>
    <figure><img src="chart.png" width="640" height="480" alt="Quarterly chart"><figcaption>Figure 1:  quarterly chart</figcaption></figure>
    <picture><source srcset="photo.webp"><img src="photo.jpg" width="640" height="480" alt="Team photo"></picture>
    <figure><a href="/full.png"><img src="linked.png"></a><figcaption> </figcaption></figure>
    <img src="direct.png" width="640" height="480" alt="Direct image">
  </article>`);
  assert.deepEqual(blocks.slice(1), [
    { type: 'image', src: 'https://blog.example/chart.png', alt: 'Figure 1: quarterly chart' },
    { type: 'image', src: 'https://blog.example/photo.jpg', alt: 'Team photo' },
    { type: 'image', src: 'https://blog.example/linked.png', alt: '' },
    { type: 'image', src: 'https://blog.example/direct.png', alt: 'Direct image' },
  ]);
});

test('figures without a usable image are read as before', () => {
  const blocks = blocksOf(`<article>
    <p>${'Some article text that is long enough to be picked as the main content. '.repeat(3)}</p>
    <figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><figcaption>A caption long enough to stay as its own paragraph</figcaption></figure>
    <figure><blockquote>Quoted words</blockquote><figcaption>Someone</figcaption></figure>
  </article>`);
  assert.deepEqual(blocks.slice(1), [
    P('A caption long enough to stay as its own paragraph'),
    { type: 'quote', text: 'Quoted words', runs: [{ kind: 'text', text: 'Quoted words' }] },
    P('Someone'),
  ]);
});

test('page furniture and hidden content are skipped; wrappers are walked into', () => {
  const blocks = blocksOf(`<article>
    <script>var tracking = true;</script><style>p{}</style><noscript>enable js</noscript><iframe></iframe>
    <svg><text>logo</text></svg><canvas></canvas><form><p>Sign up for our newsletter today please</p></form>
    <div hidden><p>Hidden paragraph text that is long enough</p></div>
    <div aria-hidden="true"><p>Screen-reader hidden paragraph text here</p></div>
    <div class="share-bar"><p>Share this post on every network now</p></div>
    <div id="breadcrumb"><p>Home › Blog › Posts › This post title</p></div>
    <div class="post"><section><p>Nested content survives the walk.</p></section></div>
    <div>A leaf block of text that is long enough to keep.</div>
    <div>too short</div>
    <div><span>Inline only, ${'long enough '.repeat(3)}</span></div>
  </article>`);
  assert.deepEqual(blocks.map((b) => b.text), [
    'Nested content survives the walk.',
    'A leaf block of text that is long enough to keep.',
    'too short',
    `Inline only, ${'long enough '.repeat(3).trim()}`,
  ]);
});

test('a container without block structure falls back to its text, split at blank lines', () => {
  const tab = openTab({ body: 'Short note.\n\n \n\nSecond.' });
  const { clip } = clipOf(tab);
  assert.deepEqual(clip.blocks, [P('Short note.'), P('Second.')]);
});

test('the main content is found by priority selectors, then by text density', () => {
  const long = (word) => `<p>${`${word} `.repeat(40)}</p><p>${`${word} `.repeat(40)}</p>`;
  const firstText = (body) => blocksOf(body)[0].text.split(' ')[0];

  assert.equal(firstText(`<main></main><div class="post-content">${long('priority')}</div>`), 'priority');
  assert.equal(firstText(`<main><p>Too short to count.</p></main><div class="post-content">${long('fallback')}</div>`), 'fallback');
  assert.equal(firstText(`
    <div class="sidebar">${long('noise')}${long('noise')}</div>
    <div><p>One paragraph only ${'x '.repeat(150)}</p></div>
    <div><p>tiny</p><p>tiny</p></div><div><p></p><p></p></div>
    <div><p><a href="#a">${'link '.repeat(60)}</a></p><p>x</p></div>
    <section>${long('dense')}<a href="#top"></a></section>
    <div>${long('weaker').slice(0, 300)}<p>w</p></div>`), 'dense');
});

test('loose text beside blocks and short lines are kept, each once and in order (#52)', () => {
  const filler = `<p>${'Two ordinary paragraphs make the article long enough. '.repeat(4).trim()}</p>`;
  const blocks = blocksOf(`<article>${filler}
    <h2>Steps</h2>
    <div class="steps"><div>Open the lid.</div><div>Remove the old filter.</div><div>Press reset for 3 s.</div></div>
    <div>Loose sentence with <a href="/b">a link</a>, it says <b>never use bleach</b>.<!-- c --><script>track()</script><p>A normal paragraph.</p>Then <span>rinse</span>.<ul><li>Dry</li></ul></div>
    <div>Area: <span class="katex"><math><annotation encoding="application/x-tex">a^2</annotation></math></span>
      <span class="katex-display"><math><annotation encoding="application/x-tex">b^2</annotation></math></span><p>End.</p></div>
    Last words of the article itself.
  </article>`).slice(1);
  assert.deepEqual(blocks.map((b) => b.text ?? b.items[0].text), [
    'Steps', 'Open the lid.', 'Remove the old filter.', 'Press reset for 3 s.',
    'Loose sentence with a link, it says never use bleach.', 'A normal paragraph.', 'Then rinse.', 'Dry',
    'Area: $a^2$', '$$b^2$$', 'End.', 'Last words of the article itself.',
  ]);
  assert.deepEqual(blocks[4].runs.filter((r) => r.kind !== 'text'), [
    { kind: 'link', text: 'a link', href: 'https://blog.example/b' }, { kind: 'strong', text: 'never use bleach' },
  ]);
  assert.deepEqual(blocksOf('<b>Inline only</b>, with <a href="/b">a link</a>')[0].runs.map((r) => r.kind), ['strong', 'text', 'link']);
});

test('an image in a list item, bare or inside a link, stays under its step', () => {
  const img = '<img src="https://blog.example/cap.png" alt="Cap">';
  const [list] = blocksOf(`<ul><li>Turn the cap <a href="/big">${img}</a></li><li>Lift it ${img}</li></ul>`);
  const image = { type: 'image', src: 'https://blog.example/cap.png', alt: 'Cap' };
  assert.deepEqual(list.items.map((i) => [i.text, i.blocks]), [['Turn the cap', [image]], ['Lift it', [image]]]);
});

test('a picture in a plain wrapper, a quote or a table is kept in place; avatars, icons and hidden copies are not (#59)', () => {
  const filler = `<p>${'An ordinary paragraph makes the article long enough. '.repeat(4).trim()}</p>`;
  const img = (name, attrs = '') => `<img src="https://blog.example/${name}.png" alt="${name}" ${attrs}>`;
  const read = (html) => blocksOf(`<article>${filler}${html}</article>`).slice(1).map((b) => (b.type === 'image' ? `[${b.alt}]` : b.text ?? b.type));
  assert.deepEqual(read(`
    <div>${img('A')}</div><div><a href="/b">${img('B')}</a></div>
    <div>Loose words here. <a href="/b">${img('C')}</a><p>Next.</p></div>
    <div>Words beside ${img('D')}</div><blockquote>Quoted ${img('E')}</blockquote>
    <table><tr><td>${img('F')}</td><td>${img('G')}</td></tr></table>`),
  ['[A]', '[B]', 'Loose words here.', '[C]', 'Next.', 'Words beside', '[D]', 'Quoted', '[E]', '[F]', '[G]']);
  assert.deepEqual(read(`
    <div>${img('avatar', 'width="40" height="40"')}</div><div>${img('strip', 'width="300" height="20"')}</div>
    <div><span aria-hidden="true">${img('decor')}</span></div><div><span style="display: none">${img('dark')}</span></div>
    <div>${img('once')}${img('once')}</div>`), ['[once]']);
});

test('a picture in a heading follows the heading text; an icon beside it stays out (#63)', () => {
  const img = (name, attrs = '') => `<img src="https://blog.example/${name}.png" alt="${name}" ${attrs}>`;
  const text = `<p>${'An ordinary paragraph makes the article long enough. '.repeat(4).trim()}</p>`;
  const read = (html) => blocksOf(`<article>${text}${html}</article>`).slice(1).map((b) => (b.type === 'image' ? `[${b.alt}]` : `${b.type} ${b.text}`));
  assert.deepEqual(read(`<h2>${img('A')}</h2><h2>Title ${img('B')}</h2><h3><a href="/c">${img('C')}</a></h3>
    <h2>${img('icon', 'width="24" height="24"')} Setup</h2>`), ['[A]', 'heading Title', '[B]', '[C]', 'heading Setup']);
});

test('the title is not repeated in the body when a picture or a section name stands above the h1 (#64)', () => {
  const text = `<p>${'An ordinary paragraph makes the article long enough. '.repeat(4).trim()}</p>`;
  const read = (html) => {
    const { clip } = clipOf(openTab({ title: 'Site', body: `<article>${html}${text}</article>` }));
    return [clip.title, ...clip.blocks.slice(0, -1).map((b) => (b.type === 'image' ? `[${b.alt}]` : b.text))];
  };
  const picture = '<img src="https://blog.example/a.png" alt="A">';
  assert.deepEqual(read(`<figure>${picture}</figure><p>News</p><h1>My Title</h1>`), ['My Title', '[A]', 'News']);
  assert.deepEqual(read(`<h2>${picture}</h2><h1>My Title</h1>`), ['My Title', '[A]']);
  assert.deepEqual(read('<h2>News</h2><h1>My Title</h1>'), ['My Title', 'News']);
  assert.deepEqual(read('<h1>My Title</h1><p>Intro</p><h1>My Title</h1>'), ['My Title', 'Intro', 'My Title'], 'only the first one is the title');
});

test('a list placed directly inside a list stays under the item before it (#60)', () => {
  const md = (body) => {
    const tab = openTab({ body });
    return tab.studio.serializeParsedToMarkdown(tab.studio.extractClip(true).clip).split('---\n').pop();
  };
  const [list] = blocksOf('<ul><li>One</li><ul><li>Nested item</li><ol><li>Deeper</li></ol></ul><li>Two</li></ul>');
  assert.deepEqual(list.items.map((i) => i.text), ['One', 'Two']);
  assert.equal(list.items[0].blocks[0].items[0].text, 'Nested item');
  assert.equal(list.items[0].blocks[0].items[0].blocks[0].items[0].text, 'Deeper');
  assert.match(md('<ul><li>One</li><ul><li>Nested item</li></ul><li>Two</li></ul>'), /- One\n+ {2}- Nested item\n+- Two/);
  assert.deepEqual(blocksOf('<ol><ol><li>Before</li></ol><li>One</li></ol>').map((b) => b.items.map((i) => i.text)), [['Before'], ['One']],
    'with no item before it, it stands before the list, so the numbers stay right');
  assert.deepEqual(blocksOf('<ul><li>Step<p>Detail</p></li><ul><li>Sub</li></ul></ul>')[0].items[0].blocks.map((b) => b.type), ['paragraph', 'list']);
});

const REPLY = 'This reply is long enough to count as a post of its own in a thread, because it explains what happened. '.repeat(2).trim();
const texts = (blocks) => blocks.map((b) => (b.type === 'heading' ? `# ${b.text}` : b.text ?? b.type));

test('a GitHub or Hacker News thread is read post by post, with authors, and says when replies are not loaded (#55)', () => {
  const post = (author, body) => `<li><div><h3 class="sr-only">x commented</h3><a data-hovercard-type="user"><img alt=""></a><a data-hovercard-type="user">${'long bio '.repeat(9)}</a><a data-testid="avatar-link">${author}</a></div>
    <div><div class="markdown-body"><div class="markdown-body">${body}</div></div></div></li>`;
  const body = `<main><h1>Bug</h1><div><a data-testid="issue-body-header-author">ann</a><div class="markdown-body"><p>It broke.</p></div></div>
    <ul>${post('Bo (bo)', '<p>+1</p>')}${post('Cy (cy)', `<p>${REPLY}</p>`)}</ul>
    <form><div class="markdown-body">Nothing to preview</div></form><div style="display: none"><div class="markdown-body">Old draft</div></div></main>`;
  const tab = openTab({ url: 'https://github.com/o/r/issues/1', body: `<div>${body}</div>` });
  assert.deepEqual(texts(clipOf(tab).clip.blocks), ['# ann', 'It broke.', '# Bo (bo)', '+1', '# Cy (cy)', REPLY]);
  assert.equal(tab.studio.getStatus().incomplete, false);

  const partial = openTab({ url: 'https://github.com/o/r/issues/1', body: `${body}<span data-testid="issue-timeline-load-more-count-load-top">356</span>` });
  assert.equal(partial.studio.getStatus().incomplete, true, 'known before the reader opens');
  partial.studio.activate();
  assert.ok(partial.document.querySelector('.cp-notice'));
  assert.deepEqual(texts(clipOf(partial).clip.blocks), texts(clipOf(tab).clip.blocks), 'the open reader is not a post');

  const comment = (author, text) => `<tr><td><span class="comhead"><a href="user?id=${author}">${author}</a></span><div class="comment"><div class="commtext c00">${text}</div><div class="reply"><p><a>reply</a></p></div></div></td></tr>`;
  assert.deepEqual(texts(blocksOf(`<table class="fatitem"><tr><td><a class="hnuser">asker</a><div class="toptext">How do you do it?</div></td></tr></table>
    <table>${comment('dee', `Lead<p>${REPLY}</p>`)}${comment('eve', 'Agreed.')}</table>`)), ['# asker', 'How do you do it?', '# dee', 'Lead', REPLY, '# eve', 'Agreed.']);
});

test('a Discourse topic says when only some of its posts are in the page (#55)', () => {
  const topic = (scroller) => openTab({ body: `${scroller}${`<div class="topic-post"><article class="boxed onscreen-post"><a class="username">ann</a><p>${REPLY}</p></article></div>`.repeat(2)}` }).studio.getStatus().incomplete;
  assert.equal(topic('<div class="timeline-replies">1 / 1,050</div>'), true);
  assert.equal(topic('<div id="topic-progress">1/2</div>'), false);
});

test('a book whose paragraphs lie straight in the body is read whole, not just its longest box (#55)', () => {
  const chapter = `<p>${REPLY}</p>`;
  assert.deepEqual(texts(blocksOf(`${chapter.repeat(3)}<div><p>${REPLY}</p><p>Yours, etc.</p></div>${chapter}`)), [REPLY, REPLY, REPLY, REPLY, 'Yours, etc.', REPLY]);
});

test('comment lists and article posts are joined; related stories and teaser cards stay out (#55)', () => {
  const two = `<p>${REPLY}</p><p>Second paragraph.</p>`;
  assert.deepEqual(texts(blocksOf(`<div class="c-1">${two}</div><div class="c-2">${two}</div><div class="c-3"><p>Short one.</p></div><div class="foot"><p>${REPLY}</p><p>x</p></div>`)),
    [REPLY, 'Second paragraph.', 'hr', REPLY, 'Second paragraph.', 'hr', 'Short one.']);
  assert.deepEqual(texts(blocksOf(`<main><article class="post a"><b class="username">ann</b><p>${REPLY}</p></article><article class="post b"><p>${REPLY}</p></article><article class="post"><p>ok</p></article></main>`)),
    ['# ann', REPLY, 'hr', REPLY, 'hr', 'ok']);
  const story = `<article><h2>Story</h2>${two}</article>`;
  const only = ['# Story', REPLY, 'Second paragraph.'];
  assert.deepEqual(texts(blocksOf(`<main>${story}${'<article><h3><a href="/n">Next</a></h3><p>Teaser.</p></article>'.repeat(3)}</main>`)), only);
  assert.deepEqual(texts(blocksOf(`<main>${story}${'<article><a href="/n">Next</a><p>Teaser.</p></article>'.repeat(3)}</main>`)), only);
  assert.deepEqual(texts(blocksOf(`<main>${story}${story}</main>`)), only, 'an endless feed of stories');
});

test('short links, buttons, hidden labels and code captions stay out of the article (#52)', () => {
  const filler = `<p>${'An ordinary paragraph makes the article long enough. '.repeat(4).trim()}</p>`;
  const texts = (html) => blocksOf(`<article>${filler}${html}</article>`).slice(1).map((b) => b.text);
  assert.deepEqual(texts(`
    <nav><div>Site menu</div><p>x</p></nav><div><a href="/">Home</a> · <a href="/blog">Blog</a></div><div>—</div>
    <div>Advertisement</div><div><button>Listen</button> <p>Kept.</p></div>
    <div style="display: none"><div>Link copied</div></div><div><span style="display: none">Opens in a new tab</span><p>Kept too.</p></div>`), ['x', 'Kept.', 'Kept too.']);
  assert.deepEqual(texts(`
    <div>Python</div><pre>print(1)</pre>
    <div>Copy</div><section><pre>a = 1</pre></section>
    <div>Output:</div><pre>1</pre>
    <div>Then run this one:</div><pre>b = 2</pre>`), ['print(1)', 'a = 1', 'Output:', '1', 'Then run this one:', 'b = 2']);
});

test('in a chat, loose prompt text keeps its lines and short answer labels stay out (#52)', () => {
  const [prompt, answer] = blocksOf(`<div data-message-author-role="user"><div style="white-space: pre-wrap">Fix:\n  a = 1<pre>log</pre>ok</div></div>
    <div data-message-author-role="assistant"><div>Thought for 3 s<p>Done.</p>This loose sentence belongs to the answer.</div></div>`, { url: 'https://chatgpt.com/c/1' });
  assert.deepEqual(prompt.blocks.map((b) => b.runs?.map((r) => r.text ?? r.kind) ?? b.text), [['Fix:', 'br', '  ', 'a = 1'], 'log', ['ok']]);
  assert.deepEqual(answer.blocks.map((b) => b.text), ['Done.', 'This loose sentence belongs to the answer.']);
});

test('layout tables are read as ordinary blocks, each sentence once; data tables keep their cells (#56)', () => {
  const once = 'Curiosity is the best guide to what is worth working on.';
  const nest = (html) => `<table><tr><td>${html}</td></tr></table>`;
  assert.deepEqual(blocksOf(nest(nest(nest(`<h2>Work</h2>${once}<br><br>See <a href="/n">the notes</a> for more.`)))).map((b) => [b.type, b.text]), [
    ['heading', 'Work'], ['paragraph', `${once}See the notes for more.`],
  ]);
  const data = '<table><tr><th>Part</th><th>Life</th></tr><tr><td>Filter</td><td>90 d</td></tr></table>';
  const rows = [{ header: true, cells: ['Part', 'Life'] }, { header: false, cells: ['Filter', '90 d'] }];
  assert.deepEqual(blocksOf(data), [{ type: 'table', rows }]);
  assert.deepEqual(blocksOf(`<table><tr><td><p>${once}</p></td><td hidden>Skip to the end of this page</td><td>${data}</td></tr></table>`), [P(once), { type: 'table', rows }]);

  const [, answer] = blocksOf(`<div data-message-author-role="user">Show it</div>
    <div data-message-author-role="assistant">${nest('Yes')}<div>Label</div><p>Done.</p></div>`, { url: 'https://chatgpt.com/c/1' });
  assert.deepEqual(answer.blocks.map((b) => b.text), ['Yes', 'Done.']);
});

test('without any usable container the whole body is read', () => {
  const blocks = blocksOf('<span>Just a short line of loose page text here.</span>');
  assert.deepEqual(blocks, [P('Just a short line of loose page text here.')]);
});

test('ChatGPT turns become numbered prompts and responses', () => {
  const tab = openTab({ url: 'https://chatgpt.com/c/42', body: CHATGPT, title: 'SQLite WAL' });
  const { clip } = clipOf(tab);
  assert.equal(clip.platform, 'ChatGPT');
  assert.equal(clip.pageType, 'ai-chat');
  assert.equal(clip.title, 'SQLite WAL');
  assert.deepEqual(clip.blocks.map((b) => [b.type, b.turnIndex, b.role, b.speaker, b.blocks.map((x) => x.type)]), [
    ['qa-turn', 1, 'user', 'You', ['paragraph']],
    ['qa-turn', 2, 'assistant', 'ChatGPT', ['paragraph', 'code', 'paragraph']],
  ]);
  assert.deepEqual(clip.blocks[1].blocks[1], { type: 'code', lang: 'sql', text: 'PRAGMA journal_mode = WAL;' });
});

test('chat turns are found with the Claude, Copilot, DeepSeek and Perplexity markup too', () => {
  const turns = (url, body) => clipOf(openTab({ url, body })).clip.blocks.map((b) => `${b.role}:${b.speaker}:${b.blocks[0].text}`);

  assert.deepEqual(turns('https://claude.ai/chat/1', `
    <div data-testid="user-message">Summarise this paper</div>
    <div class="font-claude-message"><p>It argues that WAL mode wins.</p></div>`), ['user:You:Summarise this paper', 'assistant:Claude:It argues that WAL mode wins.']);

  assert.deepEqual(turns('https://copilot.microsoft.com/chats/1', `
    <div data-content="user-message">What is MV3?</div>
    <div data-content="ai-message">Manifest V3 is the current extension platform.</div>
    <div data-content="ai-message"><svg></svg></div>`), ['user:You:What is MV3?', 'assistant:Copilot:Manifest V3 is the current extension platform.']);

  assert.deepEqual(turns('https://chat.deepseek.com/a/1', `
    <div class="ds-chat-message ds-chat-message--user">Translate hello</div>
    <div class="ds-markdown">你好</div>`), ['user:You:Translate hello', 'assistant:DeepSeek:你好']);

  assert.deepEqual(turns('https://www.perplexity.ai/search/1', `
    <div data-testid="search-query">best vector PDF tools</div>
    <div data-testid="answer-text" class="prose">CleanPrint is one option.</div>`), ['user:You:best vector PDF tools', 'assistant:Perplexity:CleanPrint is one option.']);
});

for (const [name, { url, body, turns }] of Object.entries(CURRENT_CHATS)) {
  test(`every prompt and answer is read, in order: ${name} (#49)`, () => {
    const tab = openTab({ url, body });
    assert.deepEqual(clipOf(tab).clip.blocks.map((b) => [b.role, b.blocks.map((x) => x.text).join('|')]), turns);
    assert.equal(tab.studio.getStatus().incomplete, false);
  });
}

test('a prompt that is only a picture keeps the picture (#49)', () => {
  const [prompt] = blocksOf('<div data-user-message-bubble><img src="https://chatgpt.com/plot.png" alt="Plot"></div><div data-response-body><p>A chart.</p></div>', { url: 'https://chatgpt.com/c/1' });
  assert.deepEqual([prompt.role, prompt.blocks.map((b) => b.type)], ['user', ['image']]);
});

test('older ChatGPT markup (no user/assistant roles with text) is read as alternating conversation-turn articles', () => {
  const { clip } = clipOf(openTab({ url: 'https://chatgpt.com/c/7', body: `
    <div data-message-author-role="system">system prompt</div>
    <div data-message-author-role=""></div>
    <div data-message-author-role="assistant"></div>
    <article data-testid="conversation-turn-1"><p>Question about printing.</p></article>
    <article data-testid="conversation-turn-2"><p>Answer about printing.</p></article>
    <article data-testid="conversation-turn-3"><svg></svg></article>` }));
  assert.deepEqual(clip.blocks.map((b) => [b.role, b.speaker, b.blocks[0].text]), [
    ['user', 'You', 'Question about printing.'],
    ['assistant', 'ChatGPT', 'Answer about printing.'],
  ]);
});

test('an AI-chat page without recognisable turns is read like an article', () => {
  for (const body of [
    `<article data-testid="conversation-turn-1">${'<p>Only one turn here, read as article text.</p>'.repeat(5)}</article>`,
    `<div data-testid="user-message"></div><article>${'<p>Plain article text on a chat host.</p>'.repeat(6)}</article>`,
  ]) {
    const { clip } = clipOf(openTab({ url: 'https://chatgpt.com/share/1', body }));
    assert.equal(clip.pageType, 'ai-chat');
    assert.equal(clip.blocks[0].type, 'paragraph');
  }
});

test('a highlighted selection of 24+ characters is clipped instead of the page', () => {
  const tab = openTab({ body: ARTICLE });
  const paras = tab.document.querySelectorAll('article p');
  const select = (...ranges) => {
    const sel = tab.window.getSelection();
    sel.removeAllRanges();
    for (const r of ranges) sel.addRange(r);
  };
  const range = (node) => {
    const r = tab.document.createRange();
    r.selectNodeContents(node);
    return r;
  };

  select(range(paras[1]));
  const { fromSelection, clip } = clipOf(tab);
  assert.equal(fromSelection, true);
  assert.equal(clip.title, 'Field Notes on Vector PDFs (Selected Excerpt)');
  assert.deepEqual(clip.blocks.map((b) => b.text), [paras[1].textContent]);
  assert.equal(clip.domain, 'blog.example');
  assert.equal(clip.estPages, 1);

  const short = tab.document.createRange();
  short.setStart(paras[0].firstChild, 0);
  short.setEnd(paras[0].firstChild, 10);
  select(short);
  assert.equal(clipOf(tab).fromSelection, false, 'short selections are ignored');

  const img = tab.document.createElement('img');
  tab.document.querySelector('article').appendChild(img);
  const imageOnly = tab.document.createRange();
  imageOnly.selectNode(img);
  select(imageOnly);
  assert.equal(tab.window.getSelection().isCollapsed, false);
  assert.equal(clipOf(tab).fromSelection, false, 'a selection without text is ignored');

  tab.window.getSelection().removeAllRanges();
  assert.equal(clipOf(tab).fromSelection, false);
});

test('pages that offer nothing readable cannot be clipped; clipping needs Pro', () => {
  assert.deepEqual(plain(openTab({ body: ARTICLE }).studio.extractClip(false)), { ok: false, reason: 'pro_required' });
  assert.deepEqual(clipOf(openTab({ body: '<div>   </div>' })), { ok: false, reason: 'no_readable_content' });

  const svgTab = openTab({ url: 'https://img.example/logo.svg' });
  svgTab.document.documentElement.removeChild(svgTab.document.body);
  assert.deepEqual(clipOf(svgTab), { ok: false, reason: 'no_readable_content' }, 'a document without <body>');
});

test('the title comes from the first H1, then the document title', () => {
  const title = (body, docTitle) => clipOf(openTab({ body: `${body}<p>${'Body text for the page. '.repeat(3)}</p>`, title: docTitle })).clip.title;
  assert.equal(title('<h1>  Main   heading </h1>', 'Tab title'), 'Main heading');
  assert.equal(title('', 'Tab   title'), 'Tab title');
  assert.equal(title('', ''), 'Untitled Document');
  assert.equal(title('<h1><svg></svg></h1>', 'Tab title'), 'Tab title');
});

test('a body H1 identical to the title is not repeated, a different one is kept', () => {
  const blocks = (h1s) => blocksOf(`<article>${h1s}<p>${'Some article text here. '.repeat(10)}</p></article>`);
  assert.equal(blocks('<h1>Same Title</h1>')[0].type, 'paragraph');
  assert.deepEqual(blocks('<h1>Same Title</h1><h1>Other</h1>').slice(0, 1), [{ type: 'heading', level: 1, text: 'Other' }]);
  assert.equal(blocksOf(`<div class="post-content"><h2>Sub</h2>${'<p>Text that is long enough to be the main content.</p>'.repeat(5)}</div><h1>Page</h1>`)[0].text, 'Sub');
});

test('the domain drops www. and local files are labelled as local pages', () => {
  assert.equal(clipOf(openTab({ url: 'https://www.example.org/a', body: ARTICLE })).clip.domain, 'example.org');
  assert.equal(clipOf(openTab({ url: 'file:///Users/me/notes.html', body: ARTICLE })).clip.domain, 'local-page');
});

test('list items keep nested blocks in source order, with their own words and the list start (#32)', () => {
  const T = (text) => ({ text, runs: [{ kind: 'text', text }] });
  const blocks = blocksOf(`<article>
    <ol start="0"><li>Setup <strong>first</strong>:<ul><li>a</li></ul>then <em>check</em><div>ok</div> <!-- note --></li>
      <li><pre><code>only code</code></pre></li><li> <p></p> </li><li><p> </p><p>Lead</p><p>Second</p></li>
      <li>Wrapped <x-card><pre><code>inside</code></pre></x-card></li><li><p><img src="pic.png" width="200" height="100"></p><p>After</p></li></ol>
    <ol start="1"><li>One</li></ol><ol start="x"><li>Two</li></ol><ol start="-2"><li>Three</li></ol><ul start="5"><li>Dot</li></ul>
  </article>`);
  assert.deepEqual(blocks, [
    {
      type: 'list', ordered: true, start: 0, items: [
        {
          text: 'Setup first:', runs: [{ kind: 'text', text: 'Setup ' }, { kind: 'strong', text: 'first' }, { kind: 'text', text: ':' }],
          blocks: [
            { type: 'list', ordered: false, items: [T('a')] },
            P('then check', [{ kind: 'text', text: 'then ' }, { kind: 'em', text: 'check' }]),
            P('ok'),
          ],
        },
        { text: '', runs: [], blocks: [{ type: 'code', lang: 'code', text: 'only code' }] },
        { text: 'Lead', runs: [{ kind: 'text', text: 'Lead' }], blocks: [P('Second')] },
        { text: 'Wrapped', runs: [{ kind: 'text', text: 'Wrapped ' }], blocks: [{ type: 'code', lang: 'code', text: 'inside' }] },
        { text: '', runs: [], blocks: [{ type: 'image', src: 'https://blog.example/pic.png', alt: '' }, P('After')] },
      ],
    },
    { type: 'list', ordered: true, items: [T('One')] },
    { type: 'list', ordered: true, items: [T('Two')] },
    { type: 'list', ordered: true, items: [T('Three')] },
    { type: 'list', ordered: false, items: [T('Dot')] },
  ]);
});

test('Markdown keeps citations in paragraphs, list items and quotes beside formulas (#44)', () => {
  const tab = openTab({ body: `<article>
    <p>The <a href="https://example.org/archive/2">Harbour ledger, 1871</a> lists 12 ships.</p>
    <ul><li>See <a href="/archive/3">folio 3</a></li></ul>
    <blockquote><math><mi>x</mi></math> from <a href="http://ref.example/a (b)">source [2]</a><br>Ask <a href="mailto:me@example.org">me</a>.</blockquote>
    <p>Read <a href="javascript:alert(1)">this</a> or <a href="data:text/plain,hi">that</a>.</p>
  </article>` });
  const md = tab.studio.serializeParsedToMarkdown(clipOf(tab).clip);
  assert.ok(md.endsWith([
    'The [Harbour ledger, 1871](https://example.org/archive/2) lists 12 ships.',
    '',
    '- See [folio 3](https://blog.example/archive/3)',
    '',
    '> $x$ from [source \\[2\\]](http://ref.example/a%20%28b%29)  ',
    '> Ask [me](mailto:me@example.org).',
    '',
    'Read this or that.',
    '',
  ].join('\n')), md);
});

test('Markdown keeps inline styles, including spaces at their edges and backticks in code (#44)', () => {
  const tab = openTab({ body: '<p>Use <strong> bold </strong>and <em>italic</em>, then <code>npm ci</code> or <code>`x`</code>.</p>' });
  const md = tab.studio.serializeParsedToMarkdown(clipOf(tab).clip);
  assert.ok(md.endsWith('\nUse **bold** and *italic*, then `npm ci` or `` `x` ``.\n'), md);
});

test('Markdown keeps a link inside every bold or italic tag (#44)', () => {
  const body = ['strong', 'b', 'em', 'i'].map((tag) => `<p><${tag}>See <a href="https://ref.example/${tag}">it</a></${tag}></p>`).join('');
  const tab = openTab({ body: `<article>${body}</article>` });
  const md = tab.studio.serializeParsedToMarkdown(clipOf(tab).clip);
  assert.ok(md.endsWith([
    '**See** [it](https://ref.example/strong)', '', '**See** [it](https://ref.example/b)', '',
    '*See* [it](https://ref.example/em)', '', '*See* [it](https://ref.example/i)', '',
  ].join('\n')), md);
});

test("Markdown indents an item's blocks under its marker and keeps blank code lines empty (#32)", () => {
  const { serializeParsedToMarkdown } = openTab().studio;
  const md = serializeParsedToMarkdown({
    title: 'T',
    blocks: [{
      type: 'list', ordered: true, start: 9, items: [
        { text: '', blocks: [{ type: 'code', lang: 'sh', text: 'a\n\nb' }] },
        { text: 'Sub', blocks: [{ type: 'list', ordered: true, start: 3, items: [{ text: 'c' }] }] },
        { text: 'Para', blocks: [{ type: 'paragraph', text: 'more' }, { type: 'list', ordered: true, items: [{ text: 'd' }] }] },
        { text: 'Tight', blocks: [{ type: 'list', ordered: true, items: [{ text: 'e' }] }] },
        { text: 'Empty', blocks: [] },
      ],
    }],
  });
  assert.ok(md.endsWith([
    '# T',
    '',
    '9. ```sh',
    '   a',
    '',
    '   b',
    '   ```',
    '10. Sub',
    '',
    '    3. c',
    '11. Para',
    '',
    '    more',
    '',
    '    1. d',
    '12. Tight',
    '    1. e',
    '13. Empty',
    '',
  ].join('\n')), md);
});

test('word counts treat each CJK character as a word, and count lists and tables', () => {
  const { clip } = clipOf(openTab({ body: `<article>
    <p>打印网页 four latin words</p>
    <ul><li>alpha beta</li><li>gamma<ol><li>delta epsilon</li></ol></li></ul>
    <table><tr><td>one two</td><td>three</td></tr></table>
    <hr>
  </article>` }));
  assert.equal(clip.wordCount, 4 + 3 + 2 + 3 + 3, 'nested items count once (#32)');
});

test('formulas keep their TeX source in the text and the Markdown instead of garbled MathML (#17)', () => {
  const tab = openTab({ url: 'https://chatgpt.com/c/1', body: MATH_CHAT });
  const clip = plain(tab.studio.extractClip(true)).clip;
  const answer = clip.blocks[1].blocks;
  const tex = (b) => JSON.stringify(b, (k, v) => (k === 'mathml' ? undefined : v));
  assert.deepEqual(answer.map((b) => b.text || b.items?.[0].text || b.rows?.[1].cells.join('|')), [
    'Area of $x^2$',
    'The ratio $\\frac{a}{b}$ is $x^2$ small.',
    '$$\\sum_{i=1}^{n} i$$',
    'Identity:\n$$\\begin{pmatrix}1 & 0 \\\\ 0 & 1\\end{pmatrix}$$\nholds.',
    'Square $x^2$',
    '$x^2$|4',
    '$\\frac{a}{b}$',
  ]);
  assert.deepEqual(JSON.parse(tex(answer[1].runs)), [
    { kind: 'text', text: 'The ratio ' },
    { kind: 'math', text: '$\\frac{a}{b}$', tex: '\\frac{a}{b}', display: false },
    { kind: 'text', text: ' is ' },
    { kind: 'math', text: '$x^2$', tex: 'x^2', display: false },
    { kind: 'strong', text: ' small' },
    { kind: 'text', text: '.' },
  ]);
  assert.deepEqual(JSON.parse(tex(answer[0].runs)), [{ kind: 'text', text: 'Area of ' }, { kind: 'math', text: '$x^2$', tex: 'x^2', display: false }]);
  assert.deepEqual(JSON.parse(tex(answer[5].rows)), [
    { header: true, cells: ['Term', 'Value'] },
    { header: false, cells: ['$x^2$', '4'], runs: [[{ kind: 'math', text: '$x^2$', tex: 'x^2', display: false }], null] },
  ], 'plain rows need no runs');
  assert.equal(answer[2].type, 'math', 'a display formula between paragraphs is a block of its own');
  assert.equal(answer[3].runs[1].display, true);
  assert.deepEqual(answer[1].runs[1].mathml, {
    n: 'math', a: {}, c: [{ n: 'mrow', a: {}, c: [{ n: 'mfrac', a: {}, c: [{ n: 'mi', a: {}, c: ['a'] }, { n: 'mi', a: {}, c: ['b'] }] }] }],
  }, 'the MathML copy is kept without its TeX annotation');

  const md = tab.studio.serializeParsedToMarkdown(clip);
  assert.match(md, /\nThe ratio \$\\frac\{a\}\{b\}\$ is \$x\^2\$ \*\*small\*\*\.\n/);
  assert.match(md, /\n\$\$\n\\sum_\{i=1\}\^\{n\} i\n\$\$\n/);
  assert.match(md, /\nIdentity:\n\$\$\\begin\{pmatrix\}1 & 0 \\\\ 0 & 1\\end\{pmatrix\}\$\$\nholds\.\n/);
  assert.match(md, /\| \$x\^2\$ \| 4 \|/);
  assert.doesNotMatch(md, /x2x\^2|ab\\frac/, 'no formula is written twice');
});

test('formulas from Gemini, MathJax and bare MathML are read; only MathML layout survives the copy (#17)', () => {
  const blocks = blocksOf(`
    <p>Gemini <span class="math-inline" data-math="e^{i\\pi}">eiπ</span> and a TeX-only <span class="math-block" data-math="a+b"><!-- k -->a+b</span> end.</p>
    <p>MathJax <mjx-container class="MathJax" display="true"><mjx-math aria-hidden="true">yy</mjx-math><mjx-assistive-mml><math><mi>y</mi></math></mjx-assistive-mml></mjx-container> done.</p>
    <p>Bare <!-- note --><math alttext="z_0" onclick="alert(1)"><msub href="https://evil.example"><mi mathvariant="bold" style="color:red">z</mi><mn>0</mn></msub><foo><mi>q</mi></foo><maction><mi>m</mi></maction><semantics><annotation-xml>junk</annotation-xml></semantics><semantics></semantics><!-- c --></math> and empty <math></math><span class="katex"></span>.</p>
    <p>Styled <b>bold <math><mi>j</mi></math></b> <i>it <math><mi>k</mi></math></i></p>
    <math display="block"><mi>w</mi></math>
    <span class="katex"></span>`);
  assert.deepEqual(blocks.map((b) => b.text), [
    'Gemini $e^{i\\pi}$ and a TeX-only\n$$a+b$$\nend.',
    'MathJax\n$$y$$\ndone.',
    'Bare $z_0$ and empty .',
    'Styled bold $j$ it $k$',
    '$$w$$',
  ]);
  const [gemini, mathjax, bare, styled, block] = blocks;
  assert.deepEqual(styled.runs.map((r) => `${r.kind}:${r.text}`), ['text:Styled ', 'strong:bold ', 'math:$j$', 'text: ', 'em:it ', 'math:$k$']);
  assert.deepEqual(plain(gemini.runs.filter((r) => r.kind === 'math')), [
    { kind: 'math', text: '$e^{i\\pi}$', tex: 'e^{i\\pi}', display: false, mathml: null },
    { kind: 'math', text: '$$a+b$$', tex: 'a+b', display: true, mathml: null },
  ]);
  assert.equal(mathjax.runs[1].display, true);
  assert.deepEqual(plain(bare.runs[1].mathml), {
    n: 'math', a: {}, c: [
      { n: 'msub', a: {}, c: [{ n: 'mi', a: { mathvariant: 'bold' }, c: ['z'] }, { n: 'mn', a: {}, c: ['0'] }] },
      { n: 'mrow', a: {}, c: [{ n: 'mi', a: {}, c: ['q'] }] },
      { n: 'mi', a: {}, c: ['m'] },
    ],
  }, 'unknown elements become mrow; scripts, links, styles and annotations are dropped');
  assert.equal(block.type, 'math');
  assert.equal(block.tex, 'w');
});

test('the Markdown front matter names the version of the extension that wrote it (#14)', () => {
  const { version } = JSON.parse(readFileSync(new URL('../src/manifest.json', import.meta.url), 'utf8'));
  const generator = (chrome) => openTab({ chrome }).studio.serializeParsedToMarkdown({ title: 'T', blocks: [] }).split('\n').find((l) => l.startsWith('generator:'));
  assert.equal(generator({ runtime: { getManifest: () => ({ version }) } }), `generator: "CleanPrint Studio v${version}"`);
  assert.equal(generator({ runtime: {} }), 'generator: "CleanPrint Studio"');
  assert.equal(generator({ runtime: { getManifest: () => null } }), 'generator: "CleanPrint Studio"');
});

test('serializeParsedToMarkdown writes front matter and every block type', () => {
  const { serializeParsedToMarkdown } = openTab().studio;
  const md = serializeParsedToMarkdown({
    title: 'Notes "quoted"',
    url: 'https://blog.example/post',
    platform: 'ChatGPT',
    blocks: [
      { type: 'qa-turn', turnIndex: 1, role: 'user', speaker: 'You', blocks: [{ type: 'paragraph', text: 'Question?' }] },
      { type: 'qa-turn', turnIndex: 2, role: 'assistant', blocks: undefined },
      { type: 'heading', level: 1, text: 'H1 becomes H2' },
      { type: 'heading', level: 9, text: 'Capped at H6' },
      { type: 'heading', text: 'Default H2' },
      { type: 'code', lang: 'sql', text: 'SELECT 1;' },
      { type: 'code', lang: 'code', text: 'no fence language' },
      { type: 'code', text: 'missing language' },
      { type: 'quote', text: 'line one\nline two' },
      { type: 'quote' },
      { type: 'list', ordered: true, items: [{ text: 'first' }, { text: 'second' }] },
      { type: 'list', items: [{ text: 'bullet' }] },
      { type: 'list' },
      { type: 'table', rows: [{ cells: ['A', 'B|C'] }, { cells: ['1', '2'] }] },
      { type: 'table', rows: [] },
      { type: 'hr' },
      { type: 'image', src: 'x.png' },
      { type: 'image', src: 'blob:https://x/1', alt: ' A\n b ' },
      { type: 'image', src: 'data:image/png;base64,AAAA' },
      { type: 'image' },
    ],
  });
  assert.equal(md, [
    '---',
    'title: "Notes \\"quoted\\""',
    'source: "https://blog.example/post"',
    'platform: "ChatGPT"',
    'exported_at: "2026-12-06T12:30:00.000Z"',
    'generator: "CleanPrint Studio"',
    '---',
    '',
    '# Notes "quoted"',
    '',
    '## Prompt #1 (You)\n\nQuestion?',
    '',
    '## Response #2 ()\n\n',
    '',
    '## H1 becomes H2',
    '',
    '###### Capped at H6',
    '',
    '## Default H2',
    '',
    '```sql\nSELECT 1;\n```',
    '',
    '```\nno fence language\n```',
    '',
    '```\nmissing language\n```',
    '',
    '> line one\n> line two',
    '',
    '> ',
    '',
    '1. first\n2. second',
    '',
    '- bullet',
    '',
    '',
    '',
    '| A | B\\|C |\n| --- | --- |\n| 1 | 2 |',
    '',
    '---',
    '',
    '![](x.png)',
    '',
    '[Image: A b]',
    '',
    '[Image]',
    '',
    '![]()',
    '',
  ].join('\n'));
});

test('serializeParsedToMarkdown fills in a missing title, source and platform', () => {
  const { serializeParsedToMarkdown } = openTab().studio;
  for (const parsed of [undefined, {}]) {
    const md = serializeParsedToMarkdown(parsed);
    assert.match(md, /^---\ntitle: "CleanPrint Export"\nsource: ""\nplatform: "Web"\n/);
    assert.match(md, /\n# CleanPrint Export\n\n\n$/);
  }
});

test('a Gemini answer is read once, with its code blocks and tables (live markup, 2026-12-07)', () => {
  // Gemini nests <message-content> inside <model-response> and wraps code and tables in custom elements.
  const { clip } = clipOf(openTab({ url: 'https://gemini.google.com/app/1', body: `
    <user-query><user-query-content><div class="query-text"><p class="query-text-line">What is WAL?</p></div></user-query-content></user-query>
    <model-response><div><response-container><h2 class="cdk-visually-hidden">Gemini said</h2><model-response-content>
      <structured-content-container><message-content><div class="markdown markdown-main-panel">
        <p>WAL is a journaling mode.</p>
        <response-element class="no-md"><code-block><div class="code-block"><div class="formatted-code-block-internal-container">
          <div class="code-block-decoration header-formatted"><span>SQL</span><div class="buttons"><gem-icon-button><button></button></gem-icon-button></div></div>
          <pre><code data-test-id="code-content" class="code-container formatted">PRAGMA journal_mode = WAL;</code></pre>
        </div></div></code-block></response-element>
        <div class="horizontal-scroll-wrapper"><div class="table-block-component"><response-element class="no-md"><table-block><div class="table-block">
          <div class="table-content"><table><thead><tr><th><span>Mode</span></th><th><span>Readers</span></th></tr></thead>
          <tbody><tr><td><span>WAL</span></td><td><span>Concurrent</span></td></tr></tbody></table></div>
          <div class="table-footer"><gem-icon-button><button></button></gem-icon-button></div>
        </div></table-block></response-element></div></div>
      </div></message-content></structured-content-container>
    </model-response-content></response-container></div></model-response>` }));
  assert.deepEqual(clip.blocks.map((b) => [b.role, b.speaker, b.blocks.map((x) => x.type)]), [
    ['user', 'You', ['paragraph']],
    ['assistant', 'Gemini', ['paragraph', 'code', 'table']],
  ]);
  const [, code, table] = clip.blocks[1].blocks;
  assert.deepEqual(code, { type: 'code', lang: 'sql', text: 'PRAGMA journal_mode = WAL;' });
  assert.deepEqual(table.rows, [{ header: true, cells: ['Mode', 'Readers'] }, { header: false, cells: ['WAL', 'Concurrent'] }]);
});

test('a prompt wrapper keeps the user role when a nested answer selector matches inside it', () => {
  const { clip } = clipOf(openTab({ url: 'https://chat.deepseek.com/a/2', body: `
    <div class="ds-chat-message ds-chat-message--user"><div class="ds-markdown">Translate hello</div></div>
    <div class="ds-chat-message"><div class="ds-markdown">你好</div></div>` }));
  assert.deepEqual(clip.blocks.map((b) => `${b.role}:${b.blocks[0].text}`), ['user:Translate hello', 'assistant:你好']);
});
