// Accessible names the way screen readers compute them, enough for CleanPrint's own controls (#30):
// aria-labelledby, aria-label, a <label for> or wrapping <label>, then text (buttons and links), then title. A placeholder never counts,
// and neither does text without a letter or digit (an emoji icon is read as its glyph name, not as what the control does).
const visibleText = (node) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
const meaningful = (text) => /[\p{L}\p{N}]/u.test(text) ? text : '';

export function accessibleName(el) {
  const doc = el.ownerDocument;
  const ids = el.getAttribute('aria-labelledby');
  if (ids) return meaningful(ids.split(/\s+/).map((id) => visibleText(doc.getElementById(id))).join(' ').trim());
  const aria = el.getAttribute('aria-label');
  if (aria) return meaningful(aria.trim());
  const labels = [...(el.id ? doc.querySelectorAll(`label[for="${el.id}"]`) : []), el.closest('label')].filter(Boolean);
  const fromLabel = meaningful(labels.map(visibleText).join(' ').trim());
  if (fromLabel) return fromLabel;
  const text = /^(BUTTON|A)$/.test(el.tagName) ? meaningful(visibleText(el)) : '';
  return text || meaningful((el.getAttribute('title') ?? '').trim());
}

/** The ids (or markup) of every input, select, textarea, button and link in `doc` that has no accessible name. */
export function unnamedControls(doc) {
  return [...doc.querySelectorAll('input:not([type=hidden]), select, textarea, button, a[href]')]
    .filter((el) => !accessibleName(el))
    .map((el) => el.id || el.outerHTML.slice(0, 60));
}
