/**
 * CleanPrint & AI-Chat to PDF Studio — MV3 Background Coordinator
 * Cross-browser compatible: Chromium/Edge service_worker & Firefox MV3 background scripts.
 * Zero network calls, zero telemetry, 100% local storage coordination.
 */
(function (root) {
  'use strict';

  var api = (typeof browser !== 'undefined' && browser && browser.runtime)
    ? browser
    : (typeof chrome !== 'undefined' && chrome && chrome.runtime ? chrome : null);

  var QUEUE_KEY = 'cleanprint_queue_v1';
  // A full queue refuses new clips; only the user removes clips (#39).
  var MAX_QUEUE = 40;
  var LICENSE_KEY = 'cleanprint_license_v1';

  function storageGet(keys) {
    if (!api || !api.storage || !api.storage.local) {
      return Promise.resolve({});
    }
    return new Promise(function (resolve) {
      try {
        var maybePromise = api.storage.local.get(keys, function (res) {
          resolve(res || {});
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(function (res) { resolve(res || {}); }).catch(function () { resolve({}); });
        }
      } catch (_err) {
        resolve({});
      }
    });
  }

  // Resolves to false when the browser did not save, e.g. extension storage is full (#54).
  function storageSet(obj) {
    /* node:coverage ignore next 3 */ // unreachable: only called after storageGet read a licence, so storage exists
    if (!api || !api.storage || !api.storage.local) {
      return Promise.resolve();
    }
    return new Promise(function (resolve) {
      try {
        var maybePromise = api.storage.local.set(obj, function () { resolve(!(api.runtime && api.runtime.lastError)); });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(function () { resolve(true); }).catch(function () { resolve(false); });
        }
      } catch (_err) {
        resolve(false);
      }
    });
  }

  function updateQueueBadge() {
    if (!api || !api.action) return Promise.resolve();
    return storageGet([QUEUE_KEY]).then(function (data) {
      var list = Array.isArray(data[QUEUE_KEY]) ? data[QUEUE_KEY] : [];
      var count = list.length;
      var text = count > 0 ? (count > 99 ? '99+' : String(count)) : '';
      try {
        api.action.setBadgeText({ text: text });
        if (count > 0 && api.action.setBadgeBackgroundColor) {
          api.action.setBadgeBackgroundColor({ color: '#059669' });
        }
      } catch (_e) {}
    });
  }

  function appendClipToQueue(clip) {
    if (!clip || !clip.blocks || !clip.blocks.length) {
      return Promise.resolve({ ok: false, reason: 'empty_clip' });
    }
    return storageGet([QUEUE_KEY, LICENSE_KEY]).then(function (data) {
      // Pro = a saved licence key: the popup, options page and queue studio save { key, mode, cachedAt } only after
      // Gumroad verified the key (the popup and options page delete it once Gumroad rejects it).
      var lic = data[LICENSE_KEY];
      if (!lic || typeof lic.key !== 'string' || lic.key.trim().length < 8) {
        return { ok: false, reason: 'pro_required' };
      }
      var list = Array.isArray(data[QUEUE_KEY]) ? data[QUEUE_KEY] : [];
      if (list.length >= MAX_QUEUE) {
        return { ok: false, reason: 'queue_full', count: list.length };
      }
      list.push(clip);
      var patch = {};
      patch[QUEUE_KEY] = list;
      return storageSet(patch).then(function (saved) {
        if (!saved) return { ok: false, reason: 'not_saved', count: list.length - 1 };
        return updateQueueBadge().then(function () {
          return { ok: true, count: list.length };
        });
      });
    });
  }

  if (api && api.runtime) {
    if (api.runtime.onInstalled) {
      api.runtime.onInstalled.addListener(function (details) {
        updateQueueBadge();
        // First install only (#20): never on an update, an extension reload or a browser update.
        if (details && details.reason === 'install') {
          api.tabs.create({ url: api.runtime.getURL('welcome.html') });
        }
      });
    }
    if (api.runtime.onStartup) {
      api.runtime.onStartup.addListener(function () {
        updateQueueBadge();
      });
    }
    if (api.storage && api.storage.onChanged) {
      api.storage.onChanged.addListener(function (changes, area) {
        if (area === 'local' && changes && changes[QUEUE_KEY]) {
          updateQueueBadge();
        }
      });
    }
    if (api.runtime.onMessage) {
      api.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
        if (!msg || typeof msg !== 'object') return false;
        if (msg.type === 'SYNC_BADGE') {
          updateQueueBadge().then(function () {
            sendResponse({ ok: true });
          });
          return true;
        }
        if (msg.type === 'APPEND_CLIP_FROM_PAGE') {
          appendClipToQueue(msg.clip).then(function (res) {
            sendResponse(res);
          });
          return true;
        }
        if (msg.type === 'OPEN_QUEUE_STUDIO') {
          if (api.tabs && api.tabs.create) {
            api.tabs.create({ url: api.runtime.getURL('queue-studio.html') });
          }
          sendResponse({ ok: true });
          return false;
        }
        return false;
      });
    }
  }

  root.__CleanPrintBackground = {
    updateQueueBadge: updateQueueBadge,
    appendClipToQueue: appendClipToQueue
  };
})(typeof self !== 'undefined' ? self : globalThis);
