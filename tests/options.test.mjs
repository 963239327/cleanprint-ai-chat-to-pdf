import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPage, pageBody, createRealm, runScript, flush, closePages } from './helpers/dom.mjs';
import { createExtensionApi, callsTo, plain } from './helpers/extension-api.mjs';
import { createSdk, VALID, OFFLINE, REFUNDED, loadRealSdk, resetInOptions, storedText } from './helpers/sdk.mjs';
import { accessibleName, unnamedControls } from './helpers/a11y.mjs';
import { englishWords } from './helpers/i18n.mjs';

const SETTINGS = 'cleanprint_settings_v1';
const LICENSE = 'cleanprint_license_v1';
const KEY = 'ABCDEF12-3456-7890-ABCD-EF1234567890';
const LANG = 'cleanprint_lang_v1';

const pages = [];
afterEach(() => closePages(pages));

/** Opens options.html with options.js, a fake extension API (as `chrome` or `browser`) and a fake licence SDK. */
async function openOptions({ storage = {}, sdk = createSdk(), apiName = 'chrome', style = 'callback', language, beforeLoad } = {}) {
  const page = createPage({ url: 'chrome-extension://cleanprint-test/options.html', body: pageBody('options.html') });
  pages.push(page);
  const api = createExtensionApi({ storage, style });
  if (apiName) page.window[apiName] = api;
  if (sdk) page.window.CraftLeafSDK = sdk;
  if (language !== undefined) Object.defineProperty(page.window, 'navigator', { value: { language }, configurable: true });
  beforeLoad?.(page);
  page.load('pages.js');
  page.load('options.js');
  await flush();
  const $ = (id) => page.document.getElementById(id);
  const click = async (id) => {
    $(id).click();
    await flush();
  };
  return { page, api, sdk, $, click };
}

const licenseUi = ($) => ({
  badge: $('optTierBadge').textContent,
  pro: $('optTierBadge').classList.contains('pro'),
  resetVisible: !$('optBtnDeactivate').classList.contains('hidden'),
});

test('saved preferences are shown, and the free edition when nothing is unlocked', async () => {
  const { $, sdk } = await openOptions({ storage: { [SETTINGS]: { lowInk: false, hideImages: true, fontSize: 14.5 } } });

  assert.equal($('optLowInk').checked, false);
  assert.equal($('optHideImages').checked, true);
  assert.equal($('optFontSize').value, '14.5');
  assert.deepEqual(licenseUi($), { badge: 'FREE EDITION', pro: false, resetVisible: false });
  assert.deepEqual(sdk.calls, [['isUnlocked', 'cleanPrintPro', 'CLEANPRO']]);
});

test('every control has a name (#30)', async () => {
  const { page, $ } = await openOptions();
  assert.deepEqual(unnamedControls(page.document), []);
  assert.equal(accessibleName($('optLicenseInput')), 'Gumroad License Key');
  assert.equal(accessibleName($('optFontSize')), 'Default Print Font Size (pt)');
});

test('the line under the title names the installed version, in both languages (#70)', async () => {
  const line = async (language, manifest) => {
    const { page } = await openOptions({ language, beforeLoad: ({ window }) => { if (manifest !== undefined) window.chrome.runtime.getManifest = () => manifest; } });
    return page.document.querySelector('.opt-brand p').textContent;
  };
  assert.equal(await line('en-US', { version: '9.8.7' }), 'v9.8.7 · 100% Local Manifest V3 Extension · By CraftLeaf Studio');
  assert.equal(await line('zh-CN', { version: '9.8.7' }), 'v9.8.7 · 100% 本地运行的 Manifest V3 扩展 · CraftLeaf Studio 出品');
  assert.equal(await line('en-US', null), '100% Local Manifest V3 Extension · By CraftLeaf Studio');
  assert.equal(await line('en-US'), '100% Local Manifest V3 Extension · By CraftLeaf Studio', 'no version when the page cannot read it');
});

test('the page follows the popup language: the saved choice, else the browser language (#29)', async () => {
  const en = await openOptions({ language: 'en-US' });
  assert.equal(en.page.document.documentElement.lang, 'en');
  assert.equal(en.$('optBtnVerify').textContent, 'Verify & Activate');

  const zh = await openOptions({ storage: { [LANG]: 'zh' }, sdk: createSdk({ licenses: { [KEY]: VALID } }) });
  const doc = zh.page.document;
  assert.equal(doc.documentElement.lang, 'zh-CN');
  assert.equal(doc.title, 'CleanPrint 网页与 AI 对话转 PDF — 设置与激活');
  assert.deepEqual(englishWords(doc), []);
  assert.equal(accessibleName(zh.$('optLicenseInput')), 'Gumroad 激活密钥');
  assert.equal(zh.$('optTierBadge').textContent, '免费版');

  await zh.click('optBtnVerify');
  assert.equal(zh.$('optLicenseStatus').textContent, '请粘贴 Gumroad 收据里的激活密钥。');
  zh.$('optLicenseInput').value = 'NOT-A-REAL-KEY-123';
  await zh.click('optBtnVerify');
  assert.match(zh.$('optLicenseStatus').textContent, /^Gumroad 激活密钥无效或已退款/);
  zh.$('optLicenseInput').value = KEY;
  await zh.click('optBtnVerify');
  assert.deepEqual([zh.$('optTierBadge').textContent, zh.$('optLicenseStatus').textContent], ['PRO 终身版已解锁', 'Gumroad Pro 激活密钥已验证，多标签合集与小册子等全部功能已解锁。']);
  await zh.click('optBtnDeactivate');
  assert.equal(zh.$('optLicenseStatus').textContent, '已在此浏览器配置中清除激活密钥。');
  await zh.click('optBtnSavePrefs');
  assert.equal(zh.$('optSaveToast').textContent, '✓ 已保存！');

  assert.equal((await openOptions({ language: 'zh-TW' })).$('optBtnVerify').textContent, '验证并激活');
  assert.equal((await openOptions({ language: 'zh-CN', storage: { [LANG]: 'en' } })).$('optBtnVerify').textContent, 'Verify & Activate');
  assert.equal((await openOptions({ language: '' })).page.document.documentElement.lang, 'en');
});

test('without saved preferences the defaults are shown', async () => {
  for (const storage of [{}, { [SETTINGS]: { lowInk: true } }]) {
    const { $ } = await openOptions({ storage });
    assert.equal($('optLowInk').checked, true);
    assert.equal($('optHideImages').checked, false);
    assert.equal($('optFontSize').value, '12');
  }
});

test('a licence already verified in this session shows Pro without asking Gumroad again', async () => {
  const { $, sdk } = await openOptions({ sdk: createSdk({ unlocked: true }), storage: { [LICENSE]: { key: KEY } } });

  assert.deepEqual(licenseUi($), { badge: 'PRO LIFETIME UNLOCKED', pro: true, resetVisible: true });
  assert.equal($('optLicenseInput').value, '••••••••-GUMROAD-VERIFIED');
  assert.equal($('optLicenseStatus').className, 'status-msg ok');
  assert.match($('optLicenseStatus').textContent, /Active Gumroad Pro License verified/);
  assert.equal(sdk.calls.filter((c) => c[0] === 'verifyLicense').length, 0);
});

test('a saved key is re-verified on open: valid keys unlock Pro', async () => {
  const sdk = createSdk({ licenses: { [KEY]: VALID } });
  const { $, api } = await openOptions({ sdk, storage: { [LICENSE]: { key: `  ${KEY}  ` } } });

  assert.deepEqual(sdk.calls.at(-1), ['verifyLicense', 'cleanPrintPro', KEY]);
  assert.deepEqual(licenseUi($), { badge: 'PRO LIFETIME UNLOCKED', pro: true, resetVisible: true });
  assert.deepEqual(api.data[LICENSE], { key: `  ${KEY}  ` }, 'the saved key is kept');
});

test('a saved key that Gumroad rejects is forgotten, but not when Gumroad is unreachable', async () => {
  const rejected = await openOptions({ sdk: createSdk({ licenses: { [KEY]: REFUNDED } }), storage: { [LICENSE]: { key: KEY } } });
  assert.equal(rejected.api.data[LICENSE], null);
  assert.deepEqual(licenseUi(rejected.$), { badge: 'FREE EDITION', pro: false, resetVisible: false });

  for (const answer of [OFFLINE, undefined]) {
    const kept = await openOptions({ sdk: createSdk({ licenses: { [KEY]: answer } }), storage: { [LICENSE]: { key: KEY } } });
    assert.deepEqual(kept.api.data[LICENSE], { key: KEY });
    assert.deepEqual(licenseUi(kept.$), { badge: 'FREE EDITION', pro: false, resetVisible: false });
  }
});

test('saved keys that are too short, not text, or unverifiable without the SDK are not checked', async () => {
  for (const [storage, sdk] of [
    [{ [LICENSE]: { key: ' short ' } }, createSdk()],
    [{ [LICENSE]: { key: 12345678901 } }, createSdk()],
    [{ [LICENSE]: { key: KEY } }, null],
  ]) {
    const { $ } = await openOptions({ storage, sdk });
    assert.deepEqual(licenseUi($), { badge: 'FREE EDITION', pro: false, resetVisible: false });
    assert.equal(sdk?.calls.some((c) => c[0] === 'verifyLicense') ?? false, false);
  }
});

test('Verify & Activate stores a valid key with its verification time', async () => {
  const { $, click, api } = await openOptions({ sdk: createSdk({ licenses: { [KEY]: VALID } }) });
  $('optLicenseInput').value = ` ${KEY} `;
  await click('optBtnVerify');

  assert.deepEqual(api.data[LICENSE], { key: KEY, mode: 'gumroad', cachedAt: '2026-12-06T12:30:00.000Z' });
  assert.deepEqual(licenseUi($), { badge: 'PRO LIFETIME UNLOCKED', pro: true, resetVisible: true });
  assert.equal($('optLicenseInput').value, KEY);
});

test('Verify & Activate explains empty, offline and rejected keys', async () => {
  const sdk = createSdk({ licenses: { 'OFFLINE-KEY-0001': OFFLINE, 'NO-ANSWER-0001': undefined } });
  const { $, click, api } = await openOptions({ sdk });
  const status = () => [$('optLicenseStatus').textContent, $('optLicenseStatus').className];

  for (const empty of ['', '   ']) {
    $('optLicenseInput').value = empty;
    await click('optBtnVerify');
    assert.deepEqual(status(), ['Please paste the Gumroad License Key from your receipt.', 'status-msg err']);
  }

  $('optLicenseInput').value = 'OFFLINE-KEY-0001';
  await click('optBtnVerify');
  assert.deepEqual(status(), ['Network unreachable — please connect to verify your Gumroad License Key.', 'status-msg err']);

  for (const key of ['WRONG-KEY-0001', 'NO-ANSWER-0001']) {
    $('optLicenseInput').value = key;
    await click('optBtnVerify');
    assert.deepEqual(status(), ['Invalid or refunded Gumroad License Key. Expected XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX.', 'status-msg err']);
  }
  assert.equal(callsTo(api, 'storage.set').length, 0);
});

test('Verify & Activate needs the licence SDK', async () => {
  const { $, click } = await openOptions({ sdk: null });
  $('optLicenseInput').value = KEY;
  await click('optBtnVerify');
  assert.equal($('optLicenseStatus').textContent, 'Please paste the Gumroad License Key from your receipt.');
});

test('Reset Key forgets the licence here and in the SDK cache', async () => {
  const { $, click, api, page } = await openOptions({ sdk: createSdk({ unlocked: true }) });
  const ls = page.window.localStorage;
  ls.setItem('craftleaf_license_cleanPrintPro', 'cached');
  ls.setItem('craftleaf_license_allAccessPass', 'cached');
  ls.setItem('craftleaf_license_pasteShieldPro', 'other product');

  await click('optBtnDeactivate');

  assert.deepEqual(api.data[LICENSE], { unlocked: false });
  assert.equal(ls.getItem('craftleaf_license_cleanPrintPro'), null);
  assert.equal(ls.getItem('craftleaf_license_allAccessPass'), null);
  assert.equal(ls.getItem('craftleaf_license_pasteShieldPro'), 'other product');
  assert.equal($('optLicenseInput').value, '');
  assert.equal($('optLicenseStatus').textContent, 'License cleared on this browser profile.');
  assert.equal($('optLicenseStatus').className, 'status-msg');
  assert.deepEqual(licenseUi($), { badge: 'FREE EDITION', pro: false, resetVisible: false });
});

test('after Reset Key no copy of the key is left and nothing sends it again, with the real licence SDK (#51)', async () => {
  for (const permalink of ['cleanprint-pro', 'craftleaf-all-access']) {
    const requests = [];
    const open = (storage, saved = {}) => openOptions({
      storage,
      sdk: null,
      beforeLoad: ({ window, load }) => {
        for (const [k, v] of Object.entries(saved)) window.localStorage.setItem(k, v);
        window.fetch = async (_url, init) => {
          const sent = Object.fromEntries(new URLSearchParams(String(init.body)));
          requests.push(sent.license_key);
          const success = sent.product_permalink === permalink;
          return { json: async () => ({ success, purchase: { product_id: sent.product_id, permalink } }) };
        };
        load('vendor/monetization-config.js');
        load('vendor/monetization-sdk.js');
      },
    });
    const saved = ({ page }) => Object.fromEntries(Object.entries(page.window.localStorage));
    const settle = () => flush(20);

    const first = await open({});
    first.$('optLicenseInput').value = KEY;
    await first.click('optBtnVerify');
    await settle();
    assert.equal(licenseUi(first.$).pro, true);
    const beforeReset = saved(first);
    assert.match(JSON.stringify(beforeReset), new RegExp(KEY), 'the SDK keeps its own copy');

    await first.click('optBtnDeactivate');
    await settle();
    assert.doesNotMatch(JSON.stringify([saved(first), first.api.data]), new RegExp(KEY));

    requests.length = 0;
    const reopened = await open(first.api.data, saved(first));
    await settle();
    assert.deepEqual(requests, []);
    assert.equal(licenseUi(reopened.$).pro, false);

    const resetInOldVersion = await open({ [LICENSE]: { unlocked: false } }, beforeReset);
    await settle();
    assert.doesNotMatch(JSON.stringify(saved(resetInOldVersion)), new RegExp(KEY), 'a copy left by 1.1.11 goes on the next open');
  }
});

test('a reset in another tab while this one waits for Gumroad leaves no key and no Pro (#65)', async () => {
  let gumroad;
  const { page, api, $ } = await openOptions({
    sdk: null,
    storage: { [LICENSE]: { key: KEY } },
    beforeLoad: (p) => { gumroad = loadRealSdk(p, { waiting: [] }); },
  });
  resetInOptions(page.window, api, LICENSE);
  gumroad.waiting.shift()();
  await flush(20);
  assert.equal(licenseUi($).pro, false);
  assert.equal(storedText(page.window, api).includes(KEY), false);
});

test('a Pro page turns free when another page resets or removes the key (#75)', async () => {
  const openPro = () => openOptions({ storage: { [LICENSE]: { key: KEY } }, sdk: createSdk({ licenses: { [KEY]: VALID } }) });
  const removed = async (newValue, area = 'local', changed = LICENSE) => {
    const { api, $ } = await openPro();
    assert.equal(licenseUi($).pro, true);
    api.storage.onChanged.dispatch({ [changed]: { oldValue: { key: KEY }, newValue } }, area);
    await flush();
    return { ui: licenseUi($), field: $('optLicenseInput').value !== '', message: $('optLicenseStatus').textContent };
  };
  const free = { badge: 'FREE EDITION', pro: false, resetVisible: false };
  assert.deepEqual(await removed({ unlocked: false }), { ui: free, field: false, message: 'License cleared on this browser profile.' });
  assert.deepEqual(await removed(null), { ui: free, field: false, message: '' }, 'a key Gumroad rejected');
  for (const unrelated of [[{ key: KEY }], [{ unlocked: false }, 'sync'], [{}, 'local', SETTINGS]]) {
    assert.equal((await removed(...unrelated)).ui.pro, true, JSON.stringify(unrelated));
  }
});

test('a reset in another page keeps a newer message on a page that is already free (#75)', async () => {
  const { api, $, click } = await openOptions({ sdk: createSdk({ licenses: { [KEY]: REFUNDED } }) });
  $('optLicenseInput').value = KEY;
  await click('optBtnVerify');
  const message = $('optLicenseStatus').textContent;
  assert.notEqual(message, '');
  api.storage.onChanged.dispatch({ [LICENSE]: { newValue: { unlocked: false } } }, 'local');
  assert.equal($('optLicenseStatus').textContent, message);
  assert.equal($('optLicenseInput').value, KEY, 'the typed key stays');
});

test('Reset Key still works when the page may not use localStorage', async () => {
  const { $, click, api } = await openOptions({
    sdk: createSdk({ unlocked: true }),
    beforeLoad: (page) =>
      Object.defineProperty(page.window, 'localStorage', {
        get() {
          throw new Error('SecurityError: access denied');
        },
      }),
  });
  await click('optBtnDeactivate');
  assert.deepEqual(api.data[LICENSE], { unlocked: false });
  assert.deepEqual(licenseUi($), { badge: 'FREE EDITION', pro: false, resetVisible: false });
});

test('Save Preferences keeps other settings, clamps the font size and confirms briefly', async () => {
  const { $, click, api, page } = await openOptions({ storage: { [SETTINGS]: { theme: 'academic-serif', fontSize: 12 } } });
  $('optLowInk').checked = false;
  $('optHideImages').checked = true;

  for (const [typed, saved] of [['13.5', 13.5], ['8', 10], ['30', 16], ['', 12], ['abc', 12]]) {
    $('optFontSize').value = typed;
    await click('optBtnSavePrefs');
    assert.deepEqual(api.data[SETTINGS], { theme: 'academic-serif', fontSize: saved, lowInk: false, hideImages: true }, typed);
  }
  assert.equal($('optSaveToast').textContent, '✓ Saved!');
  assert.deepEqual(page.runTimers(), [2200], 'only the last save clears the message');
  assert.equal($('optSaveToast').textContent, '');
});

test("a failed save keeps its message when an earlier save's timer runs out (#66 review)", async () => {
  const { $, click, api, page } = await openOptions();
  await click('optBtnSavePrefs');
  assert.equal($('optSaveToast').textContent, '✓ Saved!');

  api.storage.local.style = 'reject';
  await click('optBtnSavePrefs');
  page.runTimers();
  assert.match($('optSaveToast').textContent, /^Not saved/);
  assert.equal($('optSaveToast').classList.contains('err'), true);
});

test('Save Preferences works before any settings exist', async () => {
  const { $, click, api } = await openOptions();
  $('optFontSize').value = '11';
  await click('optBtnSavePrefs');
  assert.deepEqual(api.data[SETTINGS], { lowInk: true, hideImages: false, fontSize: 11 });
});

test("Firefox's promise-based browser.* storage works the same", async () => {
  const sdk = createSdk({ licenses: { [KEY]: REFUNDED } });
  const { $, click, api } = await openOptions({ apiName: 'browser', style: 'promise', sdk, storage: { [SETTINGS]: { fontSize: 15 }, [LICENSE]: { key: KEY } } });
  assert.equal($('optFontSize').value, '15');
  assert.equal(api.data[LICENSE], null, 'rejected key cleared through the promise API');

  await click('optBtnSavePrefs');
  assert.equal(api.data[SETTINGS].fontSize, 15);
});

test('storage failures fall back to defaults and never block the page', async () => {
  for (const style of ['throw', 'reject', 'callback-empty', 'promise-empty']) {
    const { $, click, api } = await openOptions({ style, sdk: createSdk({ unlocked: true }), storage: { [SETTINGS]: { fontSize: 15 } } });
    assert.equal($('optFontSize').value, '12', style);

    api.storage.local.style = style === 'promise-empty' ? 'promise' : style;
    await click('optBtnSavePrefs');
    await click('optBtnDeactivate');
    const works = style === 'promise-empty';
    assert.equal($('optSaveToast').textContent.startsWith('Not saved'), !works, style);
    assert.equal($('optLicenseStatus').textContent === 'License cleared on this browser profile.', works, style);
  }
});

test('outside the extension (no storage API) the page still works with defaults', async () => {
  const { $, click } = await openOptions({ apiName: null, sdk: createSdk({ unlocked: true }) });
  assert.equal($('optFontSize').value, '12');
  await click('optBtnDeactivate');
  assert.deepEqual(licenseUi($), { badge: 'FREE EDITION', pro: false, resetVisible: false });
});

test('while the page is still loading, setup waits for DOMContentLoaded', async () => {
  const { $, page } = await openOptions({
    storage: { [SETTINGS]: { fontSize: 13 } },
    beforeLoad: (p) => Object.defineProperty(p.document, 'readyState', { value: 'loading', configurable: true }),
  });
  assert.equal($('optFontSize').value, '12', 'nothing read yet');

  page.document.dispatchEvent(new page.window.Event('DOMContentLoaded'));
  await flush();
  assert.equal($('optFontSize').value, '13');
});

test('evaluated without a page (no window or document) the script does nothing', () => {
  const api = createExtensionApi();
  const realm = createRealm({ chrome: api });
  runScript('options.js', realm);
  assert.deepEqual(plain(api.calls), []);
});

test('a key or a reset the browser could not save is reported, never shown as done (#66)', async () => {
  const messages = {
    en: [/^Pro is on for now, but the browser could not save your key/, /^Not cleared: .*the key is still stored here/],
    zh: [/^本次已激活 Pro，但浏览器没能保存密钥/, /^没有清除：.*密钥仍在本机/],
  };
  for (const [lang, [keyLost, notCleared]] of Object.entries(messages)) {
    const sdk = () => createSdk({ licenses: { [KEY]: VALID } });
    const entering = await openOptions({ sdk: sdk(), storage: { [LANG]: lang } });
    entering.api.storage.local.writeStyle = 'callback-empty';
    entering.$('optLicenseInput').value = KEY;
    await entering.click('optBtnVerify');
    assert.equal(licenseUi(entering.$).pro, true);
    assert.match(entering.$('optLicenseStatus').textContent, keyLost);
    assert.equal(entering.$('optLicenseStatus').className, 'status-msg err');

    const owner = await openOptions({ sdk: sdk(), storage: { [LANG]: lang, [LICENSE]: { key: KEY } } });
    owner.api.storage.local.writeStyle = 'reject';
    await owner.click('optBtnDeactivate');
    assert.match(owner.$('optLicenseStatus').textContent, notCleared);
    assert.equal(owner.$('optLicenseStatus').className, 'status-msg err');
    assert.equal(licenseUi(owner.$).resetVisible, true, 'Reset Key can be pressed again');

    owner.api.storage.local.writeStyle = 'callback';
    await owner.click('optBtnDeactivate');
    assert.deepEqual(owner.api.data[LICENSE], { unlocked: false });
    assert.equal(licenseUi(owner.$).pro, false);
  }
});

test('an owner whose saved key could not be checked is told why, and can retry with an empty field (#71)', async () => {
  const messages = {
    en: 'Network unreachable — please connect to verify your Gumroad License Key.',
    zh: '网络不可用，请联网后再验证 Gumroad 激活密钥。',
  };
  const storage = { [LICENSE]: { key: KEY } };
  for (const [lang, message] of Object.entries(messages)) {
    const { $ } = await openOptions({ sdk: createSdk({ licenses: { [KEY]: OFFLINE } }), storage: { ...storage, [LANG]: lang } });
    assert.deepEqual([$('optLicenseStatus').textContent, $('optLicenseStatus').className], [message, 'status-msg err']);
  }
  for (const licence of [undefined, { unlocked: false }]) {
    const free = await openOptions({ storage: licence && { [LICENSE]: licence } });
    assert.equal(free.$('optLicenseStatus').textContent, '');
    await free.click('optBtnVerify');
    assert.equal(free.$('optLicenseStatus').textContent, 'Please paste the Gumroad License Key from your receipt.');
  }

  const licenses = { [KEY]: OFFLINE };
  const owner = await openOptions({ sdk: createSdk({ licenses }), storage });
  await owner.click('optBtnVerify');
  assert.equal(owner.$('optLicenseStatus').textContent, messages.en);
  licenses[KEY] = VALID;
  await owner.click('optBtnVerify');
  assert.deepEqual(licenseUi(owner.$), { badge: 'PRO LIFETIME UNLOCKED', pro: true, resetVisible: true });
  assert.equal(owner.$('optLicenseStatus').className, 'status-msg ok');
  assert.equal(owner.api.data[LICENSE].key, KEY);
});

test('a check on open that fails late replaces no newer message, and says nothing after a reset (#71)', async () => {
  const answers = [];
  const sdk = { isUnlocked: () => false, verifyLicense: () => new Promise((resolve) => answers.push(resolve)) };
  const unlocked = await openOptions({ sdk, storage: { [LICENSE]: { key: KEY } } });
  unlocked.$('optLicenseInput').value = KEY;
  await unlocked.click('optBtnVerify');
  answers[1](VALID);
  await flush();
  answers[0](OFFLINE);
  await flush();
  assert.match(unlocked.$('optLicenseStatus').textContent, /^Active Gumroad Pro License verified/);

  const reset = await openOptions({ sdk, storage: { [LICENSE]: { key: KEY } } });
  await reset.click('optBtnVerify');
  resetInOptions(reset.page.window, reset.api, LICENSE);
  answers[2](OFFLINE);
  await flush();
  assert.equal(reset.$('optLicenseStatus').textContent, '');
  answers[3](VALID);
  await flush();
  assert.equal(reset.$('optLicenseStatus').textContent, 'Please paste the Gumroad License Key from your receipt.');
  assert.equal(licenseUi(reset.$).pro, false);
  assert.deepEqual(plain(reset.api.data[LICENSE]), { unlocked: false });
});
