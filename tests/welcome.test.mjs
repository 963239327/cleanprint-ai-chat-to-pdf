import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createPage, pageBody, flush, closePages } from './helpers/dom.mjs';
import { createExtensionApi, callsTo } from './helpers/extension-api.mjs';

const LANG = 'cleanprint_lang_v1';
const PRACTICE_URL = 'https://963239327.github.io/craftleaf-studio/extensions/cleanprint/practice/';

const pages = [];
afterEach(() => closePages(pages));

/** Opens welcome.html with pages.js and welcome.js, as the browser does on first install (#20). */
async function openWelcome({ storage = {}, apiName = 'chrome', style = 'callback', language = 'en-US', firefox = false } = {}) {
  const page = createPage({ url: 'chrome-extension://cleanprint-test/welcome.html', body: pageBody('welcome.html') });
  pages.push(page);
  const api = createExtensionApi({ storage, style });
  if (firefox) api.runtime.getURL = (path) => `moz-extension://cleanprint-test/${path}`;
  page.window[apiName] = api;
  Object.defineProperty(page.window, 'navigator', { value: { language }, configurable: true });
  page.load('pages.js');
  page.load('welcome.js');
  await flush();
  const $ = (id) => page.document.getElementById(id);
  return { page, api, $, text: (id) => $(id).textContent.trim(), doc: page.document };
}

test('the welcome page teaches pinning, the practice chat and the two clicks, in English by default', async () => {
  const w = await openWelcome();
  assert.equal(w.doc.title, 'Welcome to CleanPrint');
  assert.equal(w.doc.documentElement.lang, 'en');
  assert.equal(w.doc.querySelector('h1').textContent, 'CleanPrint is ready');
  assert.match(w.text('pinText'), /puzzle-piece icon in the toolbar, then the pin next to CleanPrint/);
  assert.equal(w.$('practiceLink').getAttribute('href'), PRACTICE_URL);
  assert.equal(w.$('practiceLink').getAttribute('target'), '_blank');
  assert.equal(w.text('practiceLink'), 'Try it on a sample chat');
  assert.equal(w.text('langBtn'), '中文');
  assert.equal(w.doc.querySelectorAll('.steps li').length, 3);
  assert.deepEqual(callsTo(w.api, 'storage.get'), [[[LANG]]]);
});

test('the welcome page loads only the extension\'s own files', () => {
  const html = pageBody('welcome.html');
  const srcs = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs.filter((u) => /^[a-z]+:|^\/\//i.test(u)), []);
});

test('Firefox users get the Firefox pin step, read from the extension URL', async () => {
  const w = await openWelcome({ apiName: 'browser', style: 'promise', firefox: true });
  assert.match(w.text('pinText'), /Extensions button \(the puzzle piece\).*Pin to Toolbar/);
});

test('the language follows the popup: the saved choice first, else the browser language', async () => {
  const zh = await openWelcome({ language: 'zh-CN' });
  assert.equal(zh.doc.title, '欢迎使用 CleanPrint');
  assert.equal(zh.doc.documentElement.lang, 'zh-CN');
  assert.equal(zh.text('practiceLink'), '用示例对话试试');
  assert.match(zh.text('pinText'), /拼图图标/);
  assert.equal(zh.text('langBtn'), 'EN');
  assert.equal(zh.$('langBtn').lang, 'en');

  const ffZh = await openWelcome({ language: 'zh-TW', firefox: true });
  assert.match(ffZh.text('pinText'), /固定到工具栏/);

  const saved = await openWelcome({ language: 'zh-CN', storage: { [LANG]: 'en' } });
  assert.equal(saved.doc.title, 'Welcome to CleanPrint');
  const savedZh = await openWelcome({ storage: { [LANG]: 'zh' } });
  assert.equal(savedZh.doc.title, '欢迎使用 CleanPrint');
  const unknown = await openWelcome({ language: '', storage: { [LANG]: 'fr' } });
  assert.equal(unknown.doc.title, 'Welcome to CleanPrint');
});

test('the language button switches and saves the language the popup uses', async () => {
  const w = await openWelcome();
  w.$('langBtn').click();
  await flush();
  assert.equal(w.api.data[LANG], 'zh');
  assert.equal(w.doc.querySelector('h1').textContent, 'CleanPrint 已安装好');
  w.$('langBtn').click();
  await flush();
  assert.equal(w.api.data[LANG], 'en');
  assert.equal(w.text('langBtn'), '中文');
});

test('Settings & Privacy opens the options page', async () => {
  const w = await openWelcome();
  w.$('optionsBtn').click();
  assert.deepEqual(callsTo(w.api, 'runtime.openOptionsPage'), [[]]);
});
