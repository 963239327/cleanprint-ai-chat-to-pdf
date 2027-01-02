// Loads CleanPrint's src/ files the way the browser does: as classic scripts in their own global scope.
// Each file is compiled from its exact text under its file:// URL, so Node's coverage maps every hit back to src/.
import fs from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';

const SRC = new URL('../../src/', import.meta.url);
const compiled = new Map();

/** Runs src/<file> as a classic script in `context` (a vm context or a happy-dom Window) and returns its completion value. */
export function runScript(file, context) {
  let script = compiled.get(file);
  if (!script) {
    const url = new URL(file, SRC);
    script = new vm.Script(fs.readFileSync(url, 'utf8'), { filename: url.href });
    compiled.set(file, script);
  }
  return script.runInContext(context);
}

/** A bare JavaScript realm without a DOM, like an MV3 service worker or a Firefox background page script. */
export function createRealm(globals = {}, { withSelf = false } = {}) {
  const context = vm.createContext({ ...globals });
  if (withSelf) vm.runInContext('globalThis.self = globalThis;', context);
  return context;
}

/** The <body> markup of src/<file> without its <script> tags (the tests load the scripts themselves). */
export function pageBody(file) {
  const html = fs.readFileSync(new URL(file, SRC), 'utf8');
  return /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)[1].replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

export const FIXED_NOW = Date.UTC(2026, 11, 6, 12, 30, 0);

/**
 * A happy-dom window with the browser APIs that have side effects replaced by recorders:
 * timers run only when the test calls runTimers(), the clock is fixed at `now`, Math.random is constant,
 * print/scrollTo/close are recorded, and link-click downloads are captured instead of navigating.
 */
export function createPage({ url = 'https://example.com/', body = '', title, now = FIXED_NOW } = {}) {
  const window = new Window({
    url,
    settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true, disableIframePageLoading: true },
  });
  const { document } = window;
  if (title !== undefined) document.title = title;
  document.body.innerHTML = body;

  const errors = [];
  window.addEventListener('error', (ev) => errors.push(ev.error ?? ev.message));

  const timers = [];
  const printed = [];
  const scrolls = [];
  const downloads = [];
  const blobs = new Map();
  let closed = 0;

  const define = (name, value) => Object.defineProperty(window, name, { value, configurable: true, writable: true });
  let lastTimer = 0;
  define('setTimeout', (fn, ms) => {
    timers.push({ id: ++lastTimer, fn, ms });
    return lastTimer;
  });
  define('clearTimeout', (id) => {
    const at = timers.findIndex((t) => t.id === id);
    if (at !== -1) timers.splice(at, 1);
  });
  define('print', () => printed.push('print'));
  define('scrollTo', (x, y) => scrolls.push([x, y]));
  define('close', () => { closed++; });

  const RealDate = window.Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(now);
    }
    static now() {
      return now;
    }
  }
  define('Date', FixedDate);
  define('Math', Object.create(window.Math, { random: { value: () => 0.123456789 } }));

  const BaseURL = window.URL;
  class RecordingURL extends BaseURL {
    static createObjectURL(blob) {
      const href = `blob:${url}#${blobs.size + 1}`;
      blobs.set(href, { blob, revoked: false });
      return href;
    }
    static revokeObjectURL(href) {
      if (blobs.has(href)) blobs.get(href).revoked = true;
    }
  }
  define('URL', RecordingURL);

  window.addEventListener('click', (ev) => {
    const a = ev.target;
    if (a && a.tagName === 'A' && a.hasAttribute('download')) {
      ev.preventDefault();
      downloads.push({ href: a.getAttribute('href'), download: a.getAttribute('download'), attached: document.body.contains(a) });
    }
  });

  return {
    window,
    document,
    /** Uncaught exceptions thrown by event listeners on this page (happy-dom reports them as window "error" events). */
    errors,
    timers,
    printed,
    scrolls,
    downloads,
    blobs,
    get closedCount() {
      return closed;
    },
    /** Runs the pending timers (oldest first), including ones they schedule, and returns their delays. */
    runTimers() {
      const delays = [];
      while (timers.length) {
        const t = timers.shift();
        delays.push(t.ms);
        t.fn();
      }
      return delays;
    },
    load(file) {
      return runScript(file, window);
    },
    async close() {
      await window.happyDOM.close();
    },
  };
}

/** Closes the pages a test opened and fails the test if any of them had an uncaught error in an event listener. */
export async function closePages(pages) {
  const errors = pages.flatMap((page) => page.errors);
  while (pages.length) await pages.pop().close();
  if (errors.length) throw new AggregateError(errors, `uncaught page error: ${errors[0]?.message ?? errors[0]}`);
}

/** Lets every pending promise callback and queued microtask run (no wall-clock waiting). */
export async function flush(turns = 3) {
  for (let i = 0; i < turns; i++) await new Promise((resolve) => setImmediate(resolve));
}
