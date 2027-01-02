/**
 * CleanPrint & AI-Chat to PDF Studio — Options & License Manager
 */
(function (root) {
  'use strict';

  var api = (typeof browser !== 'undefined' && browser && browser.runtime)
    ? browser
    : (typeof chrome !== 'undefined' && chrome && chrome.runtime ? chrome : null);

  var SETTINGS_KEY = 'cleanprint_settings_v1';
  var LICENSE_KEY = 'cleanprint_license_v1';
  var LANG_KEY = 'cleanprint_lang_v1';

  // The page follows the popup's language (#29): the saved choice, else the browser language. The HTML is English.
  var I18N = {
    en: {
      badgePro: 'PRO LIFETIME UNLOCKED',
      badgeFree: 'FREE EDITION',
      statusPro: 'Active Gumroad Pro License verified. All Multi-Tab & Booklet features unlocked.',
      needKey: 'Please paste the Gumroad License Key from your receipt.',
      offline: 'Network unreachable — please connect to verify your Gumroad License Key.',
      invalid: 'Invalid or refunded Gumroad License Key. Expected XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX.',
      cleared: 'License cleared on this browser profile.',
      saved: '✓ Saved!',
      keyNotSaved: 'Pro is on for now, but the browser could not save your key. Remove a clip to free space, then enter the key again.',
      notCleared: 'Not cleared: the browser could not save the change, so the key is still stored here. Free some space, then press Reset Key again.',
      prefsNotSaved: 'Not saved: the browser could not store the change. Free some space, then try again.'
    },
    zh: {
      badgePro: 'PRO 终身版已解锁',
      badgeFree: '免费版',
      statusPro: 'Gumroad Pro 激活密钥已验证，多标签合集与小册子等全部功能已解锁。',
      needKey: '请粘贴 Gumroad 收据里的激活密钥。',
      offline: '网络不可用，请联网后再验证 Gumroad 激活密钥。',
      invalid: 'Gumroad 激活密钥无效或已退款。格式应为 XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX。',
      cleared: '已在此浏览器配置中清除激活密钥。',
      saved: '✓ 已保存！',
      keyNotSaved: '本次已激活 Pro，但浏览器没能保存密钥。请先移除一条剪藏腾出空间，再重新输入密钥。',
      notCleared: '没有清除：浏览器没能保存更改，密钥仍在本机。请先腾出空间，再点一次「重置密钥」。',
      prefsNotSaved: '没有保存：浏览器没能保存更改。请先腾出空间，再试一次。',
      title: 'CleanPrint 网页与 AI 对话转 PDF — 设置与激活',
      appName: 'CleanPrint 网页与 AI 对话转 PDF',
      headerSub: '100% 本地运行的 Manifest V3 扩展 · CraftLeaf Studio 出品',
      licenseTitle: '🔑 激活 Pro 终身版（一次性 $5.99）',
      licenseDesc1: '解锁多文章打印队列合集（自动生成目录）、学术衬线 / 极简瑞士 / 双栏学习 / 2-Up 小册子主题，以及浏览器页眉页脚移除。同时支持 ',
      licenseDesc2: ' 和通用 ',
      licenseDesc3: ' 的 Gumroad 激活密钥。',
      licenseKeyLabel: 'Gumroad 激活密钥',
      verifyBtn: '验证并激活',
      resetBtn: '重置密钥',
      getKeyLink: '获取 CleanPrint Pro 激活密钥（$5.99）→',
      studioLink: '打开多标签打印队列工作室 →',
      prefsTitle: '🖨️ CleanPrint 默认偏好',
      lowInkTitle: '默认开启省墨打印样式',
      lowInkDesc: '去掉深色代码块底色和彩色背景，最多可省 65% 的墨粉/墨水。',
      hideImagesTitle: '默认隐藏文章图片',
      hideImagesDesc: '只保留文字、表格和代码块，做成最紧凑的学习讲义。',
      fontSizeTitle: '默认打印字号（pt）',
      fontSizeDesc: '建议：A4 和 US Letter 纸用 11.5pt – 12.5pt，阅读最舒适。',
      saveBtn: '保存偏好',
      privacyTitle: '🛡️ 严格的零数据收集隐私保证',
      privLocalTitle: '100% 本地处理：',
      privLocalDesc: '每篇网页文章和 AI 对话（ChatGPT、Claude、Copilot、DeepSeek、GitHub）都只在你的浏览器本地内存中净化。',
      privPermTitle: '最小权限：',
      privPermDesc1: '只使用 ',
      listComma: '、',
      privPermDesc2: ' 和 ',
      privPermDesc3: ' 权限。CleanPrint 不会在你没有点击的页面上后台运行。',
      privNoTrackTitle: '零统计、零遥测：',
      privNoTrackDesc: '没有 Google Analytics、没有崩溃追踪、没有外部云端 PDF 服务器，也不收集任何个人数据。',
      policyLabel: '完整公开隐私政策：'
    }
  };
  var lang = 'en';

  function t(key) {
    return I18N[lang][key];
  }

  function applyLanguage() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    if (lang !== 'zh') return;
    document.title = t('title');
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (node) {
      node.textContent = t(node.getAttribute('data-i18n'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-label]'), function (node) {
      node.setAttribute('aria-label', t(node.getAttribute('data-i18n-label')));
    });
  }

  function storageGet(keys) {
    if (!api || !api.storage || !api.storage.local) return Promise.resolve({});
    return new Promise(function (resolve) {
      try {
        var p = api.storage.local.get(keys, function (res) { resolve(res || {}); });
        if (p && typeof p.then === 'function') {
          p.then(function (res) { resolve(res || {}); }).catch(function () { resolve({}); });
        }
      } catch (_e) { resolve({}); }
    });
  }

  // Resolves to false when the browser did not save, e.g. extension storage is full (#54).
  function storageSet(obj) {
    if (!api || !api.storage || !api.storage.local) return Promise.resolve(true);
    return new Promise(function (resolve) {
      try {
        var p = api.storage.local.set(obj, function () { resolve(!(api.runtime && api.runtime.lastError)); });
        if (p && typeof p.then === 'function') {
          p.then(function () { resolve(true); }).catch(function () { resolve(false); });
        }
      } catch (_e) { resolve(false); }
    });
  }

  function renderLicenseUi(licObj) {
    var badge = document.getElementById('optTierBadge');
    var statusEl = document.getElementById('optLicenseStatus');
    var resetBtn = document.getElementById('optBtnDeactivate');
    var inp = document.getElementById('optLicenseInput');

    if (licObj && licObj.unlocked) {
      badge.textContent = t('badgePro');
      badge.classList.add('pro');
      inp.value = licObj.key || '••••••••-GUMROAD-VERIFIED';
      statusEl.textContent = t('statusPro');
      statusEl.className = 'status-msg ok';
      resetBtn.classList.remove('hidden');
    } else {
      badge.textContent = t('badgeFree');
      badge.classList.remove('pro');
      resetBtn.classList.add('hidden');
    }
  }

  function showFree(message) {
    document.getElementById('optLicenseInput').value = '';
    document.getElementById('optLicenseStatus').textContent = message;
    document.getElementById('optLicenseStatus').className = 'status-msg';
    renderLicenseUi(null);
  }

  // Reset Key in another tab, or a key another page removed because Gumroad rejected it (#75).
  function followRemovedKey(changes, area) {
    if (area !== 'local' || !changes[LICENSE_KEY]) return;
    var licence = changes[LICENSE_KEY].newValue;
    if (root.CleanPrintPages.savedKey(licence)) return;
    var wasReset = root.CleanPrintPages.forgetIfReset(licence);
    if (document.getElementById('optTierBadge').classList.contains('pro')) showFree(wasReset ? t('cleared') : '');
  }

  function showLicenseError(key) {
    var statusEl = document.getElementById('optLicenseStatus');
    statusEl.textContent = t(key);
    statusEl.className = 'status-msg err';
  }

  // An owner whose saved key could not be checked is told why the page says FREE (#71); a newer message stays.
  function explainOffline() {
    storageGet([LICENSE_KEY]).then(function (now) {
      if (root.CleanPrintPages.savedKey(now[LICENSE_KEY]) && !document.getElementById('optLicenseStatus').textContent) {
        showLicenseError('offline');
      }
    });
  }

  function unlockWith(key, isSaved) {
    root.CraftLeafSDK.verifyLicense('cleanPrintPro', key).then(function (res) {
      if (!res || !res.valid) {
        showLicenseError(res && res.reason === 'network_error' ? 'offline' : 'invalid');
        return;
      }
      if (!isSaved) {
        unlocked(key, res.mode);
        return;
      }
      storageGet([LICENSE_KEY]).then(function (now) {
        if (root.CleanPrintPages.forgetIfReset(now[LICENSE_KEY])) showLicenseError('needKey');
        else unlocked(key, res.mode);
      });
    });
  }

  function unlocked(key, mode) {
    var patch = {};
    patch[LICENSE_KEY] = { key: key, mode: mode, cachedAt: new Date().toISOString() };
    storageSet(patch).then(function (saved) {
      renderLicenseUi({ unlocked: true, mode: 'gumroad', key: key });
      if (!saved) showLicenseError('keyNotSaved');
    });
  }

  // The installed version, never one typed into the page (#70).
  function showVersion() {
    var manifest = (api && api.runtime.getManifest && api.runtime.getManifest()) || {};
    if (manifest.version) document.getElementById('optVersion').textContent = 'v' + manifest.version + ' · ';
  }

  function initOptions() {
    showVersion();
    var sdkUnlocked = Boolean(root.CraftLeafSDK && root.CraftLeafSDK.isUnlocked('cleanPrintPro', 'CLEANPRO'));

    storageGet([SETTINGS_KEY, LICENSE_KEY, LANG_KEY]).then(function (data) {
      var savedLang = data[LANG_KEY];
      lang = savedLang === 'zh' || (savedLang !== 'en' && /^zh/i.test(navigator.language || '')) ? 'zh' : 'en';
      applyLanguage();
      var prefs = data[SETTINGS_KEY] || { lowInk: true, hideImages: false, fontSize: 12 };
      document.getElementById('optLowInk').checked = Boolean(prefs.lowInk);
      document.getElementById('optHideImages').checked = Boolean(prefs.hideImages);
      document.getElementById('optFontSize').value = String(prefs.fontSize || 12);

      var lic = data[LICENSE_KEY];
      // Up to 1.1.11, Reset Key left the SDK's copy behind (#51).
      root.CleanPrintPages.forgetIfReset(lic);
      if (sdkUnlocked) {
        renderLicenseUi({ unlocked: true, mode: 'gumroad' });
      } else if (root.CleanPrintPages.savedKey(lic) && root.CraftLeafSDK) {
        renderLicenseUi(null);
        root.CraftLeafSDK.verifyLicense('cleanPrintPro', root.CleanPrintPages.savedKey(lic)).then(function (vRes) {
          if (vRes && vRes.valid) {
            storageGet([LICENSE_KEY]).then(function (now) {
              if (!root.CleanPrintPages.forgetIfReset(now[LICENSE_KEY])) renderLicenseUi({ unlocked: true, mode: 'gumroad' });
            });
          } else if (vRes && vRes.reason !== 'network_error') {
            var clearPatch = {};
            clearPatch[LICENSE_KEY] = null;
            storageSet(clearPatch);
          } else if (vRes) {
            explainOffline();
          }
        });
      } else {
        renderLicenseUi(null);
      }
    });

    if (api && api.storage && api.storage.onChanged) api.storage.onChanged.addListener(followRemovedKey);

    document.getElementById('optBtnVerify').addEventListener('click', function () {
      var typed = (document.getElementById('optLicenseInput').value || '').trim();
      if (!root.CraftLeafSDK) {
        showLicenseError('needKey');
        return;
      }
      if (typed) {
        unlockWith(typed, false);
        return;
      }
      // An owner whose key could not be checked on open can retry without pasting it again, as in the popup (#67).
      storageGet([LICENSE_KEY]).then(function (stored) {
        var key = root.CleanPrintPages.savedKey(stored[LICENSE_KEY]);
        if (key) unlockWith(key, true);
        else showLicenseError('needKey');
      });
    });

    document.getElementById('optBtnDeactivate').addEventListener('click', function () {
      root.CleanPrintPages.forgetCachedKeys();
      var patch = {};
      patch[LICENSE_KEY] = { unlocked: false };
      storageSet(patch).then(function (saved) {
        if (!saved) {
          showLicenseError('notCleared');
          return;
        }
        showFree(t('cleared'));
      });
    });

    var toastTimer;
    document.getElementById('optBtnSavePrefs').addEventListener('click', function () {
      storageGet([SETTINGS_KEY]).then(function (data) {
        var existing = data[SETTINGS_KEY] || {};
        var fs = Number(document.getElementById('optFontSize').value) || 12;
        if (fs < 10) fs = 10;
        if (fs > 16) fs = 16;
        var updated = Object.assign({}, existing, {
          lowInk: Boolean(document.getElementById('optLowInk').checked),
          hideImages: Boolean(document.getElementById('optHideImages').checked),
          fontSize: fs
        });
        var patch = {};
        patch[SETTINGS_KEY] = updated;
        storageSet(patch).then(function (saved) {
          var toast = document.getElementById('optSaveToast');
          toast.textContent = t(saved ? 'saved' : 'prefsNotSaved');
          toast.classList.toggle('err', !saved);
          // An earlier save's timer must not wipe this message (#66 review).
          clearTimeout(toastTimer);
          if (saved) toastTimer = setTimeout(function () { toast.textContent = ''; }, 2200);
        });
      });
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initOptions);
    } else {
      initOptions();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
