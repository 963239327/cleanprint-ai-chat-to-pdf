// Test doubles for the WebExtension APIs CleanPrint uses (runtime, storage, tabs, scripting, action).
//
// Every async call answers in the style set on its API group (`api.storage.local.style = 'promise'`, …):
//   'callback'        Chrome: the callback runs with the result and the call returns nothing
//   'callback-empty'  Chrome after an internal error: the callback runs with no result and runtime.lastError is set
//   'promise'         Firefox browser.*: the call returns a promise and ignores the callback
//   'promise-empty'   the returned promise resolves with nothing
//   'reject'          the returned promise rejects
//   'throw'           the call throws synchronously (e.g. a missing permission)

export function createEvent() {
  const listeners = [];
  return {
    listeners,
    addListener(fn) {
      listeners.push(fn);
    },
    /** Calls every listener with `args` and returns what each one returned. */
    dispatch(...args) {
      return listeners.map((fn) => fn(...args));
    },
  };
}

function answer(runtime, style, value, callback) {
  switch (style) {
    case 'throw':
      throw new Error('extension API unavailable');
    case 'promise':
      return Promise.resolve(value);
    case 'promise-empty':
      return Promise.resolve(undefined);
    case 'reject':
      return Promise.reject(new Error('extension API failed'));
    case 'callback-empty':
      queueMicrotask(() => {
        runtime.lastError = { message: 'extension API failed' };
        try {
          callback();
        } finally {
          runtime.lastError = undefined;
        }
      });
      return undefined;
    default:
      queueMicrotask(() => callback(value));
      return undefined;
  }
}

/**
 * A fake `chrome`/`browser` object. `storage` seeds chrome.storage.local; `activeTab` is what tabs.query returns.
 * Calls are recorded in `api.calls` as [name, ...args]; storage writes fire storage.onChanged like the browser.
 */
export function createExtensionApi({ storage = {}, style = 'callback', activeTab = null } = {}) {
  const calls = [];
  const data = structuredClone(storage);
  const onChanged = createEvent();

  const runtime = {
    id: 'cleanprint-test',
    lastError: undefined,
    getURL: (path) => `chrome-extension://cleanprint-test/${path}`,
    onInstalled: createEvent(),
    onStartup: createEvent(),
    onMessage: createEvent(),
    /** How the rest of the extension answers runtime.sendMessage; returns the response (or a promise of it). */
    messageHandler: undefined,
    sendMessage(msg, callback) {
      calls.push(['runtime.sendMessage', structuredClone(msg)]);
      Promise.resolve(runtime.messageHandler?.(structuredClone(msg))).then((res) => callback?.(res));
    },
    openOptionsPage() {
      calls.push(['runtime.openOptionsPage']);
    },
  };

  const local = {
    style,
    get(keys, callback) {
      calls.push(['storage.get', structuredClone(keys)]);
      const res = {};
      for (const k of [].concat(keys)) if (k in data) res[k] = structuredClone(data[k]);
      return answer(runtime, local.style, res, callback);
    },
    /** Answer style for writes when it differs from reads. */
    writeStyle: undefined,
    set(patch, callback) {
      calls.push(['storage.set', structuredClone(patch)]);
      const style = local.writeStyle ?? local.style;
      const result = answer(runtime, style, undefined, callback);
      if (style === 'throw' || style === 'reject' || style === 'callback-empty') return result;
      const changes = {};
      for (const [k, v] of Object.entries(patch)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      queueMicrotask(() => onChanged.dispatch(structuredClone(changes), 'local'));
      return result;
    },
  };

  const tabs = {
    style,
    activeTab,
    query(info, callback) {
      calls.push(['tabs.query', structuredClone(info)]);
      return answer(runtime, tabs.style, tabs.activeTab ? [tabs.activeTab] : [], callback);
    },
    create(props) {
      calls.push(['tabs.create', structuredClone(props)]);
    },
  };

  const scripting = {
    /** An answer style, or a function of the call details that returns one. */
    style,
    /** Produces the injection results for `details`; tests replace it to run code in a fake tab. */
    run: () => [],
    executeScript(details, callback) {
      calls.push(['scripting.executeScript', structuredClone(details.files ? { files: details.files } : { args: details.args })]);
      const how = typeof scripting.style === 'function' ? scripting.style(details) : scripting.style;
      if (how === 'throw' || how === 'callback-empty' || how === 'promise-empty' || how === 'reject') {
        return answer(runtime, how, undefined, callback);
      }
      return answer(runtime, how, scripting.run(details), callback);
    },
  };

  const action = {
    setBadgeText(details) {
      calls.push(['action.setBadgeText', structuredClone(details)]);
    },
    setBadgeBackgroundColor(details) {
      calls.push(['action.setBadgeBackgroundColor', structuredClone(details)]);
    },
  };

  return { calls, data, runtime, storage: { local, onChanged }, tabs, scripting, action };
}

/** Delivers `msg` to the api's runtime.onMessage listeners the way the browser does and resolves with the response. */
export function deliverMessage(api, msg, sender = {}) {
  return new Promise((resolve) => {
    let keepOpen = false;
    const sendResponse = (res) => resolve(res);
    for (const fn of api.runtime.onMessage.listeners) {
      if (fn(msg, sender, sendResponse) === true) keepOpen = true;
    }
    if (!keepOpen) queueMicrotask(() => resolve(undefined));
  });
}

/** Names of the recorded calls, e.g. ['storage.get', 'action.setBadgeText']. */
export const callNames = (api) => api.calls.map((c) => c[0]);

/** The recorded calls named `name`, without the name. */
export const callsTo = (api, name) => api.calls.filter((c) => c[0] === name).map((c) => c.slice(1));

/** Copies a value made inside a test realm into this one, so assert.deepStrictEqual can compare it. */
export const plain = (value) => (value === undefined ? undefined : structuredClone(value));
