#!/usr/bin/env node
/**
 * Audit src/ for store rules, check the release links in README.md and docs/, and pack the store zips into dist/:
 *   cleanprint-studio-edge-chromium-v<version>.zip  (Chrome Web Store, Edge Add-ons; src/manifest.json)
 *   cleanprint-studio-firefox-amo-v<version>.zip    (Firefox AMO; manifest.firefox.json as manifest.json)
 * Rebuilds of the same src/ are byte-identical (#31); SOURCE_DATE_EPOCH sets the entry time, CLEANPRINT_PACK_DIST the output folder.
 * Tooling, not product code (D-018): no unit coverage; tests/pack.test.mjs checks that rebuilds match.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const DIST = process.env.CLEANPRINT_PACK_DIST ? path.resolve(process.env.CLEANPRINT_PACK_DIST) : path.join(ROOT, 'dist');
const read = (file) => fs.readFileSync(file, 'utf8');
const chromium = JSON.parse(read(path.join(SRC, 'manifest.json')));
const firefox = JSON.parse(read(path.join(ROOT, 'manifest.firefox.json')));
const problems = [];
const fail = (msg) => problems.push(msg);

// Manifests: MV3, store limits (L-0052), one version, least privilege.
for (const [label, m] of [['src/manifest.json', chromium], ['manifest.firefox.json', firefox]]) {
  if (m.manifest_version !== 3) fail(`${label}: manifest_version must be 3`);
  if ((m.description || '').length > 132) fail(`${label}: description is ${m.description.length} characters (store limit 132)`);
  if ((m.name || '').length > 75) fail(`${label}: name is ${m.name.length} characters (store limit 75)`);
  if (m.host_permissions?.length || m.content_scripts?.length) fail(`${label}: host permissions or content scripts are not expected`);
  const perms = [...(m.permissions || [])].sort().join(',');
  if (perms !== 'activeTab,scripting,storage') fail(`${label}: permissions changed (${perms}); update the store's permission notes first`);
}
if (chromium.version !== firefox.version) fail(`versions differ: ${chromium.version} vs ${firefox.version}`);
if (chromium.name !== firefox.name || chromium.description !== firefox.description) fail('manifests: name and description must match in both stores');

// Store copy (#9, Studio HQ L-0100): the Chrome Web Store rejects lists of sites or brands as keyword spam,
// so the title, summary and description together name at most one AI product; the listing file holds
// the title and summary the stores serve.
const AI_BRANDS = ['ChatGPT', 'Claude', 'Gemini', 'Copilot', 'DeepSeek', 'Perplexity', 'Grok', 'Mistral', 'Llama', 'Poe'];
const listing = read(path.join(ROOT, 'docs/STORE_LISTING.md'));
const listedTitle = listing.match(/^- \*\*Title \(≤ 75, = `manifest\.name`\):\*\* `([^`]+)`/m)?.[1];
const listedSummary = listing.match(/^- \*\*Summary \(≤ 132, = `manifest\.description`\):\*\* `([^`]+)`/m)?.[1];
const listedDescription = listing.match(/^### Description\s+```text\n([\s\S]*?)```/m)?.[1];
if (listedTitle !== chromium.name) fail(`docs/STORE_LISTING.md: title "${listedTitle}" differs from manifest name "${chromium.name}"`);
if (listedSummary !== chromium.description) fail('docs/STORE_LISTING.md: summary differs from manifest.description');
if (!listedDescription) fail('docs/STORE_LISTING.md: ### Description text block missing');
const storeText = [chromium.name, chromium.description, listedDescription || ''].join('\n');
const brands = AI_BRANDS.filter((b) => new RegExp(`\\b${b}\\b`, 'i').test(storeText));
if (brands.length > 1) fail(`store copy names ${brands.length} AI products (${brands.join(', ')}); at most one (keyword spam, L-0100)`);
// AMO zh-CN translation (#26): same one-brand rule, AMO's 50-character name and the 132-character summary.
const zhName = listing.match(/^- \*\*Name \(≤ 50\):\*\* `([^`]+)`/m)?.[1];
const zhSummary = listing.match(/^- \*\*Summary \(≤ 132\):\*\* `([^`]+)`/m)?.[1];
const zhDescription = listing.match(/^### Description \(zh-CN\)\s+```text\n([\s\S]*?)```/m)?.[1];
if (!zhName || !zhSummary || !zhDescription) fail('docs/STORE_LISTING.md: zh-CN (AMO) name, summary or description missing');
if ((zhName || '').length > 50) fail(`docs/STORE_LISTING.md: zh-CN name is ${zhName.length} characters (AMO limit 50)`);
if ((zhSummary || '').length > 132) fail(`docs/STORE_LISTING.md: zh-CN summary is ${zhSummary.length} characters (limit 132)`);
const zhBrands = AI_BRANDS.filter((b) => new RegExp(`(^|[^A-Za-z])${b}([^A-Za-z]|$)`, 'i').test([zhName, zhSummary, zhDescription].join('\n')));
if (zhBrands.length > 1) fail(`zh-CN store copy names ${zhBrands.length} AI products (${zhBrands.join(', ')}); at most one (keyword spam, L-0100)`);
if (!chromium.background?.service_worker) fail('src/manifest.json: background.service_worker missing');
if (!firefox.browser_specific_settings?.gecko?.id) fail('manifest.firefox.json: gecko id missing');
// Firefox for Android lists only add-ons that declare gecko_android (#37); 142 is the first Android release with data_collection_permissions (addons-linter).
if (!firefox.browser_specific_settings?.gecko_android?.strict_min_version) fail('manifest.firefox.json: gecko_android.strict_min_version missing (Firefox for Android, #37)');

// Every file the manifests point at is in the package.
const referenced = new Set([
  chromium.background?.service_worker, ...(firefox.background?.scripts || []), chromium.action?.default_popup,
  chromium.options_ui?.page, ...Object.values(chromium.icons || {}), ...Object.values(chromium.action?.default_icon || {}),
].filter(Boolean));
for (const rel of referenced) if (!fs.existsSync(path.join(SRC, rel))) fail(`missing file referenced by a manifest: src/${rel}`);

// No remote code (L-0004) and no HTML injection; the only network call is the user's Gumroad licence check.
const files = [];
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else files.push(full);
  }
})(SRC);
for (const full of files) {
  const rel = path.relative(ROOT, full);
  if (/(^|\/)(\.DS_Store|Thumbs\.db)$|\.map$/.test(rel)) fail(`${rel}: stray file in the package`);
  if (full.endsWith('.html')) {
    const html = read(full);
    if (/<script[^>]+src=["']?(https?:)?\/\//i.test(html)) fail(`${rel}: remote <script>`);
    if (/<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(html)) fail(`${rel}: inline <script> (blocked by the MV3 CSP)`);
    if (/<link[^>]+href=["']?(https?:)?\/\/[^>]+stylesheet|<link[^>]+stylesheet[^>]+href=["']?(https?:)?\/\//i.test(html)) fail(`${rel}: remote stylesheet`);
  }
  if (!full.endsWith('.js')) continue;
  const js = read(full);
  if (/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|document\.write\s*\(/.test(js)) fail(`${rel}: HTML string injection`);
  if (/\beval\s*\(|\bnew\s+Function\s*\(|setTimeout\s*\(\s*['"`]/.test(js)) fail(`${rel}: dynamic code evaluation`);
  if (/createElement\s*\(\s*['"]script['"]\s*\)|\bimportScripts\s*\(|\bimport\s*\(/.test(js)) fail(`${rel}: dynamic script loading`);
  for (const m of js.matchAll(/\bfetch\s*\(\s*([^,)]+)/g)) {
    if (m[1].trim() !== 'GUMROAD_VERIFY_URL') fail(`${rel}: unexpected network call fetch(${m[1].trim()})`);
  }
  if (/XMLHttpRequest|sendBeacon|WebSocket\s*\(|EventSource\s*\(/.test(js)) fail(`${rel}: unexpected network API`);
}
if (!/GUMROAD_VERIFY_URL = 'https:\/\/api\.gumroad\.com\/v2\/licenses\/verify'/.test(read(path.join(SRC, 'vendor/monetization-sdk.js')))) {
  fail('src/vendor/monetization-sdk.js: the licence check must go to https://api.gumroad.com/v2/licenses/verify');
}

// Release links (#8, Studio HQ L-0105): a versioned file under releases/latest/download 404s at the next
// release, and README's hand-written tag links must name the version being packed.
const RELEASE_LINK = /github\.com\/963239327\/cleanprint-ai-chat-to-pdf\/releases\/(latest\/download|download\/v([^/\s)"'`]+)|tag\/v([^/\s)"'`#]+))(?:\/([^\s)"'`#?]+))?/g;
const docs = ['README.md', ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
for (const rel of docs) {
  for (const m of read(path.join(ROOT, rel)).matchAll(RELEASE_LINK)) {
    const [url, kind, downloadTag, tag, file = ''] = m;
    if (kind === 'latest/download' && /\d+\.\d+/.test(file)) fail(`${rel}: ${url} names a version under latest/download; link /releases/latest or a version-free asset`);
    if (rel !== 'README.md') continue;
    const linked = downloadTag || tag;
    if (linked && linked !== chromium.version) fail(`${rel}: ${url} links v${linked}, but the manifests are ${chromium.version}`);
    const fileVersion = file.match(/-v(\d+\.\d+\.\d+)\.zip$/)?.[1];
    if (fileVersion && fileVersion !== chromium.version) fail(`${rel}: ${url} downloads v${fileVersion}, but the manifests are ${chromium.version}`);
  }
}

// Dead store listings (#21): the Chrome Web Store item was unpublished on 2026-12-20, so nothing may link it.
const DEAD_LINK = /(?:chromewebstore\.google\.com\/detail|chrome\.google\.com\/webstore\/detail)\/(?:[^/\s)"'`]+\/)?hhddimollfaefjikonpjepfbnnoomejb/i;
const linkSources = ['README.md', ...fs.readdirSync(path.join(ROOT, 'docs'), { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
  ...files.map((f) => path.relative(ROOT, f)).filter((rel) => /\.(js|html|json|css)$/.test(rel))];
for (const rel of linkSources) if (DEAD_LINK.test(read(path.join(ROOT, rel)))) fail(`${rel}: links the unpublished Chrome Web Store item; link Edge, AMO or the release zip instead (#21)`);

if (problems.length) {
  console.error(`❌ pack audit failed:\n - ${problems.join('\n - ')}`);
  process.exit(1);
}

// Zip with manifest.json at the root, files in a stable order, and the same bytes on every rebuild (#31):
// each entry gets one fixed time and mode, and zip runs in UTC because zip stores local times.
fs.mkdirSync(DIST, { recursive: true });
const rels = files.map((f) => path.relative(SRC, f)).filter((r) => r !== 'manifest.json').sort();
const ENTRY_TIME = new Date(1000 * Number(process.env.SOURCE_DATE_EPOCH || Date.UTC(2026, 0, 1) / 1000));
function pack(name, manifest) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanprint-pack-'));
  try {
    for (const rel of rels) {
      fs.mkdirSync(path.dirname(path.join(stage, rel)), { recursive: true });
      fs.copyFileSync(path.join(SRC, rel), path.join(stage, rel));
    }
    fs.writeFileSync(path.join(stage, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    for (const rel of ['manifest.json', ...rels]) {
      fs.chmodSync(path.join(stage, rel), 0o644);
      fs.utimesSync(path.join(stage, rel), ENTRY_TIME, ENTRY_TIME);
    }
    const out = path.join(DIST, name);
    fs.rmSync(out, { force: true });
    execFileSync('zip', ['-q', '-X', out, 'manifest.json', ...rels], { cwd: stage, stdio: 'inherit', env: { ...process.env, TZ: 'UTC' } });
    console.log(`✅ ${path.relative(ROOT, out)} (${fs.statSync(out).size} bytes, ${rels.length + 1} files)`);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
console.log(`✅ pack audit passed: MV3, description ${chromium.description.length}/132, no remote code, only the Gumroad licence call`);
pack(`cleanprint-studio-edge-chromium-v${chromium.version}.zip`, chromium);
pack(`cleanprint-studio-firefox-amo-v${firefox.version}.zip`, firefox);
