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
