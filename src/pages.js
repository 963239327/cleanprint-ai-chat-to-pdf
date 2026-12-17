/**
 * CleanPrint — which tabs the popup can purify, and the practice chat offered where it cannot (#20).
 * Shared by the popup and the welcome page that opens on first install.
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

  root.CleanPrintPages = {
    PRACTICE_URL: PRACTICE_URL,
    isStorePage: isStorePage,
    isScriptableUrl: isScriptableUrl
  };
})(typeof window !== 'undefined' ? window : globalThis);
