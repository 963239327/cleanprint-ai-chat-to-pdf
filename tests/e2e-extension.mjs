#!/usr/bin/env node
/**
 * Real-extension smoke for the Release gate: loads the packed Chromium zip (dist/, from `npm run pack`) unpacked in
 * muted headless Chromium and checks the service worker, popup, options and Queue Studio pages, plus the reader on a
 * local Gemini-style chat page, the welcome tab of a first install (exactly one) and the popup's practice-chat
 * offer on an extension store (#20) and the reader's Export .docx download (#24). Fails on any page error or any request that leaves the extension or the local page.
 * Print (#33): the #32 tutorial (tests/helpers/fixtures.mjs) goes through the popup's print path (triggerPrint, with
 * window.print recorded instead of opening a dialog), Chromium prints it to an A4 PDF, and tests/helpers/pdf.mjs reads
 * the saved file back: numbers 4-6, the nested steps once and in order, both three-line code samples with their line
 * breaks and indentation, the first inside step 5. The build before #32 (78e53f7) fails here with its flattened print.
 * Toolbar (#38): checkToolbarLayout measures the reader toolbar at 400–1280 px in en and zh and after scrolling.
 * Offline owner (#68, #71): checkOfflineNotice opens the popup 372x600, Options and Queue Studio with a saved key and
 * Gumroad unreachable.
 * Queue messages (#73, #74): checkQueueMessages clicks in Queue Studio at 1280x720 with 40 clips, with storage.local
 * filled to the cap, and with an empty queue, and checks that each message can be seen.
 * Two Options tabs (#75): checkResetAcrossTabs presses Reset Key in one and expects the other to turn free.
 * Tooling, not product code (D-018). Run: `npm run pack && node tests/e2e-extension.mjs`
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readDocx } from './helpers/docx.mjs';
import { NESTED_LIST_CHAT } from './helpers/fixtures.mjs';
import { readPdf } from './helpers/pdf.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/manifest.json'), 'utf8'));
const ZIP = path.join(ROOT, 'dist', `cleanprint-studio-edge-chromium-v${version}.zip`);
assert.ok(fs.existsSync(ZIP), `${ZIP} is missing: run npm run pack first`);

function loadPlaywright() {
  for (const c of [process.env.PLAYWRIGHT_PATH, 'playwright', path.join(os.homedir(), 'MyGames/fate-legion/node_modules/playwright'), path.join(os.homedir(), 'MyGames/oops-only-guy/node_modules/playwright')].filter(Boolean)) {
    try { return require(c); } catch { /* next */ }
  }
  throw new Error('Playwright not found: install it or set PLAYWRIGHT_PATH.');
}
const { chromium } = loadPlaywright();

const CHAT = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Gemini test chat</title>
<style>html, body { height: 100%; overflow: hidden; } pre { background: #0d0d0d; } pre code { white-space: pre; }</style></head><body>
<user-query><div class="query-text"><p>What is WAL?</p></div></user-query>
<model-response><response-container><message-content><div class="markdown">
<p>WAL is a journaling mode that appends changes to a separate file.</p>
<response-element><code-block><div class="code-block"><div class="code-block-decoration"><span>SQL</span></div>
<pre><code>PRAGMA journal_mode = WAL;</code></pre></div></code-block></response-element>
</div></message-content></response-container></model-response></body></html>`;
const STEPS = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Steps</title></head><body>${NESTED_LIST_CHAT}</body></html>`;
const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(req.url === '/c/32' ? STEPS : CHAT); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const local = `http://127.0.0.1:${server.address().port}`;
const PRACTICE_URL = 'https://963239327.github.io/craftleaf-studio/extensions/cleanprint/practice/';
const STORE_URL = 'https://chromewebstore.google.com/detail/cleanprint-e2e';

// #38: at every width and in both languages the reader toolbar stays inside the window, wraps into few rows, sits
// above the title when the reader opens, keeps every button reachable and stays on top after scrolling.
// The fixed left: 50% toolbar before #38 fails here: half the window wide, 5 rows at 400 px, over the title.
async function checkToolbarLayout(page) {
  const rows = [];
  for (const lang of ['en', 'zh']) {
    await page.evaluate((l) => window.__CleanPrintStudio.activate({ lang: l }, true), lang);
    for (const width of [400, 600, 900, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(() => window.scrollTo(0, 0));
      const m = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
        const bar = document.querySelector('#cleanprint-studio-root .cp-toolbar');
        const box = bar.getBoundingClientRect();
        const buttons = [...bar.querySelectorAll('button')].map((b) => {
          const r = b.getBoundingClientRect();
          return { text: b.textContent, top: Math.round(r.top + r.height / 2), height: Math.round(r.height), hit: b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) };
        });
        done({ vw: document.documentElement.clientWidth, left: box.left, right: box.right, width: box.width, bottom: box.bottom,
          title: document.querySelector('#cleanprint-studio-root .cp-doc-title').getBoundingClientRect().top,
          rows: new Set(buttons.map((b) => b.top)).size, missed: buttons.filter((b) => !b.hit).map((b) => b.text), heights: buttons.map((b) => b.height) });
      }))));
      const at = `${lang} ${width}px`;
      assert.ok(m.left >= 0 && m.right <= m.vw, `${at}: the toolbar stays inside the window (${m.left}–${m.right} of ${m.vw})`);
      assert.ok(m.width > m.vw / 2 || m.rows === 1, `${at}: the toolbar uses the width it has (${m.width} of ${m.vw}, ${m.rows} rows)`);
      assert.ok(m.rows <= (width >= 1280 ? 1 : width >= 600 ? 2 : 3), `${at}: the toolbar wraps into ${m.rows} rows`);
      assert.ok(m.bottom <= m.title, `${at}: the toolbar (bottom ${m.bottom}) sits above the title (top ${m.title})`);
      assert.deepEqual(m.missed, [], `${at}: every toolbar button is reachable`);
      assert.ok(Math.max(...m.heights) < 1.5 * Math.min(...m.heights), `${at}: no button label wraps (heights ${m.heights})`);
      rows.push(m.rows);
    }
  }
  await page.setViewportSize({ width: 600, height: 300 });
  const scrolled = await page.evaluate(() => new Promise((done) => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = document.querySelector('#cleanprint-studio-root .cp-toolbar');
      const exit = [...bar.querySelectorAll('button')].pop().getBoundingClientRect();
      done({ y: window.scrollY, top: bar.getBoundingClientRect().top, hit: bar.contains(document.elementFromPoint(exit.left + exit.width / 2, exit.top + exit.height / 2)) });
    }));
  }));
  assert.ok(scrolled.y > 0, 'the reader scrolls in a 300 px high window');
  assert.ok(Math.abs(scrolled.top - 12) < 1 && scrolled.hit, `the toolbar stays reachable at the top after scrolling (${JSON.stringify(scrolled)})`);
  await page.setViewportSize({ width: 1280, height: 720 });
  return `fits 400–1280 px in en and zh (${Math.min(...rows)}–${Math.max(...rows)} rows) and stays on top when scrolled`;
}

// #68: an owner whose saved key could not be checked sees why without scrolling, in the tallest popup Chromium shows
// (600 px). With the message only under the licence field it sat at 795 px. Without a saved key there is no notice.
async function checkOfflineNotice(context, id) {
  const open = async (stored) => {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`offline popup: ${e.message}`));
    await page.addInitScript(() => { window.fetch = () => Promise.reject(new TypeError('offline')); });
    await page.setViewportSize({ width: 372, height: 600 });
    await page.goto(`chrome-extension://${id}/options.html`);
    await page.evaluate(async (items) => { await chrome.storage.local.remove('cleanprint_license_v1'); await chrome.storage.local.set(items); }, stored);
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.locator('#restrictedBanner').waitFor({ state: 'visible', timeout: 5000 });
    return page;
  };
  const key = { cleanprint_license_v1: { key: 'E2E00000-0000-0000-0000-000000000000' } };
  const bottoms = [];
  for (const [lang, words] of [['en', /^Network unreachable/], ['zh', /^网络不可用/]]) {
    const page = await open({ ...key, cleanprint_lang_v1: lang });
    const notice = page.locator('#licenseNotice');
    await notice.waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await notice.textContent(), words);
    const m = await notice.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, seen: el.contains(top), fits: el.scrollWidth <= el.clientWidth, y: scrollY, wide: document.documentElement.scrollWidth };
    });
    assert.ok(m.y === 0 && m.top >= 0 && m.bottom <= 600 && m.left >= 0 && m.right <= 372 && m.seen && m.fits && m.wide <= 372, `${lang}: the notice is in sight (${JSON.stringify(m)})`);
    bottoms.push(Math.round(m.bottom));
    if (process.env.CLEANPRINT_SHOT_DIR) await page.screenshot({ path: path.join(process.env.CLEANPRINT_SHOT_DIR, `offline-popup-${lang}.png`) });
    // Options and Queue Studio say it too (#71), here in a 1280x800 window.
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const [file, msgId] of [['options.html', 'optLicenseStatus'], ['queue-studio.html', 'studioGateMsg']]) {
      await page.goto(`chrome-extension://${id}/${file}`);
      await page.waitForFunction((el) => document.getElementById(el).textContent, msgId, { timeout: 5000 });
      assert.match(await page.locator(`#${msgId}`).textContent(), words, file);
      const b = await page.locator(`#${msgId}`).boundingBox();
      assert.ok(b && b.y >= 0 && b.y + b.height <= 800 && b.x >= 0 && b.x + b.width <= 1280, `${lang} ${file}: the message is in sight (${JSON.stringify(b)})`);
      if (process.env.CLEANPRINT_SHOT_DIR) await page.screenshot({ path: path.join(process.env.CLEANPRINT_SHOT_DIR, `offline-${file}-${lang}.png`) });
    }
    await page.close();
  }
  const free = await open({ cleanprint_lang_v1: 'en' });
  await free.waitForTimeout(300);
  assert.equal(await free.locator('#licenseNotice').isVisible(), false, 'no notice without a saved key');
  await free.evaluate(() => chrome.storage.local.remove('cleanprint_lang_v1'));
  await free.close();
  return `in sight at the top (ends at ${bottoms.join(' and ')} px of 600 in en and zh), and Options and Queue Studio say it too`;
}

// #73: what a click in Queue Studio answers can be seen without scrolling in a 1280x720 window. #74: on full storage a
// double click on + Sample Pack leaves the stored clips on screen, not the samples that could not be saved.
async function checkQueueMessages(context, id) {
  const clips = (n) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, title: `Queued ${i + 1}`, domain: 'q.example', platform: 'Web', url: 'https://q.example/', wordCount: 2, estPages: 1, blocks: [{ type: 'paragraph', text: `Clip ${i + 1}.` }] }));
  for (const lang of ['en', 'zh']) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`queue messages: ${e.message}`));
    await page.addInitScript(() => { window.fetch = async () => new Response(JSON.stringify({ success: true, purchase: { refunded: false, chargebacked: false } })); });
    await page.setViewportSize({ width: 1280, height: 720 });
    const openWith = async (items) => {
      await page.goto(`chrome-extension://${id}/options.html`);
      await page.evaluate(async (all) => { localStorage.clear(); await chrome.storage.local.clear(); await chrome.storage.local.set(all); }, { cleanprint_lang_v1: lang, ...items });
      await page.goto(`chrome-extension://${id}/queue-studio.html`);
      await page.waitForFunction((n) => document.getElementById('lblClipCount').textContent === String(n), (items.cleanprint_queue_v1 || []).length, { timeout: 5000 });
    };
    const seen = async (msgId, words, name) => {
      await page.waitForFunction(([el, re]) => new RegExp(re).test(document.getElementById(el)?.textContent), [msgId, words.source], { timeout: 5000 })
        .catch(() => assert.fail(`${lang} ${name}: no message in #${msgId}`));
      const m = await page.locator(`#${msgId}`).evaluate((el) => {
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, hit: el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)), fits: el.scrollWidth <= el.clientWidth };
      });
      assert.ok(m.top >= 0 && m.bottom <= 720 && m.hit && m.fits, `${lang} ${name}: the message is in sight (${JSON.stringify(m)})`);
      if (process.env.CLEANPRINT_SHOT_DIR) await page.screenshot({ path: path.join(process.env.CLEANPRINT_SHOT_DIR, `queue-${name}-${lang}.png`) });
    };

    await openWith({ cleanprint_queue_v1: clips(40) });
    await page.click('#btnPrintCombined');
    await seen('studioGateMsg', /CleanPrint Pro/, 'gate');
    await page.click('#btnLoadSample');
    await seen('queueMsg', lang === 'en' ? /^Queue is full/ : /^队列已满/, 'full');

    await openWith({ cleanprint_queue_v1: clips(4) });
    await page.evaluate(async () => {
      const { local } = chrome.storage;
      await local.set({ e2e_filler: '' });
      await local.set({ e2e_filler: 'x'.repeat(local.QUOTA_BYTES - (await local.getBytesInUse(null)) - 200) });
    });
    await page.dblclick('#btnLoadSample');
    await seen('queueMsg', lang === 'en' ? /^Not saved/ : /^没有保存/, 'not-saved');
    await page.waitForTimeout(300);
    const counts = await page.evaluate(async () => [
      Number(document.getElementById('lblClipCount').textContent),
      document.querySelectorAll('.binder-chapter').length,
      (await chrome.storage.local.get('cleanprint_queue_v1')).cleanprint_queue_v1.length,
    ]);
    assert.deepEqual(counts, [4, 4, 4], 'the screen shows the stored queue after a double click that could not be saved');

    await openWith({ cleanprint_license_v1: { key: 'E2E00000-0000-0000-0000-000000000000' } });
    await page.waitForFunction(() => document.getElementById('proGateBox').classList.contains('hidden'), null, { timeout: 5000 });
    await page.click('#btnPrintCombined');
    await seen('printStatusHint', lang === 'en' ? /before printing/ : /^打印前/, 'empty-print');
    await page.evaluate(() => { localStorage.clear(); return chrome.storage.local.clear(); });
    await page.close();
  }
  return 'queue full, not saved and nothing to print are in sight at 1280x720 in en and zh';
}

// #75: with a Pro key saved and Options open in two tabs, Reset Key in the first turns the second free without a reload.
async function checkResetAcrossTabs(context, id) {
  const open = async () => {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`two Options tabs: ${e.message}`));
    await page.addInitScript(() => { window.fetch = async () => new Response(JSON.stringify({ success: true, purchase: { refunded: false, chargebacked: false } })); });
    await page.goto(`chrome-extension://${id}/options.html`);
    return page;
  };
  const isPro = (page, pro) => page.waitForFunction((want) => document.getElementById('optTierBadge').classList.contains('pro') === want, pro, { timeout: 5000 });
  const first = await open();
  await first.evaluate(() => chrome.storage.local.set({ cleanprint_lang_v1: 'en', cleanprint_license_v1: { key: 'E2E00000-0000-0000-0000-000000000000' } }));
  await first.reload();
  const second = await open();
  await isPro(first, true);
  await isPro(second, true);
  await first.click('#optBtnDeactivate');
  await isPro(second, false).catch(() => assert.fail('the second Options tab still shows Pro after Reset Key in the first'));
  for (const page of [first, second]) {
    assert.equal(await page.locator('#optLicenseStatus').textContent(), 'License cleared on this browser profile.');
    assert.equal(await page.locator('#optLicenseInput').inputValue(), '');
    assert.equal(await page.locator('#optBtnDeactivate').isVisible(), false);
  }
  await first.evaluate(() => { localStorage.clear(); return chrome.storage.local.clear(); });
  await first.close();
  await second.close();
  return 'Reset Key in one Options tab turns the other free';
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanprint-e2e-'));
const extDir = path.join(work, 'ext');
fs.mkdirSync(extDir);
execFileSync('unzip', ['-q', ZIP, '-d', extDir]);

const errors = [];
const outside = [];
let context;
try {
  const launch = () => chromium.launchPersistentContext(path.join(work, 'profile'), {
    channel: 'chromium',
    headless: true,
    // Nothing resolves but the local server: context.route misses tabs the extension opens with chrome.tabs.create,
    // so the live practice page loaded (and fetched its icon) once it was deployed.
    args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });
  context = await launch();
  // The store and practice pages are answered locally: nothing leaves the machine.
  const stubbed = [STORE_URL, PRACTICE_URL];
  for (const url of stubbed) {
    await context.route(url, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: `<!DOCTYPE html><title>stub</title><p>${url}</p>` }));
  }
  context.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith('chrome-extension://') && !url.startsWith(local) && !url.startsWith('data:') && !url.startsWith('blob:') && !stubbed.includes(url)) outside.push(url);
  });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  assert.equal(manifest.version, version);

  // First install: one welcome tab with the practice link.
  const welcome = context.pages().find((p) => p.url().endsWith('/welcome.html')) ||
    await context.waitForEvent('page', { predicate: (p) => p.url().endsWith('/welcome.html'), timeout: 15000 });
  await welcome.waitForLoadState('load');
  welcome.on('pageerror', (e) => errors.push(`welcome: ${e.message}`));
  assert.equal(await welcome.locator('#practiceLink').getAttribute('href'), PRACTICE_URL);
  assert.equal(await welcome.locator('.steps li').count(), 3);
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(context.pages().filter((p) => p.url().endsWith('/welcome.html')).length, 1, 'one welcome tab on install');

  const open = async (url) => {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${url}: console ${m.text()}`); });
    await page.goto(url);
    await page.waitForLoadState('load');
    return page;
  };

  const popup = await open(`chrome-extension://${id}/popup.html`);
  await popup.waitForTimeout(500);
  assert.match(await popup.locator('#tierBadge').textContent(), /FREE/);
  await popup.close();

  // On a store tab the popup explains the block and opens the practice chat. The popup reads the active tab, which a
  // test cannot make a store tab with activeTab only, so this one popup sees a stubbed tabs.query answer.
  const storePopup = await context.newPage();
  storePopup.on('pageerror', (e) => errors.push(`store popup: ${e.message}`));
  await storePopup.addInitScript((url) => { chrome.tabs.query = (_info, cb) => cb([{ id: 1, url }]); }, STORE_URL);
  await storePopup.goto(`chrome-extension://${id}/popup.html`);
  await storePopup.locator('#btnPractice').waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await storePopup.locator('#restrictedText').textContent(), /^Extension stores block every extension/);
  // The blocked host leaves an error page whose URL settles late, so wait for the tab's navigation request instead.
  const practiceTab = context.waitForEvent('request', { predicate: (r) => r.url() === PRACTICE_URL && r.isNavigationRequest(), timeout: 10000 });
  await storePopup.click('#btnPractice');
  await practiceTab;

  const offlineNotice = await checkOfflineNotice(context, id);

  const queueMessages = await checkQueueMessages(context, id);

  const resetAcrossTabs = await checkResetAcrossTabs(context, id);

  const options = await open(`chrome-extension://${id}/options.html`);
  assert.ok((await options.locator('.opt-brand p').textContent()).startsWith(`v${version} · `), 'Options names the installed version (#70)');
  await options.close();

  const studio = await open(`chrome-extension://${id}/queue-studio.html`);
  await studio.click('#btnLoadSample');
  await studio.waitForTimeout(500);
  assert.ok(await studio.locator('.binder-sheet').count() > 0, 'the sample pack renders a binder');
  await studio.click('#btnDocxCombined');
  assert.match(await studio.locator('#studioGateMsg').textContent(), /combined Word file/, 'the combined Word export is Pro');
  // A queued citation stays a link in the printed binder (#46).
  await studio.evaluate(() => chrome.storage.local.set({ cleanprint_queue_v1: [{
    id: 'c46', title: 'Ledger', domain: 'ref.example', platform: 'Web', url: 'https://ref.example/', wordCount: 3, estPages: 1,
    blocks: [{ type: 'paragraph', text: 'See folio, run npm ci', runs: [
      { kind: 'text', text: 'See ' }, { kind: 'link', text: 'folio', href: 'https://ref.example/folio-46' },
      { kind: 'br' }, { kind: 'text', text: 'run ' }, { kind: 'code', text: 'npm ci' }] }],
  }] }));
  await studio.locator('.b-para a').waitFor({ timeout: 5000 });
  if (process.env.CLEANPRINT_SHOT) await studio.locator('.binder-sheet').screenshot({ path: process.env.CLEANPRINT_SHOT });
  const binderPdf = await studio.pdf({ format: 'A4' });
  assert.ok(binderPdf.includes('/URI (https://ref.example/folio-46)'), 'the binder PDF keeps the link address');
  assert.deepEqual(readPdf(binderPdf).lines().map((l) => l.text).filter((t) => /folio|npm/.test(t)), ['See folio', 'run npm ci'], 'the line break prints');
  await studio.close();

  const chat = await open(`${local}/app/1`);
  for (const file of ['docx.js', 'purifier.js']) await chat.evaluate(fs.readFileSync(path.join(extDir, file), 'utf8') + '\n;0');
  await chat.evaluate(() => window.__CleanPrintStudio.activate({}, true));
  const badges = await chat.locator('#cleanprint-studio-root .cp-qa-badge').allTextContents();
  assert.deepEqual(badges, ['PROMPT #1 · You', 'RESPONSE #2 · Gemini']);
  assert.equal(await chat.locator('#cleanprint-studio-root .cp-qa-assistant pre, #cleanprint-studio-root .cp-qa-assistant .cp-code-lang').count() > 0, true, 'the code block is kept');
  assert.deepEqual(await chat.evaluate(() => {
    const code = document.querySelector('#cleanprint-studio-root .cp-pre code');
    return [getComputedStyle(document.body).overflowY, getComputedStyle(code.parentNode).backgroundColor, getComputedStyle(code).whiteSpace];
  }), ['visible', 'rgba(0, 0, 0, 0)', 'pre-wrap'], 'the page lock and its pre/code styles do not reach the reader (#11, #12)');
  // Export .docx (#24): a real download that the test's ZIP/XML reader and, on macOS, textutil open.
  const downloading = chat.waitForEvent('download', { timeout: 10000 });
  await chat.click('#cleanprint-studio-root .cp-toolbar button:text-is("Export .docx")');
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'gemini-test-chat.docx');
  const docxPath = path.join(work, 'export.docx');
  await download.saveAs(docxPath);
  const docx = readDocx(fs.readFileSync(docxPath));
  assert.deepEqual(docx.text('Heading1'), ['Prompt #1 (You)', 'Response #2 (Gemini)']);
  assert.deepEqual(docx.text('Code'), ['PRAGMA journal_mode = WAL;']);
  if (process.platform === 'darwin') {
    const txt = execFileSync('textutil', ['-convert', 'txt', '-stdout', docxPath], { encoding: 'utf8' });
    assert.match(txt, /What is WAL\?[\s\S]*PRAGMA journal_mode = WAL;/, 'textutil reads the turns');
  }
  const toolbar = await checkToolbarLayout(chat);
  await chat.close();

  const steps = await open(`${local}/c/32`);
  for (const file of ['docx.js', 'purifier.js']) await steps.evaluate(fs.readFileSync(path.join(extDir, file), 'utf8') + '\n;0');
  await steps.evaluate(() => { window.__printCalls = 0; window.print = () => { window.__printCalls += 1; }; });
  await steps.evaluate(() => window.__CleanPrintStudio.triggerPrint({}, false));
  await steps.waitForFunction(() => window.__printCalls === 1, null, { timeout: 5000 });
  const pdfPath = path.join(work, 'steps.pdf');
  await steps.pdf({ path: pdfPath, format: 'A4' });
  await steps.close();
  const printed = checkPrintedSteps(fs.readFileSync(pdfPath));

  // No restart check: Chromium reinstalls a --load-extension build on every launch (reason "install"), and
  // chrome.runtime.reload() blocks it; tests/background.test.mjs covers that only "install" opens the tab.

  assert.deepEqual(errors, [], 'no page errors');
  assert.deepEqual(outside, [], 'no request leaves the extension or the local page');
  console.log(`✅ e2e: v${version} loaded unpacked from ${path.basename(ZIP)} (id ${id}); one welcome tab on install, store-page practice offer, popup, options, Queue Studio, the Gemini reader and its .docx export work; the offline owner's notice is ${offlineNotice}; in Queue Studio ${queueMessages}; ${resetAcrossTabs}; the reader toolbar ${toolbar}; the #32 steps print to an A4 PDF that reads back ${printed}; 0 errors, 0 outside requests`);
} finally {
  await context?.close();
  server.close();
  fs.rmSync(work, { recursive: true, force: true });
}

/** Reads the printed #32 tutorial back from the PDF file; throws with the extracted lines when anything is off. */
function checkPrintedSteps(bytes) {
  const pdf = readPdf(bytes);
  const lines = pdf.lines().map((l) => ({ ...l, text: l.text.replace(/^[•◦▪■●○]\s*/, '') }));
  const dump = `\n${lines.map((l) => `p${l.page} x=${l.x.toFixed(1)} y=${l.y.toFixed(1)} ${JSON.stringify(l.text)}`).join('\n')}`;
  assert.ok(pdf.pages.length > 0 && lines.length > 0, 'PDF text extraction ran and found text');
  for (const p of pdf.pages) assert.ok(Math.abs(p.width - 595.3) < 2 && Math.abs(p.height - 841.9) < 2, `A4 page, got ${p.width}x${p.height}`);
  const from = lines.findIndex((l) => /^4\.\s/.test(l.text));
  assert.ok(from >= 0, `the list starts at 4${dump}`);
  const body = lines.slice(from);
  const want = ['4. Prep:', 'Open', 'Choose the folder', '5. Run this script', 'PYTHON', 'if ready:', 'print(1)', 'print(2)', '6. Finish',
    'Outside list:', 'PYTHON', 'if ready:', 'print(1)', 'print(2)'];
  assert.deepEqual(body.map((l) => l.text), want, `printed steps in order, each once${dump}`);
  const at = (i) => body[i];
  const [step4, open, choose, step5, step6] = [0, 1, 2, 3, 8].map(at);
  const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;
  assert.ok(near(step4.x, step5.x, 1) && near(step5.x, step6.x, 1), `numbers 4-6 line up${dump}`);
  assert.ok(open.x > step4.x + 10 && near(open.x, choose.x), `the nested list is indented under step 4${dump}`);
  const code = (i) => {
    const [a, b, c] = [i, i + 1, i + 2].map(at);
    const charWidth = a.width / 'if ready:'.length;
    assert.ok(near(a.x, c.x) && near(b.x - a.x, 4 * charWidth, charWidth / 2), `code keeps its line breaks and 4-space indent${dump}`);
    assert.ok(a.y < b.y && b.y < c.y, `three code lines top to bottom${dump}`);
    return a.x;
  };
  const inside = code(5);
  const outside = code(11);
  assert.ok(inside > outside + 10 && inside > step5.x, `the first sample sits inside step 5, the second outside the list${dump}`);
  return `${body.length} lines on ${pdf.pages.length} page(s), code indented ${(inside - outside).toFixed(1)} pt inside the step`;
}
