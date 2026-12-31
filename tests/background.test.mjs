import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRealm, runScript, flush } from './helpers/dom.mjs';
import { createExtensionApi, deliverMessage, callsTo, plain } from './helpers/extension-api.mjs';

const QUEUE = 'cleanprint_queue_v1';
const LICENSE = 'cleanprint_license_v1';
// The record popup.js, options.js and queue-studio.js save once Gumroad has verified a key (made-up key).
const VERIFIED = { key: 'TEST-0000-SYNTHETIC', mode: 'gumroad', cachedAt: '2026-12-06T12:30:00.000Z' };
const clip = (n) => ({ id: `clip_${n}`, title: `Clip ${n}`, blocks: [{ type: 'paragraph', text: `Body ${n}` }] });
const clips = (count) => Array.from({ length: count }, (_, i) => clip(i + 1));

/** Loads background.js like Chrome's MV3 service worker: `self` is the global and the API is `chrome`. */
function startWorker(api, extraGlobals = {}) {
  const realm = createRealm({ chrome: api, ...extraGlobals }, { withSelf: true });
  runScript('background.js', realm);
  return realm.__CleanPrintBackground;
}

const badgeTexts = (api) => callsTo(api, 'action.setBadgeText').map(([d]) => d.text);

test('the badge shows the queue size when the browser starts or the extension is installed', async () => {
  const api = createExtensionApi({ storage: { [QUEUE]: clips(3) } });
  startWorker(api);

  api.runtime.onStartup.dispatch();
  await flush();
  assert.deepEqual(badgeTexts(api), ['3']);
  assert.deepEqual(callsTo(api, 'action.setBadgeBackgroundColor'), [[{ color: '#059669' }]]);

  api.runtime.onInstalled.dispatch({ reason: 'install' });
  await flush();
  assert.deepEqual(badgeTexts(api), ['3', '3']);
});

test('only a first install opens the welcome page, never an update or a reload (#20)', async () => {
  const api = createExtensionApi();
  startWorker(api);

  api.runtime.onInstalled.dispatch({ reason: 'update', previousVersion: '1.1.5' });
  api.runtime.onInstalled.dispatch({ reason: 'chrome_update' });
  api.runtime.onInstalled.dispatch();
  await flush();
  assert.deepEqual(callsTo(api, 'tabs.create'), []);

  api.runtime.onInstalled.dispatch({ reason: 'install' });
  await flush();
  assert.deepEqual(callsTo(api, 'tabs.create'), [[{ url: 'chrome-extension://cleanprint-test/welcome.html' }]]);
});

test('the badge is capped at 99+ and cleared for an empty or corrupted queue', async () => {
  const api = createExtensionApi({ storage: { [QUEUE]: clips(120) } });
  const bg = startWorker(api);

  await bg.updateQueueBadge();
  api.data[QUEUE] = clips(99);
  await bg.updateQueueBadge();
  api.data[QUEUE] = [];
  await bg.updateQueueBadge();
  api.data[QUEUE] = 'not a list';
  await bg.updateQueueBadge();

  assert.deepEqual(badgeTexts(api), ['99+', '99', '', '']);
  assert.equal(callsTo(api, 'action.setBadgeBackgroundColor').length, 2, 'no colour is set for an empty badge');
});

test('only changes to the local queue refresh the badge', async () => {
  const api = createExtensionApi({ storage: { [QUEUE]: clips(2) } });
  startWorker(api);

  api.storage.onChanged.dispatch({ [QUEUE]: { newValue: clips(2) } }, 'sync');
  api.storage.onChanged.dispatch({ cleanprint_settings_v1: { newValue: {} } }, 'local');
  api.storage.onChanged.dispatch(null, 'local');
  await flush();
  assert.deepEqual(badgeTexts(api), []);

  api.storage.onChanged.dispatch({ [QUEUE]: { newValue: clips(2) } }, 'local');
  await flush();
  assert.deepEqual(badgeTexts(api), ['2']);
});

test('a page clip is queued only with a verified licence record', async () => {
  const api = createExtensionApi({ storage: {} });
  const bg = startWorker(api);

  for (const record of [undefined, { unlocked: false }, { unlocked: true }, { key: 'short', mode: 'gumroad' }, { key: 12345678901 }]) {
    api.data[LICENSE] = record;
    assert.deepEqual(plain(await bg.appendClipToQueue(clip(1))), { ok: false, reason: 'pro_required' }, JSON.stringify(record));
  }
  assert.equal(callsTo(api, 'storage.set').length, 0, 'no key: nothing is queued, and a bare "unlocked" flag is not proof');

  api.data[LICENSE] = VERIFIED;
  assert.deepEqual(plain(await bg.appendClipToQueue(clip(1))), { ok: true, count: 1 });
  assert.deepEqual(api.data[QUEUE], [clip(1)]);
  await flush();
  assert.deepEqual(new Set(badgeTexts(api)), new Set(['1']), 'the badge follows the queue (also via storage.onChanged)');
});

test('empty clips are refused before storage is touched', async () => {
  const api = createExtensionApi({ storage: { [LICENSE]: VERIFIED } });
  const bg = startWorker(api);

  for (const empty of [null, {}, { blocks: [] }]) {
    assert.deepEqual(plain(await bg.appendClipToQueue(empty)), { ok: false, reason: 'empty_clip' });
  }
  assert.deepEqual(api.calls, []);
});

test('a full queue (40) refuses the next clip and keeps every clip; a corrupted queue is replaced (#39)', async () => {
  const api = createExtensionApi({ storage: { [LICENSE]: VERIFIED, [QUEUE]: clips(39) } });
  const bg = startWorker(api);

  assert.deepEqual(plain(await bg.appendClipToQueue(clip(40))), { ok: true, count: 40 });
  const sets = callsTo(api, 'storage.set').length;
  assert.deepEqual(plain(await bg.appendClipToQueue(clip(41))), { ok: false, reason: 'queue_full', count: 40 });
  assert.equal(callsTo(api, 'storage.set').length, sets, 'nothing is written');
  assert.deepEqual(api.data[QUEUE].map((c) => c.id), clips(40).map((c) => c.id), 'the oldest clip is still there');

  api.data[QUEUE] = { broken: true };
  assert.deepEqual(plain(await bg.appendClipToQueue(clip(42))), { ok: true, count: 1 });
  assert.deepEqual(api.data[QUEUE], [clip(42)]);
});

test('messages: SYNC_BADGE and APPEND_CLIP_FROM_PAGE answer asynchronously', async () => {
  const api = createExtensionApi({ storage: { [LICENSE]: VERIFIED, [QUEUE]: clips(4) } });
  startWorker(api);

  assert.deepEqual(api.runtime.onMessage.dispatch({ type: 'SYNC_BADGE' }, {}, () => {}), [true], 'keeps the channel open');
  assert.deepEqual(plain(await deliverMessage(api, { type: 'SYNC_BADGE' })), { ok: true });

  const res = await deliverMessage(api, { type: 'APPEND_CLIP_FROM_PAGE', clip: clip(5) });
  assert.deepEqual(plain(res), { ok: true, count: 5 });
  assert.equal(api.data[QUEUE].at(-1).id, 'clip_5');
});

test('messages: OPEN_QUEUE_STUDIO opens the studio tab and answers at once', async () => {
  const api = createExtensionApi();
  startWorker(api);
  const responses = [];

  assert.deepEqual(api.runtime.onMessage.dispatch({ type: 'OPEN_QUEUE_STUDIO' }, {}, (r) => responses.push(plain(r))), [false]);
  assert.deepEqual(callsTo(api, 'tabs.create'), [[{ url: 'chrome-extension://cleanprint-test/queue-studio.html' }]]);
  assert.deepEqual(responses, [{ ok: true }]);

  delete api.tabs;
  assert.deepEqual(plain(await deliverMessage(api, { type: 'OPEN_QUEUE_STUDIO' })), { ok: true }, 'still answers without a tabs API');
  assert.equal(callsTo(api, 'tabs.create').length, 1);
});

test('messages: anything else is ignored without an answer', async () => {
  const api = createExtensionApi();
  startWorker(api);

  for (const msg of [null, 'SYNC_BADGE', { type: 'PING' }]) {
    assert.deepEqual(api.runtime.onMessage.dispatch(msg, {}, () => assert.fail('must not answer')), [false]);
  }
  assert.equal(await deliverMessage(api, { type: 'PING' }), undefined);
  assert.deepEqual(api.calls, []);
});

test("Firefox's promise-based browser.* namespace is preferred over chrome.*", async () => {
  const firefox = createExtensionApi({ storage: { [QUEUE]: clips(1) }, style: 'promise' });
  const chrome = createExtensionApi();
  startWorker(chrome, { browser: firefox });

  firefox.runtime.onStartup.dispatch();
  await flush();
  assert.deepEqual(badgeTexts(firefox), ['1']);
  assert.equal(chrome.runtime.onStartup.listeners.length, 0);
});

test('storage read failures count as an empty queue and no licence', async () => {
  for (const style of ['throw', 'reject', 'callback-empty', 'promise-empty']) {
    const api = createExtensionApi({ storage: { [LICENSE]: VERIFIED, [QUEUE]: clips(2) } });
    const bg = startWorker(api);
    api.storage.local.style = style;

    await bg.updateQueueBadge();
    assert.deepEqual(badgeTexts(api), [''], style);
    assert.deepEqual(plain(await bg.appendClipToQueue(clip(3))), { ok: false, reason: 'pro_required' }, style);
  }
});

test('a clip the browser could not store is refused, and the queue and badge stay as they were (#54)', async () => {
  for (const style of ['throw', 'reject', 'callback-empty']) {
    const api = createExtensionApi({ storage: { [LICENSE]: VERIFIED, [QUEUE]: clips(4) } });
    const bg = startWorker(api);
    api.storage.local.writeStyle = style;

    assert.deepEqual(plain(await bg.appendClipToQueue(clip(5))), { ok: false, reason: 'not_saved', count: 4 }, style);
    assert.deepEqual(badgeTexts(api), [], style);
    assert.equal(api.data[QUEUE].length, 4, style);

    api.storage.local.writeStyle = 'promise';
    assert.deepEqual(plain(await bg.appendClipToQueue(clip(5))), { ok: true, count: 5 }, style);
  }
});

test('the badge update survives a missing colour API or a throwing badge API', async () => {
  const api = createExtensionApi({ storage: { [QUEUE]: clips(5) } });
  const bg = startWorker(api);

  delete api.action.setBadgeBackgroundColor;
  await bg.updateQueueBadge();
  assert.deepEqual(badgeTexts(api), ['5']);

  api.action.setBadgeText = () => {
    throw new Error('badge API gone');
  };
  await assert.doesNotReject(bg.updateQueueBadge());
});

test('without the action or storage APIs the worker degrades quietly', async () => {
  const noAction = createExtensionApi({ storage: { [QUEUE]: clips(2) } });
  delete noAction.action;
  await startWorker(noAction).updateQueueBadge();
  assert.deepEqual(noAction.calls, [], 'no badge API: storage is not even read');

  const noStorage = createExtensionApi();
  delete noStorage.storage;
  const bg = startWorker(noStorage);
  assert.deepEqual(plain(await bg.appendClipToQueue(clip(1))), { ok: false, reason: 'pro_required' });
  await bg.updateQueueBadge();
  assert.deepEqual(badgeTexts(noStorage), ['']);

  const noLocalArea = createExtensionApi();
  noLocalArea.storage = { onChanged: noLocalArea.storage.onChanged };
  await startWorker(noLocalArea).updateQueueBadge();
  assert.deepEqual(badgeTexts(noLocalArea), ['']);
});

test('without an extension API (e.g. evaluated in a plain JS shell) the script only exposes its helpers', async () => {
  for (const globals of [{}, { chrome: {} }]) {
    const realm = createRealm(globals);
    runScript('background.js', realm);
    const bg = realm.__CleanPrintBackground;
    await bg.updateQueueBadge();
    assert.deepEqual(plain(await bg.appendClipToQueue(clip(1))), { ok: false, reason: 'pro_required' });
  }
});
