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

  // A page that starts a key check can get the answer after Reset Key, and the SDK then saves the key again (#65).
  function forgetIfReset(licence) {
    var wasReset = Boolean(licence && licence.unlocked === false);
    if (wasReset) forgetCachedKeys();
    return wasReset;
  }

  // The key of a stored licence record, or '' when it holds none worth checking.
  function savedKey(licence) {
    var key = licence && typeof licence.key === 'string' ? licence.key.trim() : '';
    return key.length >= 8 ? key : '';
  }

  root.CleanPrintPages = {
    savedKey: savedKey,
    forgetIfReset: forgetIfReset,
    forgetCachedKeys: forgetCachedKeys,
    PRACTICE_URL: PRACTICE_URL,
    isStorePage: isStorePage,
    isScriptableUrl: isScriptableUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
