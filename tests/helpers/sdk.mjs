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
