#!/usr/bin/env node
/**
 * Real-extension smoke for the Release gate: loads the packed Chromium zip (dist/, from `npm run pack`) unpacked in
 * muted headless Chromium and checks the service worker, popup, options and Queue Studio pages, plus the reader on a
 * local Gemini-style chat page. Fails on any page error or any request that leaves the extension or the local page.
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
const server = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(CHAT); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const local = `http://127.0.0.1:${server.address().port}`;

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanprint-e2e-'));
const extDir = path.join(work, 'ext');
fs.mkdirSync(extDir);
execFileSync('unzip', ['-q', ZIP, '-d', extDir]);

const errors = [];
const outside = [];
let context;
try {
  context = await chromium.launchPersistentContext(path.join(work, 'profile'), {
    channel: 'chromium',
    headless: true,
    args: ['--mute-audio', `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });
  context.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith('chrome-extension://') && !url.startsWith(local) && !url.startsWith('data:')) outside.push(url);
  });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  assert.equal(manifest.version, version);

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

  const options = await open(`chrome-extension://${id}/options.html`);
  await options.close();

  const studio = await open(`chrome-extension://${id}/queue-studio.html`);
  await studio.click('#btnLoadSample');
  await studio.waitForTimeout(500);
  assert.ok(await studio.locator('.binder-sheet').count() > 0, 'the sample pack renders a binder');
  await studio.close();

  const chat = await open(`${local}/app/1`);
  await chat.evaluate(fs.readFileSync(path.join(extDir, 'purifier.js'), 'utf8') + '\n;0');
  await chat.evaluate(() => window.__CleanPrintStudio.activate({}, true));
  const badges = await chat.locator('#cleanprint-studio-root .cp-qa-badge').allTextContents();
  assert.deepEqual(badges, ['PROMPT #1 · You', 'RESPONSE #2 · Gemini']);
  assert.equal(await chat.locator('#cleanprint-studio-root .cp-qa-assistant pre, #cleanprint-studio-root .cp-qa-assistant .cp-code-lang').count() > 0, true, 'the code block is kept');
  assert.deepEqual(await chat.evaluate(() => {
    const code = document.querySelector('#cleanprint-studio-root .cp-pre code');
    return [getComputedStyle(document.body).overflowY, getComputedStyle(code.parentNode).backgroundColor, getComputedStyle(code).whiteSpace];
  }), ['visible', 'rgba(0, 0, 0, 0)', 'pre-wrap'], 'the page lock and its pre/code styles do not reach the reader (#11, #12)');
  await chat.close();

  assert.deepEqual(errors, [], 'no page errors');
  assert.deepEqual(outside, [], 'no request leaves the extension or the local page');
  console.log(`✅ e2e: v${version} loaded unpacked from ${path.basename(ZIP)} (id ${id}); popup, options, Queue Studio and the Gemini reader work; 0 errors, 0 outside requests`);
} finally {
  await context?.close();
  server.close();
  fs.rmSync(work, { recursive: true, force: true });
}
