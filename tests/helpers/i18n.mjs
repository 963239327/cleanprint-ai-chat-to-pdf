/**
 * English words left on a page shown in Chinese (#29): visible text plus placeholders, titles and aria-labels.
 * Product names, formats and permission names stay in English, as do link targets and code.
 */
const KEEP = new Set(`CleanPrint CLEANPRINT README Pro PRO Gumroad PDF AI ChatGPT Claude Copilot DeepSeek GitHub CraftLeaf All Access Pass
  Studio Manifest V3 Analytics Google US Letter A4 pt md docx Word Markdown Up TOC Booklet XXXXXXXX XXXX XXXXXXXXXXXX`.split(/\s+/));

export function englishWords(doc) {
  const words = [];
  const walker = doc.createTreeWalker(doc.body, 4);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest('script, style, code, a[href^="http"]:not([data-i18n])')) continue;
    words.push(node.textContent);
  }
  for (const el of doc.querySelectorAll('[placeholder], [title], [aria-label]')) {
    words.push(el.getAttribute('placeholder') || '', el.getAttribute('title') || '', el.getAttribute('aria-label') || '');
  }
  words.push(doc.title);
  return words.join(' ').match(/[A-Za-z][A-Za-z']+/g)?.filter((w) => !KEEP.has(w)) ?? [];
}
