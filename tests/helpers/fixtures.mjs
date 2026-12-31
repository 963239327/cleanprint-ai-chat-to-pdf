// Small HTML pages shaped like the sites CleanPrint is used on (structure only; the text is made up).

export const ARTICLE = `
  <nav>Home · Blog · About</nav>
  <div class="cookie-banner">We use cookies. <button>Accept</button></div>
  <aside class="sidebar">Related posts</aside>
  <article>
    <h1>Field Notes on Vector PDFs</h1>
    <p>Printing a web page usually drags along navigation bars, cookie banners and share buttons that waste paper.</p>
    <p>Vector PDFs keep text selectable and sharp at any zoom level, which matters for long technical reading.</p>
    <p>This post walks through a cleaner way to print articles and AI chats without the clutter around them.</p>
  </article>
  <footer>© 2026 Example Blog</footer>`;

/** A ChatGPT conversation: turns carry data-message-author-role. */
/** The markup other maintained extensions document for these sites in late 2026, and the turns it holds (#49). */
export const CURRENT_CHATS = {
  ChatGPT: {
    url: 'https://chatgpt.com/c/42',
    body: `<main>
      <div style="display: none"><div><div data-user-message-bubble><div>Chat opened earlier</div></div></div></div>
      <div data-turn-key="1"><h5>You said:</h5><div data-user-message-bubble><div>What is WAL?</div></div></div>
      <div data-turn-key="2"><h5>ChatGPT said:</h5><div data-chatgpt-selection-message-id="a1"><div data-response-body><p>A write-ahead log.</p><p>Readers keep going.</p></div></div></div>
      <div data-turn-key="3"><h5>You said:</h5><div data-user-message-bubble>How do I <b>turn it on</b>?</div></div>
      <div data-turn-key="4"><h5>ChatGPT said:</h5><div data-chatgpt-selection-message-id="a2"><pre><code>PRAGMA journal_mode = WAL;</code></pre></div></div>
      <div data-turn-key="5"><h5>You said:</h5><div data-user-message-bubble><p>Thanks</p><p>Bye</p></div></div>
      <div data-turn-key="6"><h5>ChatGPT said:</h5><div data-chatgpt-selection-message-id="a3"><p>You are welcome.</p></div></div>
    </main>`,
    turns: [
      ['user', 'What is WAL?'], ['assistant', 'A write-ahead log.|Readers keep going.'],
      ['user', 'How do I turn it on?'], ['assistant', 'PRAGMA journal_mode = WAL;'],
      ['user', 'Thanks|Bye'], ['assistant', 'You are welcome.'],
    ],
  },
  'Claude (assistant-message)': {
    url: 'https://claude.ai/chat/1',
    body: `<main><div data-testid="user-message"><p>Why?</p></div>
      <div data-testid="assistant-message"><div class="font-claude-response"><p>Because WAL appends.</p><p>It syncs less.</p></div></div></main>`,
    turns: [['user', 'Why?'], ['assistant', 'Because WAL appends.|It syncs less.']],
  },
  'Claude (font-claude-response)': {
    url: 'https://claude.ai/chat/2',
    body: `<main><div data-testid="user-message"><p>Why?</p></div>
      <div class="font-claude-response"><p>Because WAL appends.</p></div></main>`,
    turns: [['user', 'Why?'], ['assistant', 'Because WAL appends.']],
  },
  DeepSeek: {
    url: 'https://chat.deepseek.com/a/chat/s/1',
    body: `<main><div class="ds-message"><div class="ds-collapsible-text">Hi there</div></div>
      <div class="ds-message"><div class="ds-think-content"><div class="ds-markdown"><p>The user greets me.</p></div></div>
        <div class="ds-assistant-message-main-content ds-markdown"><p>Hello! Ask me anything.</p></div></div></main>`,
    turns: [['user', 'Hi there'], ['assistant', 'The user greets me.|Hello! Ask me anything.']],
  },
};

export const CHATGPT = `
  <nav>Chats</nav>
  <main>
    <div data-message-author-role="user"><div class="whitespace-pre-wrap">How do I enable WAL mode in SQLite?</div></div>
    <div data-message-author-role="assistant">
      <div class="markdown prose">
        <p>Run this once per database:</p>
        <pre><div>sql</div><code class="language-sql">PRAGMA journal_mode = WAL;</code></pre>
        <p>WAL lets <strong>readers</strong> continue while a writer appends.</p>
      </div>
    </div>
    <div data-message-author-role="system">hidden system prompt</div>
  </main>`;

/** KaTeX as ChatGPT, Claude, DeepSeek and Perplexity draw it: a hidden MathML copy with the TeX source and an aria-hidden visual layer. */
export const katex = (tex, mathml, display = false) => {
  const inline = `<span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ''}><semantics>${mathml}<annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span><span class="katex-html" aria-hidden="true"><span class="base">${tex.replace(/[\\{}^_]/g, '')}</span></span></span>`;
  return display ? `<span class="katex-display">${inline}</span>` : inline;
};

const SQUARE = '<mrow><msup><mi>x</mi><mn>2</mn></msup></mrow>';
const FRACTION = '<mrow><mfrac><mi>a</mi><mi>b</mi></mfrac></mrow>';
const SUM = '<mrow><munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><mi>i</mi></mrow>';
const MATRIX = '<mrow><mo fence="true">(</mo><mtable rowspacing="0.16em" columnalign="center center"><mtr><mtd><mn>1</mn></mtd><mtd><mn>0</mn></mtd></mtr><mtr><mtd><mn>0</mn></mtd><mtd><mn>1</mn></mtd></mtr></mtable><mo fence="true">)</mo></mrow>';

/** A ChatGPT answer with inline and display formulas: a fraction, a sum with limits and a matrix (#17). */
export const MATH_CHAT = `
  <main>
    <div data-message-author-role="user"><div class="whitespace-pre-wrap">Explain the formulas</div></div>
    <div data-message-author-role="assistant">
      <div class="markdown prose">
        <h3>Area of ${katex('x^2', SQUARE)}</h3>
        <p>The ratio ${katex('\\frac{a}{b}', FRACTION)} is <strong>${katex('x^2', SQUARE)} small</strong>.</p>
        ${katex('\\sum_{i=1}^{n} i', SUM, true)}
        <p>Identity:${katex('\\begin{pmatrix}1 &amp; 0 \\\\ 0 &amp; 1\\end{pmatrix}', MATRIX, true)}holds.</p>
        <ul><li>Square ${katex('x^2', SQUARE)}</li></ul>
        <table><tr><th>Term</th><th>Value</th></tr><tr><td>${katex('x^2', SQUARE)}</td><td>4</td></tr></table>
        <div>${katex('\\frac{a}{b}', FRACTION)}</div>
      </div>
    </div>
  </main>`;

// A numbered tutorial whose steps hold a nested list and a code block, then the same code outside the list (#32).
export const NESTED_LIST_CHAT = `
  <main>
    <div data-message-author-role="user"><div class="whitespace-pre-wrap">Show the steps.</div></div>
    <div data-message-author-role="assistant">
      <div class="markdown prose">
        <ol start="4"><li>Prep:<ul><li>Open</li><li>Choose the folder</li></ul></li>
<li><p>Run this script</p><pre><code class="language-python">if ready:
    print(1)
print(2)</code></pre></li><li>Finish</li></ol>
        <p>Outside list:</p><pre><code class="language-python">if ready:
    print(1)
print(2)</code></pre>
      </div>
    </div>
  </main>`;
