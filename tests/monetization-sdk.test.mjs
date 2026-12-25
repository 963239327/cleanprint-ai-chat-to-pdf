// The real licence verifier (src/vendor/monetization-sdk.js) with a fake Gumroad and localStorage (#22):
// refunded, charged-back and disputed purchases take Pro away and clear the saved key; an outage never unlocks
// but keeps the key for the next online start.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = fs.readFileSync(path.join(ROOT, 'src/vendor/monetization-config.js'), 'utf8');
const SDK = fs.readFileSync(path.join(ROOT, 'src/vendor/monetization-sdk.js'), 'utf8');
const KEY = 'ABCD1234-EF56-7890';
const CACHE = 'craftleaf_gumroad_key_v3_cleanPrintPro';
const PRODUCT_ID = '8I2tijAIf2opR98RlC6dSw==';

function loadSdk(answer) {
  const store = new Map();
  const requests = [];
  const context = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    fetch: async (url, init) => {
      requests.push({ url, body: Object.fromEntries(new URLSearchParams(init.body)) });
      const data = answer(requests.at(-1).body);
      if (data instanceof Error) throw data;
      return { json: async () => data };
    },
  };
  vm.createContext(context);
  vm.runInContext(CONFIG, context);
  vm.runInContext(SDK, context);
  return { sdk: context.CraftLeafSDK, store, requests, setAnswer: (fn) => { answer = fn; } };
}

const purchase = (extra = {}) => ({ success: true, purchase: { product_id: PRODUCT_ID, permalink: 'cleanprint-pro', ...extra } });

test('licence: a valid CleanPrint key unlocks Pro and is saved for the next start', async () => {
  const { sdk, store, requests } = loadSdk(() => purchase());
  assert.equal(sdk.isUnlocked('cleanPrintPro'), false);
  const result = await sdk.verifyLicense('cleanPrintPro', `  ${KEY} `);
  assert.deepEqual({ ...result }, { valid: true, mode: 'gumroad', slot: 'cleanPrintPro' });
  assert.equal(sdk.isUnlocked('cleanPrintPro'), true);
  assert.equal(JSON.parse(store.get(CACHE)).licenseKey, KEY);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.gumroad.com/v2/licenses/verify');
  assert.deepEqual(requests[0].body, { product_permalink: 'cleanprint-pro', license_key: KEY, increment_uses_count: 'false', product_id: PRODUCT_ID });
});

for (const flag of ['refunded', 'chargebacked', 'disputed']) {
  test(`licence: a ${flag} purchase takes Pro away and clears the saved key, on entry and on restart`, async () => {
    const { sdk, store, setAnswer } = loadSdk(() => purchase());
    await sdk.verifyLicense('cleanPrintPro', KEY);
    assert.equal(sdk.isUnlocked('cleanPrintPro'), true);

    setAnswer(() => purchase({ [flag]: true }));
    assert.deepEqual({ ...(await sdk.verifyLicense('cleanPrintPro', KEY)) }, { valid: false, reason: 'refunded' });
    assert.equal(sdk.isUnlocked('cleanPrintPro'), false);
    assert.equal(store.has(CACHE), false);

    const restarted = loadSdk(() => purchase({ [flag]: true }));
    restarted.store.set(CACHE, JSON.stringify({ slot: 'cleanPrintPro', permalink: 'cleanprint-pro', licenseKey: KEY }));
    assert.deepEqual({ ...(await restarted.sdk.reverifyStoredLicenses()) }, { checked: 1, unlocked: 0 });
    assert.equal(restarted.sdk.isUnlocked('cleanPrintPro'), false);
    assert.equal(restarted.store.has(CACHE), false);
  });
}

test('licence: offline answers network_error, never unlocks and keeps the saved key for the next start', async () => {
  const { sdk, store } = loadSdk(() => new TypeError('Failed to fetch'));
  assert.deepEqual({ ...(await sdk.verifyLicense('cleanPrintPro', KEY)) }, { valid: false, reason: 'network_error' });
  assert.equal(sdk.isUnlocked('cleanPrintPro'), false);

  store.set(CACHE, JSON.stringify({ slot: 'cleanPrintPro', permalink: 'cleanprint-pro', licenseKey: KEY }));
  assert.deepEqual({ ...(await sdk.reverifyStoredLicenses()) }, { checked: 1, unlocked: 0 });
  assert.equal(sdk.isUnlocked('cleanPrintPro'), false);
  assert.ok(store.has(CACHE));
});
