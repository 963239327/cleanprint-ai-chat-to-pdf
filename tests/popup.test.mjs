import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPage, pageBody, createRealm, runScript, flush, closePages } from './helpers/dom.mjs';
import { createExtensionApi, callsTo, deliverMessage } from './helpers/extension-api.mjs';
import { createSdk, VALID, OFFLINE, REFUNDED, loadRealSdk, resetInOptions, storedText } from './helpers/sdk.mjs';
import { ARTICLE } from './helpers/fixtures.mjs';
import { accessibleName, unnamedControls } from './helpers/a11y.mjs';
import { englishWords } from './helpers/i18n.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SETTINGS = 'cleanprint_settings_v1';
const QUEUE = 'cleanprint_queue_v1';
const LICENSE = 'cleanprint_license_v1';
const LANG = 'cleanprint_lang_v1';
const KEY = 'ABCDEF12-3456-7890-ABCD-EF1234567890';
const ARTICLE_TAB = { id: 7, url: 'https://blog.example/post' };

const pages = [];
afterEach(() => closePages(pages));

/**
 * Opens popup.html with popup.js next to the active tab `tab`. scripting.executeScript injects the real purifier.js
 * into a page built from `tabBody`, which gets the same extension API the way content scripts do; pass `studio` to
 * stand in for the tab's window.__CleanPrintStudio instead (null: the purifier is missing). The popup's injected
 * function runs with `window.__CleanPrintStudio` pointing at the tab's purifier, and its arguments and result are
 * cloned like the browser serializes them.
 */
async function openPopup({
  storage = {},
  sdk = createSdk(),
  apiName = 'chrome',
  style = 'callback',
  tab = ARTICLE_TAB,
  tabBody = ARTICLE,
  studio,
  language,
  beforeLoad,
  settle = true,
} = {}) {
  const popup = createPage({ url: 'chrome-extension://cleanprint-test/popup.html', body: pageBody('popup.html') });
  pages.push(popup);
  const api = createExtensionApi({ storage, style, activeTab: tab });
  const ctx = { popup, api, sdk, tabPage: null };
  api.scripting.run = (details) => {
    if (details.files) {
      if (studio === undefined) {
        if (!ctx.tabPage) {
          ctx.tabPage = createPage({ url: tab.url, body: tabBody, title: 'Field Notes' });
          if (apiName) ctx.tabPage.window[apiName] = api;
          pages.push(ctx.tabPage);
        }
        for (const file of details.files) ctx.tabPage.load(file);
      }
      return [{ frameId: 0, result: null }];
    }
    popup.window.__CleanPrintStudio = studio === undefined ? ctx.tabPage.window.__CleanPrintStudio : studio;
    try {
      return [{ frameId: 0, result: structuredClone(details.func(...structuredClone(details.args))) }];
    } finally {
      delete popup.window.__CleanPrintStudio;
    }
  };
  if (apiName) popup.window[apiName] = api;
  if (sdk) popup.window.CraftLeafSDK = sdk;
  if (language !== undefined) Object.defineProperty(popup.window, 'navigator', { value: { language }, configurable: true });
  beforeLoad?.(ctx);
  popup.load('pages.js');
  popup.load('popup.js');
  if (settle) await flush();

  const $ = (id) => popup.document.getElementById(id);
  return Object.assign(ctx, {
    $,
    text: (id) => $(id).textContent,
    async click(id) {
      $(id).click();
      await flush();
    },
    async change(id, prop, value, type = 'change') {
      $(id)[prop] = value;
      $(id).dispatchEvent(new popup.window.Event(type));
      await flush();
    },
    metrics: () => [$('statusPlatform').textContent, $('metricClutter').textContent, $('metricInk').textContent, $('metricPages').textContent],
    restricted: () => !$('restrictedBanner').classList.contains('hidden') && $('btnPurify').disabled && $('btnPrint').disabled,
    feedback: () => [$('queueFeedback').textContent, $('queueFeedback').className],
  });
}

/** A stand-in for the tab's purifier that answers every call with `status` and records the calls. */
function fakeStudio(status, extra = {}) {
  const calls = [];
  const answer = (name) => (...args) => {
    calls.push([name, ...args]);
    return status;
  };
  return { calls, getStatus: answer('getStatus'), toggle: answer('toggle'), triggerPrint: answer('triggerPrint'), updateSettings: answer('updateSettings'), ...extra };
}

test('on an article tab the popup shows what the purifier measured', async () => {
  const p = await openPopup();
  assert.deepEqual(p.metrics(), ['Web Article · Local Mode', '4', '~52%', '~1p']);
  assert.equal(p.restricted(), false);
  assert.deepEqual(callsTo(p.api, 'tabs.query'), [[{ active: true, currentWindow: true }]]);
  assert.deepEqual(callsTo(p.api, 'scripting.executeScript')[0], [{ files: ['docx.js', 'purifier.js'] }]);
  assert.deepEqual(callsTo(p.api, 'scripting.executeScript')[1], [{ args: ['getStatus', null, null] }]);
});

test('Purify opens the clean reader in the tab and a second click restores the page', async () => {
  const p = await openPopup();
  await p.click('btnPurify');
  assert.equal(p.text('btnPurifyLabel'), 'Restore Original Web View');
  assert.equal(p.$('btnPurify').classList.contains('is-active'), true);
  assert.notEqual(p.tabPage.document.getElementById('cleanprint-studio-root'), null);
  assert.match(p.metrics()[3], /^~\dp$/);

  await p.click('btnPurify');
  assert.equal(p.text('btnPurifyLabel'), 'Purify Article / AI Chat');
  assert.equal(p.$('btnPurify').classList.contains('is-active'), false);
  assert.equal(p.tabPage.document.getElementById('cleanprint-studio-root'), null);
});

test('Instant Print opens the reader in the tab and prints it', async () => {
  const p = await openPopup();
  await p.click('btnPrint');
  assert.equal(p.text('btnPurifyLabel'), 'Restore Original Web View');
  assert.deepEqual(p.tabPage.runTimers(), [90]);
  assert.deepEqual(p.tabPage.printed, ['print']);
});

test('reader settings are saved and pushed to the open tab', async () => {
  const p = await openPopup();
  await p.click('btnPurify');

  await p.change('chkLowInk', 'checked', false);
  assert.equal(p.api.data[SETTINGS].lowInk, false);
  assert.equal(p.text('metricInk'), '~28%');
  assert.equal(p.tabPage.document.getElementById('cleanprint-studio-root').classList.contains('cp-low-ink'), false);

  await p.change('chkHideImages', 'checked', true);
  assert.equal(p.tabPage.document.getElementById('cleanprint-studio-root').classList.contains('cp-hide-images'), true);

  await p.change('rngFontSize', 'value', '14.5', 'input');
  assert.equal(p.text('fontSizeVal'), '14.5pt');
  assert.deepEqual(p.api.data[SETTINGS], { lowInk: false, hideImages: true, fontSize: 14.5, theme: 'standard', removeHeaderFooter: false });
  assert.equal(p.tabPage.document.querySelector('[data-cp-label="fontSize"]').textContent, '14.5pt');

  await p.change('chkLowInk', 'checked', true);
  assert.equal(p.text('metricInk'), '~52%');
});

test('settings changes on a page the popup cannot script are only saved', async () => {
  const p = await openPopup({ tab: { id: 3, url: 'chrome://extensions/' } });
  await p.change('chkLowInk', 'checked', false);
  assert.equal(p.api.data[SETTINGS].lowInk, false);
  assert.equal(p.text('metricInk'), '~28%');
  assert.equal(callsTo(p.api, 'scripting.executeScript').length, 0);
});

const PRACTICE_URL = 'https://963239327.github.io/craftleaf-studio/extensions/cleanprint/practice/';
const STORE_MSG = 'Extension stores block every extension. Open an AI chat or an article, or try the sample chat.';
const practiceShown = (p) => !p.$('btnPractice').classList.contains('hidden');

test('browser pages and tabs without a URL cannot be purified', async () => {
  for (const tab of [
    { id: 1, url: 'chrome://settings/' },
    { id: 3, url: 'about:addons' },
    { id: 4 },
    { url: 'https://blog.example/post' },
    null,
  ]) {
    const p = await openPopup({ tab });
    assert.equal(p.restricted(), true, JSON.stringify(tab));
    assert.equal(p.text('restrictedText'), 'Browser internal page detected. Switch to any web article, GitHub doc, or AI chat (ChatGPT / Claude / Copilot) to purify & print.');
    assert.equal(practiceShown(p), false, JSON.stringify(tab));
    assert.equal(callsTo(p.api, 'scripting.executeScript').length, 0);
  }
});

test('on an extension store the popup explains why and offers the practice chat (#20)', async () => {
  for (const url of ['https://chromewebstore.google.com/detail/x', 'https://chrome.google.com/webstore/detail/x',
    'https://microsoftedge.microsoft.com/addons/detail/x', 'https://addons.mozilla.org/en-US/firefox/']) {
    const p = await openPopup({ tab: { id: 2, url } });
    assert.equal(p.restricted(), true, url);
    assert.equal(p.text('restrictedText'), STORE_MSG, url);
    assert.equal(practiceShown(p), true, url);
    assert.equal(p.text('btnPractice'), 'Try it on a sample chat →');
    assert.equal(callsTo(p.api, 'scripting.executeScript').length, 0);
  }

  const p = await openPopup({ tab: { id: 2, url: 'https://chromewebstore.google.com/detail/x' } });
  await p.click('btnPractice');
  assert.deepEqual(callsTo(p.api, 'tabs.create'), [[{ url: PRACTICE_URL }]]);
  assert.equal(p.popup.closedCount, 1, 'the popup closes once the practice tab opens');

  await p.click('langBtn');
  assert.equal(p.text('restrictedText'), '扩展商店页面不允许任何扩展运行。请打开一个 AI 对话或文章页，或先用示例对话试试。');
  assert.equal(p.text('btnPractice'), '用示例对话试试 →');
});

test('isScriptableUrl allows web and file pages only; isStorePage names the extension stores', async () => {
  const p = await openPopup({ tab: null });
  const { isScriptableUrl, isStorePage } = p.popup.window.CleanPrintPages;
  for (const url of ['https://blog.example/post', 'http://localhost:8080/', 'file:///Users/me/notes.html']) {
    assert.equal(isScriptableUrl(url), true, url);
  }
  for (const url of ['', undefined, 'chrome://newtab/', 'edge://settings', 'about:blank', 'moz-extension://x/popup.html',
    'chrome-extension://x/popup.html', 'view-source:https://a.example', 'https://microsoftedge.microsoft.com/addons/detail/x',
    'ftp://files.example/a', 'data:text/html,hi', 'https://chrome.google.com/webstore']) {
    assert.equal(isScriptableUrl(url), false, String(url));
  }
  for (const url of [undefined, '', 'https://chrome.google.com/search', 'https://addons.mozilla.org.example/', 'https://microsoftedge.microsoft.com/en-us']) {
    assert.equal(isStorePage(url), false, String(url));
  }
  assert.equal(isStorePage('https://addons.mozilla.org'), true);
});

test('a tab that refuses script injection is treated as restricted', async () => {
  const styles = [
    ['throw', 'injection throws'],
    ['reject', 'injection promise rejects'],
    ['callback-empty', 'runtime.lastError during injection'],
    [(d) => (d.files ? 'callback' : 'callback-empty'), 'runtime.lastError while calling the purifier'],
    [(d) => (d.files ? 'callback' : 'throw'), 'calling the purifier throws'],
    [(d) => (d.files ? 'callback' : 'reject'), 'calling the purifier rejects'],
    [(d) => (d.files ? 'callback' : 'promise-empty'), 'no injection results'],
  ];
  for (const [style, why] of styles) {
    const p = await openPopup({
      beforeLoad: ({ api }) => {
        api.scripting.style = style;
      },
    });
    assert.equal(p.restricted(), true, why);
  }
});

test('an injection that returns no results is treated as restricted', async () => {
  const p = await openPopup({
    beforeLoad: ({ api }) => {
      const run = api.scripting.run;
      api.scripting.run = (details) => (details.files ? run(details) : []);
    },
  });
  assert.equal(p.restricted(), true);
});

test("Firefox's promise-based browser.* APIs drive the same flow", async () => {
  const p = await openPopup({ apiName: 'browser', style: 'promise' });
  assert.deepEqual(p.metrics(), ['Web Article · Local Mode', '4', '~52%', '~1p']);
  await p.click('btnPurify');
  assert.equal(p.text('btnPurifyLabel'), 'Restore Original Web View');
});

test('the popup keeps working when the tab or scripting APIs are missing', async () => {
  for (const remove of ['tabs', 'scripting']) {
    const p = await openPopup({ beforeLoad: ({ api }) => delete api[remove] });
    assert.equal(p.restricted(), true, remove);
  }
  for (const style of ['throw', 'reject', 'callback-empty', 'promise-empty']) {
    const p = await openPopup({ beforeLoad: ({ api }) => { api.tabs.style = style; } });
    assert.equal(p.restricted(), true, `tabs.query ${style}`);
  }
});

test('the tab purifier missing or answering nothing marks the tab as restricted', async () => {
  for (const studio of [null, { getStatus: 'not a function' }, fakeStudio(null)]) {
    const p = await openPopup({ studio });
    assert.equal(p.restricted(), true);
  }
});

test('incomplete status answers fall back to sensible numbers', async () => {
  const studio = fakeStudio({ active: true, platform: 'ChatGPT', pageType: 'ai-chat' });
  const p = await openPopup({ studio });
  assert.deepEqual(p.metrics(), ['ChatGPT · AI Q&A Ready', '6', '~58%', '~2p']);
  assert.equal(p.text('btnPurifyLabel'), 'Restore Original Web View');

  await p.change('chkLowInk', 'checked', false);
  assert.equal(p.text('metricInk'), '~28%');
  assert.deepEqual(studio.calls.at(-1)[0], 'updateSettings');
});

test('clicking Purify before the popup has found the tab does nothing', async () => {
  const p = await openPopup({ settle: false });
  p.$('btnPurify').click();
  await flush();
  assert.equal(p.text('btnPurifyLabel'), 'Purify Article / AI Chat');
  assert.equal(callsTo(p.api, 'scripting.executeScript').filter(([d]) => d.args?.[0] === 'toggle').length, 0);
});

test('the language follows the saved choice, else the browser language, and can be switched', async () => {
  const en = await openPopup({ language: 'en-US' });
  assert.equal(en.text('langBtn'), '中文');
  assert.equal(en.$('btnPrint').textContent.trim().endsWith('Instant Print / Save Vector PDF'), true);

  const zh = await openPopup({ language: 'zh-CN' });
  assert.equal(zh.text('langBtn'), 'EN');
  assert.equal(zh.text('btnPurifyLabel'), '一键净化网页 / AI 对话');
  assert.equal(zh.text('proLockLabel'), 'PRO · $5.99');
  assert.equal(zh.popup.document.querySelector('[data-i18n="themeAcademic"]').textContent, '🔒 学术论文衬线排版 (Pro)');

  const saved = await openPopup({ language: 'zh-CN', storage: { [LANG]: 'en' } });
  assert.equal(saved.text('langBtn'), '中文');
  const unknown = await openPopup({ language: '', storage: { [LANG]: 'fr' } });
  assert.equal(unknown.text('langBtn'), '中文');

  await en.click('langBtn');
  assert.equal(en.api.data[LANG], 'zh');
  assert.equal(en.text('langBtn'), 'EN');
  assert.equal(en.text('restrictedText'), '当前为浏览器系统内置页。请切换到任意网页文章、GitHub 文档或 ChatGPT / Claude / Copilot 对话页使用。');
  await en.click('langBtn');
  assert.equal(en.api.data[LANG], 'en');
  assert.equal(en.text('proLockLabel'), 'PRO · $5.99');
});

test('switching the language while the reader is open keeps the restore label', async () => {
  const p = await openPopup();
  await p.click('btnPurify');
  await p.click('langBtn');
  assert.equal(p.text('btnPurifyLabel'), '退出净版 · 恢复原网页');
});

test('中文 reaches the page language, the status line and the reader toolbar, and is not saved with the settings (#29)', async () => {
  const zh = await openPopup({ storage: { [LANG]: 'zh' }, studio: fakeStudio({ active: false, platform: 'ChatGPT', pageType: 'ai-chat' }) });
  assert.equal(zh.popup.document.documentElement.lang, 'zh-CN');
  assert.equal(zh.text('statusPlatform'), 'ChatGPT · AI 问答已就绪');
  assert.deepEqual(englishWords(zh.popup.document), ['EN'], 'only the switch back to English');
  assert.equal(zh.text('tierBadge'), '免费版');

  const p = await openPopup();
  assert.equal(p.popup.document.documentElement.lang, 'en');
  assert.equal(p.text('statusPlatform'), 'Web Article · Local Mode');
  await p.click('btnPurify');
  const buttons = () => [...p.tabPage.document.querySelectorAll('.cp-toolbar button')].map((b) => b.textContent);
  assert.equal(buttons().at(-1), 'Exit Reader');

  await p.click('langBtn');
  assert.equal(p.popup.document.documentElement.lang, 'zh-CN');
  assert.equal(p.text('statusPlatform'), 'Web Article · 本地模式');
  assert.equal(buttons().at(-1), '退出阅读模式', 'the open reader follows the switch');
  await p.change('chkLowInk', 'checked', false);
  assert.equal('lang' in p.api.data[SETTINGS], false);

  const zh2 = await openPopup({ storage: { [LANG]: 'zh' } });
  await zh2.click('btnPurify');
  assert.equal([...zh2.tabPage.document.querySelectorAll('.cp-toolbar button')].at(-1).textContent, '退出阅读模式');
});

test('every control has a name, in the chosen language (#30)', async () => {
  const p = await openPopup();
  assert.deepEqual(unnamedControls(p.popup.document), []);
  assert.equal(accessibleName(p.$('inpLicenseKey')), 'Gumroad License Key');
  assert.equal(accessibleName(p.$('rngFontSize')), 'Print Font Size');
  assert.equal(accessibleName(p.$('btnFooterOptions')), 'Settings & Privacy');
  assert.equal(p.$('btnFooterOptions').title, 'Settings & Privacy');

  await p.click('langBtn');
  assert.equal(accessibleName(p.$('inpLicenseKey')), 'Gumroad 激活密钥');
  assert.equal(accessibleName(p.$('btnFooterOptions')), '偏好与隐私说明');
  assert.equal(p.$('btnFooterOptions').title, '偏好与隐私说明');
});

test('a label without a translation shows its key', async () => {
  const p = await openPopup({
    beforeLoad: ({ popup }) => {
      const span = popup.document.createElement('span');
      span.id = 'futureLabel';
      span.setAttribute('data-i18n', 'futureFeature');
      popup.document.body.appendChild(span);
    },
  });
  assert.equal(p.text('futureLabel'), 'futureFeature');
});

test('free users see the unlock offer; Pro users see unlocked themes', async () => {
  const free = await openPopup();
  assert.equal(free.text('tierBadge'), 'FREE');
  assert.equal(free.$('unlockDrawer').classList.contains('hidden'), false);
  assert.equal(free.text('proLockLabel'), 'PRO · $5.99');

  const pro = await openPopup({ sdk: createSdk({ unlocked: true }) });
  assert.equal(pro.text('tierBadge'), 'PRO');
  assert.equal(pro.$('tierBadge').classList.contains('is-pro'), true);
  assert.equal(pro.text('proLockLabel'), 'PRO UNLOCKED');
  assert.equal(pro.$('proLockLabel').classList.contains('unlocked'), true);
  assert.equal(pro.$('unlockDrawer').classList.contains('hidden'), true);
  assert.deepEqual(['themeAcademic', 'themeSwiss', 'themeTwoCol', 'themeBooklet'].map((k) => pro.popup.document.querySelector(`[data-i18n="${k}"]`).textContent), [
    'Academic Serif Paper (Pro)', 'Minimalist Swiss Grid (Pro)', 'Compact 2-Column Study Sheet (Pro)', '2-Up Landscape Booklet (Pro)',
  ]);

  const proZh = await openPopup({ sdk: createSdk({ unlocked: true }), storage: { [LANG]: 'zh' } });
  assert.equal(proZh.text('proLockLabel'), 'PRO 已激活');
});

test('the buy link comes from the SDK config with a fallback to the product page', async () => {
  const config = { products: { cleanPrintPro: { checkoutUrlEn: 'https://shop.example/en', checkoutUrlZh: 'https://shop.example/zh' } } };
  const fallback = 'https://963239327.github.io/craftleaf-studio/extensions/cleanprint/#pro';
  const href = (p) => p.$('lnkBuyPro').getAttribute('href');

  const en = await openPopup({ sdk: createSdk({ config }) });
  assert.equal(href(en), 'https://shop.example/en');
  await en.click('langBtn');
  assert.equal(href(en), 'https://shop.example/zh');

  const zhOnlyEn = await openPopup({ sdk: createSdk({ config: { products: { cleanPrintPro: { checkoutUrlEn: 'https://shop.example/en' } } } }), storage: { [LANG]: 'zh' } });
  assert.equal(href(zhOnlyEn), fallback, 'no Chinese checkout: the product page, never the USD checkout');

  const noGetConfig = createSdk();
  delete noGetConfig.getConfig;
  const nullConfig = createSdk();
  nullConfig.getConfig = () => null;
  for (const sdk of [null, noGetConfig, nullConfig, createSdk({ config: {} }), createSdk({ config: { products: {} } })]) {
    assert.equal(href(await openPopup({ sdk })), fallback);
  }
});

test('the price shown is the price of the checkout the buy link opens (#13)', async () => {
  const sandbox = {};
  vm.runInNewContext(readFileSync(new URL('../src/vendor/monetization-config.js', import.meta.url), 'utf8'), { globalThis: sandbox });
  const shipped = sandbox.CRAFTLEAF_MONETIZATION;
  const prices = (p) => [p.text('proLockLabel'), p.popup.document.querySelector('[data-i18n="unlockPitch"]').textContent, p.text('lnkBuyPro')].join(' | ');

  const zh = await openPopup({ sdk: createSdk({ config: shipped }), storage: { [LANG]: 'zh' } });
  const { priceUsd, priceCny, checkoutUrlZh } = shipped.products.cleanPrintPro;
  assert.equal(zh.text('proLockLabel'), `PRO · ${checkoutUrlZh ? priceCny : priceUsd}`);
  if (!checkoutUrlZh) assert.doesNotMatch(prices(zh), /¥/, 'no Chinese checkout: no CNY price anywhere');

  const cnyCheckout = { products: { cleanPrintPro: { priceUsd: '$7.00', priceCny: '¥49', checkoutUrlZh: 'https://shop.example/zh' } } };
  const zhCny = await openPopup({ sdk: createSdk({ config: cnyCheckout }), storage: { [LANG]: 'zh' } });
  assert.equal(prices(zhCny), 'PRO · ¥49 | ¥49 一次买断终身解锁：跨标签多文章合并导出 PDF（自动生成目录）、4 款专业排版与去页眉页脚。 | 获取终身激活码 (¥49) →');
  await zhCny.click('langBtn');
  assert.equal(prices(zhCny), 'PRO · $7.00 | One-time $7.00 lifetime key — unlocks Multi-Tab PDF Queue + TOC, 4 Pro Themes & Marginless Header Remover. | Get Lifetime Key ($7.00) →');

  const noCnyPrice = { products: { cleanPrintPro: { priceUsd: '$7.00', checkoutUrlZh: 'https://shop.example/zh' } } };
  assert.equal((await openPopup({ sdk: createSdk({ config: noCnyPrice }), storage: { [LANG]: 'zh' } })).text('proLockLabel'), 'PRO · $7.00');
});

test('a saved key is re-verified on open', async () => {
  const valid = await openPopup({ sdk: createSdk({ licenses: { [KEY]: VALID } }), storage: { [LICENSE]: { key: ` ${KEY} ` } } });
  assert.equal(valid.text('tierBadge'), 'PRO');
  assert.deepEqual(valid.sdk.calls.at(-1), ['verifyLicense', 'cleanPrintPro', KEY]);

  const refunded = await openPopup({ sdk: createSdk({ licenses: { [KEY]: REFUNDED } }), storage: { [LICENSE]: { key: KEY } } });
  assert.equal(refunded.text('tierBadge'), 'FREE');
  assert.equal(refunded.api.data[LICENSE], null, 'a rejected key is forgotten');

  for (const answer of [OFFLINE, undefined]) {
    const kept = await openPopup({ sdk: createSdk({ licenses: { [KEY]: answer } }), storage: { [LICENSE]: { key: KEY } } });
    assert.deepEqual(kept.api.data[LICENSE], { key: KEY });
    assert.equal(kept.text('tierBadge'), 'FREE');
  }

  for (const [storage, sdk] of [[{ [LICENSE]: { key: 'short' } }, createSdk()], [{ [LICENSE]: { key: 42 } }, createSdk()], [{ [LICENSE]: { key: KEY } }, null]]) {
    const skipped = await openPopup({ storage, sdk });
    assert.equal(sdk?.calls.some((c) => c[0] === 'verifyLicense') ?? false, false);
    assert.equal(skipped.text('tierBadge'), 'FREE');
  }
});

test('saved settings are shown; Pro-only ones are reset for free users', async () => {
  const stored = { lowInk: false, hideImages: true, fontSize: 15, theme: 'booklet-2up', removeHeaderFooter: true };
  const free = await openPopup({ storage: { [SETTINGS]: stored } });
  assert.equal(free.$('chkLowInk').checked, false);
  assert.equal(free.$('chkHideImages').checked, true);
  assert.equal(free.$('rngFontSize').value, '15');
  assert.equal(free.text('fontSizeVal'), '15pt');
  assert.equal(free.$('selTheme').value, 'standard');
  assert.equal(free.$('chkRemoveHeaderFooter').checked, false);

  const pro = await openPopup({ sdk: createSdk({ unlocked: true }), storage: { [SETTINGS]: stored } });
  assert.equal(pro.$('selTheme').value, 'booklet-2up');
  assert.equal(pro.$('chkRemoveHeaderFooter').checked, true);

  const blank = await openPopup({ sdk: createSdk({ unlocked: true }), storage: { [SETTINGS]: { fontSize: 0, theme: '' } } });
  assert.equal(blank.$('rngFontSize').value, '12');
  assert.equal(blank.text('fontSizeVal'), '12pt');
  assert.equal(blank.$('selTheme').value, 'standard');

  const freeDefaultTheme = await openPopup({ storage: { [SETTINGS]: { theme: 'standard' } } });
  assert.equal(freeDefaultTheme.$('selTheme').value, 'standard');
});

test('a saved Pro theme and header remover survive reopening the popup while the key is re-checked (#28)', async () => {
  let release;
  const sdk = createSdk();
  sdk.verifyLicense = () => new Promise((resolve) => { release = resolve; });
  const stored = { lowInk: true, hideImages: false, fontSize: 12, theme: 'academic-serif', removeHeaderFooter: true };
  const p = await openPopup({ sdk, storage: { [SETTINGS]: stored, [LICENSE]: { key: KEY } } });
  assert.equal(p.text('tierBadge'), 'FREE');
  assert.equal(p.$('selTheme').value, 'standard');
  assert.equal(p.$('chkRemoveHeaderFooter').checked, false);

  await p.click('btnPurify');
  const root = () => p.tabPage.document.getElementById('cleanprint-studio-root');
  const pageRule = () => p.tabPage.document.getElementById('cleanprint-studio-style').textContent;
  assert.equal(root().classList.contains('cp-theme-standard'), true, 'unverified, the reader stays free');
  await p.change('chkLowInk', 'checked', false);
  assert.deepEqual(p.api.data[SETTINGS], { ...stored, lowInk: false }, 'a save before the check keeps the Pro choices');

  release(VALID);
  await flush();
  assert.equal(p.text('tierBadge'), 'PRO');
  assert.equal(p.$('selTheme').value, 'academic-serif');
  assert.equal(p.$('chkRemoveHeaderFooter').checked, true);
  await p.click('btnPrint');
  assert.equal(root().classList.contains('cp-theme-academic-serif'), true);
  assert.match(pageRule(), /^@page \{ margin: 0mm; \}/);
});

test('Pro themes and header removal ask free users for a key instead', async () => {
  const p = await openPopup();
  await p.change('selTheme', 'value', 'academic-serif');
  assert.equal(p.$('selTheme').value, 'standard');
  assert.deepEqual(p.feedback(), ['Paste your $5.99 Gumroad License Key below to unlock Multi-Tab Queue & Pro Themes.', 'feedback-line warn']);
  assert.equal(p.popup.document.activeElement, p.$('inpLicenseKey'));

  await p.change('chkRemoveHeaderFooter', 'checked', true);
  assert.equal(p.$('chkRemoveHeaderFooter').checked, false);
  assert.equal(callsTo(p.api, 'storage.set').length, 0);

  await p.change('selTheme', 'value', 'standard');
  assert.equal(p.api.data[SETTINGS].theme, 'standard', 'the free theme can still be picked');
});

test('Pro users can switch themes and remove browser headers', async () => {
  const p = await openPopup({ sdk: createSdk({ unlocked: true }) });
  await p.click('btnPurify');
  await p.change('selTheme', 'value', 'study-two-col');
  await p.change('chkRemoveHeaderFooter', 'checked', true);

  assert.equal(p.api.data[SETTINGS].theme, 'study-two-col');
  assert.equal(p.api.data[SETTINGS].removeHeaderFooter, true);
  const root = p.tabPage.document.getElementById('cleanprint-studio-root');
  assert.equal(root.classList.contains('cp-theme-study-two-col'), true);
  assert.match(p.tabPage.document.getElementById('cleanprint-studio-style').textContent, /^@page \{ margin: 0mm; \}/);
});

test('Clip Tab adds the page to the print queue for Pro users', async () => {
  const p = await openPopup({ sdk: createSdk({ unlocked: true }) });
  await p.click('btnClipTab');

  const queue = p.api.data[QUEUE];
  assert.equal(queue.length, 1);
  assert.equal(queue[0].title, 'Field Notes on Vector PDFs');
  assert.equal(queue[0].url, 'https://blog.example/post');
  assert.equal(p.text('queueCountBadge'), '1');
  assert.deepEqual(p.feedback(), ['Clipped to Print Queue! Total items: 1', 'feedback-line']);
  assert.deepEqual(callsTo(p.api, 'runtime.sendMessage'), [[{ type: 'SYNC_BADGE' }]]);
});

test('Clip Tab takes only the highlighted text when there is a selection', async () => {
  const p = await openPopup({ sdk: createSdk({ unlocked: true }), storage: { [LANG]: 'zh' } });
  const { document, window } = p.tabPage;
  const range = document.createRange();
  range.selectNodeContents(document.querySelectorAll('article p')[1]);
  window.getSelection().addRange(range);

  await p.click('btnClipTab');
  const [clip] = p.api.data[QUEUE];
  assert.equal(clip.title, 'Field Notes on Vector PDFs (Selected Excerpt)');
  assert.deepEqual(clip.blocks.map((b) => b.text), ['Vector PDFs keep text selectable and sharp at any zoom level, which matters for long technical reading.']);
  assert.deepEqual(p.feedback(), ['已截取选中内容入队！当前共 1', 'feedback-line']);
});

test('Clip Tab fills the queue to 40, then refuses the 41st clip and keeps every clip; a corrupted queue is replaced (#39)', async () => {
  const old = Array.from({ length: 39 }, (_, i) => ({ id: `old_${i}`, title: `Old ${i}`, blocks: [] }));
  const full = await openPopup({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: old } });
  assert.equal(full.text('queueCountBadge'), '39');
  await full.click('btnClipTab');
  assert.deepEqual(full.feedback(), ['Clipped to Print Queue! Total items: 40', 'feedback-line']);
  const queue = full.api.data[QUEUE];
  assert.equal(queue[39].title, 'Field Notes on Vector PDFs');
  await full.click('btnClipTab');
  assert.deepEqual(full.feedback(), ['Queue is full (40 clips). Remove one in Queue & TOC first; nothing was replaced.', 'feedback-line warn']);
  assert.equal(full.text('queueCountBadge'), '40');
  assert.equal(full.api.data[QUEUE], queue, 'the stored queue is not rewritten');
  assert.deepEqual(full.api.data[QUEUE].map((c) => c.id).slice(0, 39), old.map((c) => c.id), 'the oldest clip is still there');

  const zh = await openPopup({ language: 'zh-CN', sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: queue } });
  await zh.click('btnClipTab');
  assert.deepEqual(zh.feedback(), ['队列已满（40 条）。请先在「合并打印台」里移除一条；现有内容没有被替换。', 'feedback-line warn']);
  assert.equal(zh.api.data[QUEUE].length, 40);

  const corrupted = await openPopup({ sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: 'oops' } });
  assert.equal(corrupted.text('queueCountBadge'), '0');
  await corrupted.click('btnClipTab');
  assert.equal(corrupted.api.data[QUEUE].length, 1);
});

test('Clip Tab says so when the browser could not store the clip, and the queue and count stay (#54)', async () => {
  const messages = { en: 'Not saved: the queue is out of space. Print or remove a clip first.', 'zh-CN': '没有保存：队列空间已满。请先打印或移除一条剪藏。' };
  for (const [language, style] of [['en', 'throw'], ['zh-CN', 'reject'], ['en', 'callback-empty']]) {
    const p = await openPopup({ language, sdk: createSdk({ unlocked: true }), storage: { [QUEUE]: [{ id: 'a', blocks: [] }] } });
    p.api.storage.local.writeStyle = style;
    await p.click('btnClipTab');
    assert.deepEqual(p.feedback(), [messages[language], 'feedback-line warn'], style);
    assert.equal(p.text('queueCountBadge'), '1', style);
    assert.equal(p.api.data[QUEUE].length, 1, style);
    assert.deepEqual(callsTo(p.api, 'runtime.sendMessage'), [], style);
  }
});

test('Clip Tab explains why nothing was clipped', async () => {
  const free = await openPopup();
  await free.click('btnClipTab');
  assert.deepEqual(free.feedback(), ['Paste your $5.99 Gumroad License Key below to unlock Multi-Tab Queue & Pro Themes.', 'feedback-line warn']);
  assert.equal(free.popup.document.activeElement, free.$('inpLicenseKey'));

  const restricted = await openPopup({ sdk: createSdk({ unlocked: true }), tab: { id: 2, url: 'edge://settings' } });
  await restricted.click('btnClipTab');
  assert.equal(restricted.feedback()[0], 'Browser internal page detected. Switch to any web article, GitHub doc, or AI chat (ChatGPT / Claude / Copilot) to purify & print.');
  const store = await openPopup({ sdk: createSdk({ unlocked: true }), tab: { id: 2, url: 'https://microsoftedge.microsoft.com/addons/detail/x' } });
  await store.click('btnClipTab');
  assert.equal(store.feedback()[0], STORE_MSG);

  const blank = await openPopup({ sdk: createSdk({ unlocked: true }), tabBody: '<div></div>' });
  await blank.click('btnClipTab');
  assert.deepEqual(blank.feedback(), ['Could not extract readable blocks from this tab.', 'feedback-line warn']);

  for (const extractClip of [() => null, () => ({ ok: true })]) {
    const odd = await openPopup({ sdk: createSdk({ unlocked: true }), studio: fakeStudio({ active: false }, { extractClip }) });
    await odd.click('btnClipTab');
    assert.equal(odd.feedback()[0], 'Could not extract readable blocks from this tab.');
  }
  assert.equal(blank.api.data[QUEUE], undefined);

  const zh = await openPopup({ sdk: createSdk({ unlocked: true }), tabBody: '<div></div>', storage: { [LANG]: 'zh' } });
  await zh.click('btnClipTab');
  assert.equal(zh.feedback()[0], '无法从此标签页提取可读内容。');
});

test('after unlocking in the popup, + Queue PDF in the reader queues the page through the background', async () => {
  const p = await openPopup({ sdk: createSdk({ licenses: { [KEY]: VALID } }) });
  runScript('background.js', createRealm({ chrome: p.api }, { withSelf: true }));
  p.api.runtime.messageHandler = (msg) => deliverMessage(p.api, msg);

  p.$('inpLicenseKey').value = KEY;
  await p.click('btnVerifyKey');
  await p.click('btnPurify');
  const toolbar = p.tabPage.document.querySelector('.cp-toolbar');
  [...toolbar.querySelectorAll('button')].find((b) => b.textContent === '+ Queue PDF').click();
  await flush();

  assert.equal(toolbar.querySelector('.cp-tb-feedback').textContent, 'Queued (1)');
  assert.deepEqual(p.api.data[QUEUE].map((c) => c.title), ['Field Notes on Vector PDFs']);
  assert.equal(callsTo(p.api, 'action.setBadgeText').at(-1)[0].text, '1');
});

test('Clip Tab still saves the clip when the badge cannot be synced', async () => {
  const p = await openPopup({ sdk: createSdk({ unlocked: true }), beforeLoad: ({ api }) => delete api.runtime.sendMessage });
  await p.click('btnClipTab');
  assert.equal(p.api.data[QUEUE].length, 1);
});

test('Unlock verifies the key, saves it and turns on Pro', async () => {
  const p = await openPopup({ sdk: createSdk({ licenses: { [KEY]: VALID } }) });
  p.$('inpLicenseKey').value = `  ${KEY}  `;
  await p.click('btnVerifyKey');

  assert.deepEqual(p.sdk.calls.at(-1), ['verifyLicense', 'cleanPrintPro', KEY, { keyPrefix: 'CLEANPRO' }]);
  assert.deepEqual(p.api.data[LICENSE], { key: KEY, mode: 'gumroad', cachedAt: '2026-12-06T12:30:00.000Z' });
  assert.equal(p.text('licenseMsg'), 'Pro Studio Unlocked! Lifetime features active.');
  assert.equal(p.$('licenseMsg').className, 'license-msg ok');
  assert.deepEqual(p.feedback(), ['Pro Studio Unlocked! Lifetime features active.', 'feedback-line']);
  assert.equal(p.text('tierBadge'), 'PRO');
  assert.deepEqual(p.api.data[SETTINGS], { lowInk: true, hideImages: false, fontSize: 12, theme: 'standard', removeHeaderFooter: false });

  const stored = { lowInk: true, hideImages: false, fontSize: 12, theme: 'minimalist-swiss', removeHeaderFooter: true };
  const back = await openPopup({ sdk: createSdk({ licenses: { [KEY]: VALID } }), storage: { [SETTINGS]: stored } });
  back.$('inpLicenseKey').value = KEY;
  await back.click('btnVerifyKey');
  assert.equal(back.$('selTheme').value, 'minimalist-swiss', 'unlocking again brings back the saved Pro theme');
  assert.equal(back.$('chkRemoveHeaderFooter').checked, true);
  assert.deepEqual(back.api.data[SETTINGS], stored);
});

test('Unlock rejects unknown and unverifiable keys', async () => {
  const p = await openPopup({ sdk: createSdk({ licenses: { 'NO-ANSWER-1': undefined } }) });
  for (const key of ['WRONG-KEY-1', 'NO-ANSWER-1']) {
    p.$('inpLicenseKey').value = key;
    await p.click('btnVerifyKey');
    assert.equal(p.text('licenseMsg'), 'Invalid or refunded Gumroad License Key (XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX).', JSON.stringify(key));
    assert.equal(p.$('licenseMsg').className, 'license-msg err');
  }
  assert.equal(p.api.data[LICENSE], undefined);

  const noSdk = await openPopup({ sdk: null, storage: { [LANG]: 'zh' } });
  noSdk.$('inpLicenseKey').value = KEY;
  await noSdk.click('btnVerifyKey');
  assert.equal(noSdk.text('licenseMsg'), 'Gumroad 激活密钥无效或已退款，请核对订单回执上的 License Key');
});

test('a chat read only in part shows a warning in the popup (#49)', async () => {
  const warned = async (tabBody) => {
    const p = await openPopup({ tab: { id: 7, url: 'https://claude.ai/chat/1' }, tabBody });
    return !p.$('chatIncomplete').classList.contains('hidden');
  };
  const prompt = '<div data-testid="user-message">Why?</div>';
  assert.equal(await warned(prompt), true);
  assert.equal(await warned(`${prompt}<div data-testid="assistant-message"><p>Because.</p></div>`), false);
});

test('an unreachable licence server is not reported as a bad key, on Unlock or on open (#50)', async () => {
  const messages = {
    en: 'Network unreachable — please connect to verify your Gumroad License Key.',
    zh: '网络不可用，请联网后再验证 Gumroad 激活密钥。',
  };
  for (const [lang, message] of Object.entries(messages)) {
    const sdk = () => createSdk({ licenses: { [KEY]: OFFLINE, 'REFUNDED-KEY-1': REFUNDED } });
    const entering = await openPopup({ sdk: sdk(), storage: { [LANG]: lang } });
    entering.$('inpLicenseKey').value = KEY;
    await entering.click('btnVerifyKey');
    assert.equal(entering.text('licenseMsg'), message);
    assert.equal(entering.$('licenseMsg').className, 'license-msg err');
    entering.$('inpLicenseKey').value = 'REFUNDED-KEY-1';
    await entering.click('btnVerifyKey');
    assert.match(entering.text('licenseMsg'), /refunded|已退款/);

    const owner = await openPopup({ sdk: sdk(), storage: { [LANG]: lang, [LICENSE]: { key: KEY } } });
    assert.equal(owner.text('licenseMsg'), message);
    assert.equal(owner.$('unlockDrawer').classList.contains('hidden'), false, 'the message is in sight');
  }
});

test('opening the popup removes the key an earlier Reset Key left behind (#51)', async () => {
  const cache = 'craftleaf_gumroad_key_v3_cleanPrintPro';
  const left = async (licence) => {
    const p = await openPopup({ storage: { [LICENSE]: licence }, beforeLoad: ({ popup }) => popup.window.localStorage.setItem(cache, KEY) });
    return p.popup.window.localStorage.getItem(cache);
  };
  assert.equal(await left({ unlocked: false }), null);
  assert.equal(await left({ key: KEY }), KEY, 'a buyer who did not reset keeps the key');
});

test('Queue & TOC opens the queue studio and closes the popup', async () => {
  const p = await openPopup();
  await p.click('btnOpenQueue');
  assert.deepEqual(callsTo(p.api, 'tabs.create'), [[{ url: 'chrome-extension://cleanprint-test/queue-studio.html' }]]);
  assert.equal(p.popup.closedCount, 1);

  const noTabs = await openPopup({ beforeLoad: ({ api }) => delete api.tabs });
  await noTabs.click('btnOpenQueue');
  assert.equal(noTabs.popup.closedCount, 0);

  const noClose = await openPopup({ beforeLoad: ({ popup }) => Object.defineProperty(popup.window, 'close', { value: undefined }) });
  await noClose.click('btnOpenQueue');
  assert.equal(callsTo(noClose.api, 'tabs.create').length, 1);
});

test('both settings buttons open the options page, with a tab fallback', async () => {
  const p = await openPopup();
  await p.click('btnOpenOptions');
  await p.click('btnFooterOptions');
  assert.equal(callsTo(p.api, 'runtime.openOptionsPage').length, 2);

  const fallback = await openPopup({ beforeLoad: ({ api }) => delete api.runtime.openOptionsPage });
  await fallback.click('btnOpenOptions');
  assert.deepEqual(callsTo(fallback.api, 'tabs.create'), [[{ url: 'chrome-extension://cleanprint-test/options.html' }]]);

  const neither = await openPopup({ beforeLoad: ({ api }) => { delete api.runtime.openOptionsPage; delete api.tabs; } });
  const callsBefore = neither.api.calls.length;
  await neither.click('btnFooterOptions');
  assert.equal(neither.api.calls.length, callsBefore, 'nothing to open it with: the click is a no-op');
});

test('opened outside the extension the popup shows defaults and its buttons do nothing', async () => {
  const p = await openPopup({ apiName: null });
  assert.equal(p.restricted(), true);
  assert.equal(p.text('queueCountBadge'), '0');
  await p.click('btnOpenOptions');
  await p.click('btnOpenQueue');
  await p.click('langBtn');
  assert.equal(p.text('langBtn'), 'EN');
  assert.equal(p.popup.closedCount, 0);
});

test('storage failures fall back to defaults', async () => {
  for (const style of ['throw', 'reject', 'callback-empty', 'promise-empty']) {
    const p = await openPopup({ storage: { [SETTINGS]: { fontSize: 15 }, [QUEUE]: [{ id: 'a' }] },
      beforeLoad: ({ api }) => { api.storage.local.style = style; } });
    assert.equal(p.$('rngFontSize').value, '12', style);
    assert.equal(p.text('queueCountBadge'), '0', style);

    p.api.storage.local.writeStyle = style === 'callback-empty' || style === 'promise-empty' ? 'promise' : style;
    await p.click('langBtn');
    assert.equal(p.text('langBtn'), 'EN', style);
  }
});

test('while the popup is still loading, setup waits for DOMContentLoaded', async () => {
  const p = await openPopup({
    storage: { [QUEUE]: [{ id: 'a' }, { id: 'b' }] },
    beforeLoad: ({ popup }) => Object.defineProperty(popup.document, 'readyState', { value: 'loading', configurable: true }),
  });
  assert.equal(p.text('queueCountBadge'), '0');
  p.popup.document.dispatchEvent(new p.popup.window.Event('DOMContentLoaded'));
  await flush();
  assert.equal(p.text('queueCountBadge'), '2');
});

test('evaluated without a page (no window or document) the popup does nothing; the URL checks still load', () => {
  const api = createExtensionApi();
  const realm = createRealm({ chrome: api });
  runScript('pages.js', realm);
  runScript('popup.js', realm);
  assert.equal(realm.CleanPrintPages.isScriptableUrl('https://a.example/'), true);
  assert.deepEqual(api.calls, []);
});

test('one rating ask after the third export, for the store of the running browser only (#35)', async () => {
  const EXPORTS = 'cleanprint_exports_v1';
  const RATING = 'cleanprint_rating_v1';
  const firefox = ({ api }) => { api.runtime.getURL = (path) => `moz-extension://cleanprint-test/${path}`; };
  const edge = ({ popup }) => Object.defineProperty(popup.window, 'navigator', {
    value: { language: 'en-US', userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0' }, configurable: true,
  });
  const shown = (p) => !p.$('rateAsk').classList.contains('hidden');
  const follow = (p) => {
    const ev = new p.popup.window.MouseEvent('click', { bubbles: true, cancelable: true });
    p.$('lnkRate').addEventListener('click', (e) => e.preventDefault());
    p.$('lnkRate').dispatchEvent(ev);
  };

  const early = await openPopup({ storage: { [EXPORTS]: 2 }, beforeLoad: firefox });
  assert.equal(shown(early), false);
  assert.equal(early.api.data[RATING], undefined);

  const ff = await openPopup({ apiName: 'browser', style: 'promise', storage: { [EXPORTS]: 3 }, beforeLoad: firefox });
  assert.equal(shown(ff), true);
  assert.equal(ff.$('lnkRate').href, 'https://addons.mozilla.org/firefox/addon/cleanprint-ai-chat-to-pdf/reviews/');
  assert.equal(ff.text('lnkRate'), 'Enjoying CleanPrint? Rate it in the store →');
  assert.equal(accessibleName(ff.$('btnRateDismiss')), 'Dismiss');
  assert.equal(ff.api.data[RATING], 'shown', 'counted as shown at once: it never returns');
  follow(ff);
  await flush();
  assert.equal(ff.api.data[RATING], 'clicked');
  assert.equal(shown(ff), false);

  const again = await openPopup({ storage: { [EXPORTS]: 9, [RATING]: 'shown' }, beforeLoad: firefox });
  assert.equal(shown(again), false);

  const ms = await openPopup({ storage: { [EXPORTS]: 4 }, beforeLoad: edge });
  assert.equal(ms.$('lnkRate').href, 'https://microsoftedge.microsoft.com/addons/detail/niahhcohdbfbndndfabaffkojngfldag');
  await ms.click('btnRateDismiss');
  assert.equal(ms.api.data[RATING], 'dismissed');
  assert.equal(shown(ms), false);

  for (const opts of [{}, { language: 'en-US' }]) {
    const chrome = await openPopup({ storage: { [EXPORTS]: 12 }, ...opts });
    assert.equal(shown(chrome), false, 'no public Chrome listing: no ask');
    assert.equal(chrome.api.data[RATING], undefined);
  }

  const zh = await openPopup({ language: 'zh-CN', storage: { [EXPORTS]: 3 }, beforeLoad: firefox });
  assert.equal(zh.text('lnkRate'), '觉得 CleanPrint 好用？去商店给个评分 →');
  assert.equal(accessibleName(zh.$('btnRateDismiss')), '关闭提示');
  assert.deepEqual(unnamedControls(zh.popup.document), []);
});

test('a reset in Options while the popup waits for Gumroad leaves no key and no Pro (#65)', async () => {
  let gumroad;
  const { popup, api, $ } = await openPopup({
    sdk: null,
    storage: { [LICENSE]: { key: KEY } },
    beforeLoad: (ctx) => { gumroad = loadRealSdk(ctx.popup, { waiting: [] }); },
  });
  const locked = $('tierBadge').className;
  resetInOptions(popup.window, api, LICENSE);
  gumroad.waiting.shift()();
  await flush(20);
  assert.equal($('tierBadge').className, locked);
  assert.equal(storedText(popup.window, api).includes(KEY), false);
});

test('a valid key the browser could not save is reported, since Pro is gone on the next open (#66)', async () => {
  const messages = {
    en: 'Pro is on for now, but the browser could not save your key. Remove a clip to free space, then enter the key again.',
    zh: '本次已激活 Pro，但浏览器没能保存密钥。请先移除一条剪藏腾出空间，再重新输入密钥。',
  };
  for (const [lang, style] of [['en', 'callback-empty'], ['zh', 'reject'], ['en', 'throw']]) {
    const p = await openPopup({ sdk: null, storage: { [LANG]: lang }, beforeLoad: (ctx) => loadRealSdk(ctx.popup) });
    p.api.storage.local.writeStyle = style;
    p.$('inpLicenseKey').value = KEY;
    await p.click('btnVerifyKey');
    await flush(20);
    assert.equal(p.text('tierBadge'), 'PRO', style);
    assert.deepEqual(p.feedback(), [messages[lang], 'feedback-line warn'], style);

    const saved = Object.fromEntries(Object.entries(p.popup.window.localStorage));
    const again = await openPopup({ sdk: null, storage: p.api.data, beforeLoad: (ctx) => loadRealSdk(ctx.popup, { saved }) });
    await flush(20);
    assert.notEqual(again.text('tierBadge'), 'PRO', 'the next open has no saved key to check');
  }
});

test('messages follow the 中文 / EN button (#69)', async () => {
  const sdk = createSdk({ licenses: { [KEY]: OFFLINE, 'REFUNDED-KEY-1': REFUNDED, 'GOOD-KEY-1': VALID } });
  const p = await openPopup({ sdk, storage: { [LICENSE]: { key: KEY } } });
  const bothWays = async (id, en, zh) => {
    assert.match(p.text(id), en);
    const className = p.$(id).className;
    await p.click('langBtn');
    assert.match(p.text(id), zh);
    assert.equal(p.$(id).className, className);
    await p.click('langBtn');
    assert.match(p.text(id), en);
  };
  await bothWays('licenseMsg', /^Network unreachable/, /^网络不可用/);
  p.$('inpLicenseKey').value = 'REFUNDED-KEY-1';
  await p.click('btnVerifyKey');
  await bothWays('licenseMsg', /^Invalid or refunded/, /无效或已退款/);
  await p.click('btnClipTab');
  await bothWays('queueFeedback', /^Paste your \$5\.99/, /^请在下方粘贴/);
  p.$('inpLicenseKey').value = 'GOOD-KEY-1';
  await p.click('btnVerifyKey');
  await bothWays('queueFeedback', /^Pro Studio Unlocked/, /^Pro 专业/);
  await p.click('btnClipTab');
  await bothWays('queueFeedback', /Total items: 1$/, /当前共 1$/);
});

test('Unlock with an empty field retries the saved key, or asks for one (#67)', async () => {
  const messages = { en: 'Please paste the Gumroad License Key from your receipt.', zh: '请粘贴 Gumroad 收据里的激活密钥。' };
  for (const [lang, message] of Object.entries(messages)) {
    for (const licence of [undefined, { unlocked: false }, { key: 'short' }]) {
      const free = await openPopup({ storage: { [LANG]: lang, ...(licence && { [LICENSE]: licence }) } });
      free.$('inpLicenseKey').value = '   ';
      await free.click('btnVerifyKey');
      assert.equal(free.text('licenseMsg'), message, JSON.stringify(licence));
      assert.equal(free.$('licenseMsg').className, 'license-msg err');
      assert.equal(free.sdk.calls.some(([name]) => name === 'verifyLicense'), false, 'nothing is sent');
    }
  }

  const licenses = { [KEY]: OFFLINE };
  const owner = await openPopup({ sdk: createSdk({ licenses }), storage: { [LICENSE]: { key: KEY } } });
  await owner.click('btnVerifyKey');
  assert.match(owner.text('licenseMsg'), /^Network unreachable/);
  licenses[KEY] = VALID;
  await owner.click('btnVerifyKey');
  assert.equal(owner.text('tierBadge'), 'PRO');
  assert.equal(owner.api.data[LICENSE].key, KEY);
  assert.deepEqual(owner.feedback(), ['Pro Studio Unlocked! Lifetime features active.', 'feedback-line']);
});

test('a reset in Options while Unlock retries the saved key is not undone (#67)', async () => {
  let gumroad;
  const p = await openPopup({
    sdk: null,
    storage: { [LICENSE]: { key: KEY } },
    beforeLoad: (ctx) => { gumroad = loadRealSdk(ctx.popup, { waiting: [] }); },
  });
  await p.click('btnVerifyKey');
  assert.equal(gumroad.waiting.length, 2, 'the check on open and the retry');
  resetInOptions(p.popup.window, p.api, LICENSE);
  for (const answer of gumroad.waiting) answer();
  await flush(20);
  assert.equal(p.text('tierBadge'), 'FREE');
  assert.equal(p.text('licenseMsg'), 'Please paste the Gumroad License Key from your receipt.');
  assert.equal(storedText(p.popup.window, p.api).includes(KEY), false);
});

test('an owner whose saved key could not be checked is told at the top; nobody else is (#68)', async () => {
  const messages = {
    en: 'Network unreachable — please connect to verify your Gumroad License Key.',
    zh: '网络不可用，请联网后再验证 Gumroad 激活密钥。',
  };
  const notice = (p) => (p.$('licenseNotice').classList.contains('hidden') ? null : p.text('licenseNotice'));
  const licenses = { [KEY]: OFFLINE, 'REFUNDED-KEY-1': REFUNDED };
  const open = (lang, licence) => openPopup({ sdk: createSdk({ licenses }), storage: { [LANG]: lang, ...(licence && { [LICENSE]: licence }) } });
  for (const [lang, other] of [['en', 'zh'], ['zh', 'en']]) {
    const owner = await open(lang, { key: KEY });
    assert.equal(notice(owner), messages[lang]);
    await owner.click('langBtn');
    assert.equal(notice(owner), messages[other]);

    const free = await open(lang);
    assert.equal(notice(free), null);
    free.$('inpLicenseKey').value = KEY;
    await free.click('btnVerifyKey');
    assert.equal(notice(free), null, 'a key typed offline is answered beside the field');
    assert.equal(notice(await open(lang, { unlocked: false })), null);
    assert.equal(notice(await open(lang, { key: 'REFUNDED-KEY-1' })), null);
  }

  const owner = await open('en', { key: KEY });
  await owner.click('btnVerifyKey');
  assert.equal(notice(owner), messages.en, 'still offline');
  owner.$('inpLicenseKey').value = 'REFUNDED-KEY-1';
  await owner.click('btnVerifyKey');
  assert.equal(notice(owner), null, 'Gumroad answered');

  const back = await open('en', { key: KEY });
  licenses[KEY] = VALID;
  await back.click('btnVerifyKey');
  assert.equal(back.text('tierBadge'), 'PRO');
  assert.equal(notice(back), null);
});

test('a check on open that fails after the owner has unlocked shows no notice (#68)', async () => {
  const sdk = createSdk({ licenses: { 'GOOD-KEY-1': VALID } });
  const { verifyLicense } = sdk;
  let failOpenCheck;
  sdk.verifyLicense = (id, key, options) => (options ? verifyLicense(id, key, options) : new Promise((resolve) => { failOpenCheck = () => resolve(OFFLINE); }));
  const p = await openPopup({ sdk, storage: { [LICENSE]: { key: KEY } } });
  p.$('inpLicenseKey').value = 'GOOD-KEY-1';
  await p.click('btnVerifyKey');
  failOpenCheck();
  await flush();
  assert.equal(p.text('tierBadge'), 'PRO');
  assert.equal(p.$('licenseNotice').classList.contains('hidden'), true);
});
