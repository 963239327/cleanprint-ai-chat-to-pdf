// A stand-in for window.CraftLeafSDK (src/vendor/monetization-sdk.js), which verifies Gumroad licence keys online.
// `licenses` maps a key to the verification result; unknown keys are invalid. Calls are recorded in `sdk.calls`.
export function createSdk({ unlocked = false, licenses = {}, config = {} } = {}) {
  const calls = [];
  return {
    calls,
    isUnlocked(productId, prefix) {
      calls.push(['isUnlocked', productId, prefix]);
      return unlocked;
    },
    verifyLicense(productId, key, options) {
      calls.push(['verifyLicense', productId, key, ...(options ? [structuredClone(options)] : [])]);
      return Promise.resolve(key in licenses ? licenses[key] : { valid: false, reason: 'invalid_key' });
    },
    getConfig() {
      return config;
    },
  };
}

export const VALID = { valid: true, mode: 'gumroad' };
export const OFFLINE = { valid: false, reason: 'network_error' };
export const REFUNDED = { valid: false, reason: 'refunded' };

/**
 * Loads the real licence SDK into `page`, with Gumroad stubbed to accept every key for `permalink`. The sent keys are
 * recorded in `requests`; while `gumroad.waiting` is an array, answers queue there as functions until they are called.
 */
export function loadRealSdk({ window, load }, { permalink = 'cleanprint-pro', saved = {}, waiting = null } = {}) {
  const gumroad = { requests: [], waiting };
  for (const [name, value] of Object.entries(saved)) window.localStorage.setItem(name, value);
  window.fetch = (_url, init) => {
    const sent = Object.fromEntries(new URLSearchParams(String(init.body)));
    gumroad.requests.push(sent.license_key);
    const reply = { json: async () => ({ success: sent.product_permalink === permalink, purchase: { product_id: sent.product_id, permalink } }) };
    if (!gumroad.waiting) return Promise.resolve(reply);
    return new Promise((resolve) => gumroad.waiting.push(() => resolve(reply)));
  };
  load('vendor/monetization-config.js');
  load('vendor/monetization-sdk.js');
  return gumroad;
}

/** Plays Reset Key as pressed in Options while another page is open: the SDK's copy goes, then the saved licence. */
export function resetInOptions(window, api, licenseKey) {
  window.CleanPrintPages.forgetCachedKeys();
  api.storage.local.set({ [licenseKey]: { unlocked: false } }, () => {});
}

/** Everything a page has stored, as text, to search for a key. */
export function storedText(window, api) {
  return JSON.stringify([Object.entries(window.localStorage), api.data]);
}
