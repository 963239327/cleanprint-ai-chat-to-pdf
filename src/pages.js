/**
 * CleanPrint — which tabs the popup can purify, and the practice chat offered where it cannot (#20).
 * Shared by the popup, Options and the welcome page that opens on first install.
 */
(function (root) {
  'use strict';

  var PRACTICE_URL = 'https://963239327.github.io/craftleaf-studio/extensions/cleanprint/practice/';

  // The extension stores pass an http(s) check but refuse every extension's scripts.
  var STORE_PAGE = /^https?:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons|addons\.mozilla\.org)([/?#]|$)/i;

  function isStorePage(url) {
    return STORE_PAGE.test(String(url || ''));
  }

  function isScriptableUrl(url) {
    if (!url) return false;
    if (/^(chrome|edge|about|moz-extension|chrome-extension|view-source):/i.test(url)) return false;
    if (isStorePage(url)) return false;
    return /^(https?|file):/i.test(url);
  }

  // The licence SDK keeps its own copy of the key and re-sends it on every open, so Reset Key must remove that too (#51).
  function forgetCachedKeys() {
    try {
      ['cleanPrintPro', 'allAccessPass'].forEach(function (slot) {
        root.localStorage.removeItem('craftleaf_gumroad_key_v3_' + slot);
        root.localStorage.removeItem('craftleaf_license_' + slot);
      });
    } catch (_e) { /* localStorage is blocked, so the SDK could not save a key either */ }
  }

  root.CleanPrintPages = {
    forgetCachedKeys: forgetCachedKeys,
    PRACTICE_URL: PRACTICE_URL,
    isStorePage: isStorePage,
    isScriptableUrl: isScriptableUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
