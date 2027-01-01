/**
 * CleanPrint & AI-Chat to PDF Studio — Extension Popup Controller
 * Uses strictly activeTab + scripting + storage. Zero external network telemetry.
 */
(function (root) {
  'use strict';

  var api = (typeof browser !== 'undefined' && browser && browser.runtime)
    ? browser
    : (typeof chrome !== 'undefined' && chrome && chrome.runtime ? chrome : null);

  var SETTINGS_KEY = 'cleanprint_settings_v1';
  var QUEUE_KEY = 'cleanprint_queue_v1';
  // A full queue refuses new clips; only the user removes clips (#39).
  var MAX_QUEUE = 40;
  var LICENSE_KEY = 'cleanprint_license_v1';
  var LANG_KEY = 'cleanprint_lang_v1';
  var EXPORTS_KEY = 'cleanprint_exports_v1';
  var RATING_KEY = 'cleanprint_rating_v1';
  var RATE_AFTER_EXPORTS = 3;
  var AMO_REVIEWS_URL = 'https://addons.mozilla.org/firefox/addon/cleanprint-ai-chat-to-pdf/reviews/';
  var EDGE_STORE_URL = 'https://microsoftedge.microsoft.com/addons/detail/niahhcohdbfbndndfabaffkojngfldag';

  var I18N = {
    en: {
      clutterRemoved: 'Clutter Stripped',
      inkSaved: 'Est. Ink Saved',
      cleanPages: 'Vector Pages',
      purifyBtn: 'Purify Article / AI Chat',
      exitPurifyBtn: 'Restore Original Web View',
      printPdfBtn: 'Instant Print / Save Vector PDF',
      freeControlsTitle: 'CLEAN READER & ECO INK',
      lowInkTitle: 'Eco Low-Ink Print Stylesheet',
      tierFree: 'FREE',
      switchLang: 'Switch Language',
      lowInkDesc: 'Strips dark fills & terminal backgrounds; crisp borders',
      hideImagesTitle: 'Hide Article Images',
      hideImagesDesc: 'Text & code only for compact study handouts',
      fontSizeTitle: 'Print Font Size',
      proStudioTitle: 'PRO MULTI-TAB & BOOKLET STUDIO',
      clipToQueueBtn: '+ Clip Tab / Selection',
      openQueueBtn: 'Queue & TOC',
      themeTitle: 'Typography & Booklet Theme',
      themeStandard: 'Modern Clean Sans (Free)',
      themeAcademicLocked: '🔒 Academic Serif Paper (Pro)',
      themeSwissLocked: '🔒 Minimalist Swiss Grid (Pro)',
      themeTwoColLocked: '🔒 Compact 2-Column Study Sheet (Pro)',
      themeBookletLocked: '🔒 2-Up Landscape Booklet (Pro)',
      themeAcademicUnlocked: 'Academic Serif Paper (Pro)',
      themeSwissUnlocked: 'Minimalist Swiss Grid (Pro)',
      themeTwoColUnlocked: 'Compact 2-Column Study Sheet (Pro)',
      themeBookletUnlocked: '2-Up Landscape Booklet (Pro)',
      headerFooterTitle: 'Remove Browser URL/Date Headers',
      unlockPitch: 'One-time {price} lifetime key — unlocks Multi-Tab PDF Queue + TOC, 4 Pro Themes & Marginless Header Remover.',
      activateBtn: 'Unlock',
      getLicenseLink: 'Get Lifetime Key ({price}) →',
      optionsLink: 'Settings & Privacy',
      privacyFooter: 'Zero cloud uploads · Runs 100% offline in your browser',
      restrictedMsg: 'Browser internal page detected. Switch to any web article, GitHub doc, or AI chat (ChatGPT / Claude / Copilot) to purify & print.',
      storeMsg: 'Extension stores block every extension. Open an AI chat or an article, or try the sample chat.',
      practiceBtn: 'Try it on a sample chat →',
      proRequiredHint: 'Paste your {price} Gumroad License Key below to unlock Multi-Tab Queue & Pro Themes.',
      clippedOk: 'Clipped to Print Queue! Total items: ',
      clippedSelOk: 'Clipped highlighted selection! Total items: ',
      keyValidMsg: 'Pro Studio Unlocked! Lifetime features active.',
      chatIncomplete: 'Part of this conversation could not be read. Compare the result with the page.',
      keyOfflineMsg: 'Network unreachable — please connect to verify your Gumroad License Key.',
      keyInvalidMsg: 'Invalid or refunded Gumroad License Key (XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX).',
      licenseKeyLabel: 'Gumroad License Key',
      statusIdle: '100% Local · Zero Tracking',
      statusAiChat: ' · AI Q&A Ready',
      statusLocal: ' · Local Mode',
      clipFailed: 'Could not extract readable blocks from this tab.',
      notSaved: 'Not saved: the queue is out of space. Print or remove a clip first.',
      needKey: 'Please paste the Gumroad License Key from your receipt.',
      keyNotSaved: 'Pro is on for now, but the browser could not save your key. Remove a clip to free space, then enter the key again.',
      queueFull: 'Queue is full (40 clips). Remove one in Queue & TOC first; nothing was replaced.',
      rateAsk: 'Enjoying CleanPrint? Rate it in the store →',
      rateDismiss: 'Dismiss'
    },
    zh: {
      clutterRemoved: '移除广告杂项',
      inkSaved: '预计省墨比例',
      cleanPages: '矢量排版页数',
      purifyBtn: '一键净化网页 / AI 对话',
      exitPurifyBtn: '退出净版 · 恢复原网页',
      printPdfBtn: '立即打印 / 导出高清矢量 PDF',
      freeControlsTitle: '免费净版阅读与省墨控制',
      lowInkTitle: '环保省墨打印模式',
      tierFree: '免费版',
      switchLang: '切换语言',
      lowInkDesc: '去除代码块黑底与深色背景，保留清晰细线边框',
      hideImagesTitle: '隐藏正文配图',
      hideImagesDesc: '纯文本与代码紧凑排版，适合复习讲义打印',
      fontSizeTitle: '打印正文字号',
      proStudioTitle: 'PRO 多标签合并与专业拼版工坊',
      clipToQueueBtn: '+ 加入多页待印队列',
      openQueueBtn: '合并打印台',
      themeTitle: '专业排版与双栏小册子主题',
      themeStandard: '现代清爽无衬线 (免费)',
      themeAcademicLocked: '🔒 学术论文衬线排版 (Pro)',
      themeSwissLocked: '🔒 极简瑞士网格排版 (Pro)',
      themeTwoColLocked: '🔒 紧凑双栏复习讲义 (Pro)',
      themeBookletLocked: '🔒 横向双页对折小册子 (Pro)',
      themeAcademicUnlocked: '学术论文衬线排版 (Pro)',
      themeSwissUnlocked: '极简瑞士网格排版 (Pro)',
      themeTwoColUnlocked: '紧凑双栏复习讲义 (Pro)',
      themeBookletUnlocked: '横向双页对折小册子 (Pro)',
      headerFooterTitle: '自动隐藏浏览器页眉网址与日期',
      unlockPitch: '{price} 一次买断终身解锁：跨标签多文章合并导出 PDF（自动生成目录）、4 款专业排版与去页眉页脚。',
      activateBtn: '激活解锁',
      getLicenseLink: '获取终身激活码 ({price}) →',
      optionsLink: '偏好与隐私说明',
      privacyFooter: '零云端上传 · 100% 浏览器纯本地离线处理',
      restrictedMsg: '当前为浏览器系统内置页。请切换到任意网页文章、GitHub 文档或 ChatGPT / Claude / Copilot 对话页使用。',
      storeMsg: '扩展商店页面不允许任何扩展运行。请打开一个 AI 对话或文章页，或先用示例对话试试。',
      practiceBtn: '用示例对话试试 →',
      proRequiredHint: '请在下方粘贴 Gumroad 订单回执上的 License Key 解锁跨标签合并队列与专业主题。',
      clippedOk: '已加入合并打印队列！当前共 ',
      clippedSelOk: '已截取选中内容入队！当前共 ',
      keyValidMsg: 'Pro 专业版已永久激活！全部高级功能已解锁。',
      chatIncomplete: '这段对话有一部分没能读取，请把结果和原网页核对。',
      keyOfflineMsg: '网络不可用，请联网后再验证 Gumroad 激活密钥。',
      keyInvalidMsg: 'Gumroad 激活密钥无效或已退款，请核对订单回执上的 License Key',
      licenseKeyLabel: 'Gumroad 激活密钥',
      statusIdle: '100% 本地处理 · 零跟踪',
      statusAiChat: ' · AI 问答已就绪',
      statusLocal: ' · 本地模式',
      clipFailed: '无法从此标签页提取可读内容。',
      notSaved: '没有保存：队列空间已满。请先打印或移除一条剪藏。',
      needKey: '请粘贴 Gumroad 收据里的激活密钥。',
      keyNotSaved: '本次已激活 Pro，但浏览器没能保存密钥。请先移除一条剪藏腾出空间，再重新输入密钥。',
      queueFull: '队列已满（40 条）。请先在「合并打印台」里移除一条；现有内容没有被替换。',
      rateAsk: '觉得 CleanPrint 好用？去商店给个评分 →',
      rateDismiss: '关闭提示'
    }
  };

  var uiState = {
    lang: 'en',
    isPro: false,
    activeTabId: null,
    canScriptTab: false,
    onStorePage: false,
    readerActive: false,
    lastStatus: null,
    licenseMsg: null,
    feedback: null,
    queueCount: 0,
    settings: {
      lowInk: true,
      hideImages: false,
      fontSize: 12,
      theme: 'standard',
      removeHeaderFooter: false
    }
  };

  function storageGet(keys) {
    if (!api || !api.storage || !api.storage.local) return Promise.resolve({});
    return new Promise(function (resolve) {
      try {
        var p = api.storage.local.get(keys, function (res) { resolve(res || {}); });
        if (p && typeof p.then === 'function') {
          p.then(function (res) { resolve(res || {}); }).catch(function () { resolve({}); });
        }
      } catch (_e) {
        resolve({});
      }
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
      } catch (_e) {
        resolve(false);
      }
    });
  }

  function queryActiveTab() {
    if (!api || !api.tabs || !api.tabs.query) return Promise.resolve(null);
    return new Promise(function (resolve) {
      try {
        var p = api.tabs.query({ active: true, currentWindow: true }, function (tabs) {
          resolve((tabs && tabs[0]) || null);
        });
        if (p && typeof p.then === 'function') {
          p.then(function (tabs) { resolve((tabs && tabs[0]) || null); }).catch(function () { resolve(null); });
        }
      } catch (_e) {
        resolve(null);
      }
    });
  }

  function ensurePurifierInjected(tabId) {
    if (!api || !api.scripting || !api.scripting.executeScript) {
      return Promise.resolve(false);
    }
    return new Promise(function (resolve) {
      try {
        var p = api.scripting.executeScript({
          target: { tabId: tabId },
          files: ['docx.js', 'purifier.js']
        }, function () {
          if (api.runtime && api.runtime.lastError) {
            resolve(false);
            return;
          }
          resolve(true);
        });
        if (p && typeof p.then === 'function') {
          p.then(function () { resolve(true); }).catch(function () { resolve(false); });
        }
      } catch (_e) {
        resolve(false);
      }
    });
  }

  function callTabPurifier(methodName, arg1, arg2) {
    if (!uiState.activeTabId || !uiState.canScriptTab) {
      return Promise.resolve(null);
    }
    return ensurePurifierInjected(uiState.activeTabId).then(function (ok) {
      if (!ok) return null;
      return new Promise(function (resolve) {
        try {
          var exec = api.scripting.executeScript({
            target: { tabId: uiState.activeTabId },
            func: function (mName, a1, a2) {
              var studio = window.__CleanPrintStudio;
              if (!studio || typeof studio[mName] !== 'function') return null;
              return studio[mName](a1, a2);
            },
            args: [methodName, arg1 === undefined ? null : arg1, arg2 === undefined ? null : arg2]
          }, function (results) {
            if (api.runtime && api.runtime.lastError) {
              resolve(null);
              return;
            }
            resolve(results && results[0] ? results[0].result : null);
          });
          if (exec && typeof exec.then === 'function') {
            exec.then(function (results) {
              resolve(results && results[0] ? results[0].result : null);
            }).catch(function () { resolve(null); });
          }
        } catch (_e) {
          resolve(null);
        }
      });
    });
  }

  function t(key) {
    /* node:coverage ignore next */ // defensive: uiState.lang is only ever 'en' or 'zh'
    var dict = I18N[uiState.lang] || I18N.en;
    return (dict[key] || I18N.en[key] || key).replace('{price}', proPrice());
  }

  function proConfig() {
    var cfg = (root.CraftLeafSDK && root.CraftLeafSDK.getConfig && root.CraftLeafSDK.getConfig()) || {};
    return (cfg.products && cfg.products.cleanPrintPro) || {};
  }

  // The price shown must be the price the buy link charges: CNY only when a Chinese checkout exists (#13).
  function proPrice() {
    var prodCfg = proConfig();
    if (uiState.lang === 'zh' && prodCfg.checkoutUrlZh && prodCfg.priceCny) return prodCfg.priceCny;
    return prodCfg.priceUsd || '$5.99';
  }

  function refreshTranslations() {
    document.documentElement.lang = uiState.lang === 'zh' ? 'zh-CN' : 'en';
    document.getElementById('langBtn').textContent = uiState.lang === 'en' ? '中文' : 'EN';
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (node) {
      var key = node.getAttribute('data-i18n');
      if (key === 'purifyBtn') {
        node.textContent = uiState.readerActive ? t('exitPurifyBtn') : t('purifyBtn');
      } else if (key === 'themeAcademic') {
        node.textContent = uiState.isPro ? t('themeAcademicUnlocked') : t('themeAcademicLocked');
      } else if (key === 'themeSwiss') {
        node.textContent = uiState.isPro ? t('themeSwissUnlocked') : t('themeSwissLocked');
      } else if (key === 'themeTwoCol') {
        node.textContent = uiState.isPro ? t('themeTwoColUnlocked') : t('themeTwoColLocked');
      } else if (key === 'themeBooklet') {
        node.textContent = uiState.isPro ? t('themeBookletUnlocked') : t('themeBookletLocked');
      } else {
        node.textContent = t(key);
      }
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-label]'), function (node) {
      var label = t(node.getAttribute('data-i18n-label'));
      node.setAttribute('aria-label', label);
      if (node.hasAttribute('title')) node.setAttribute('title', label);
    });
    document.getElementById('langBtn').title = t('switchLang');
    if (uiState.lastStatus) renderStatusLine(uiState.lastStatus);
    renderLicenseMsg();
    renderQueueFeedback();
    document.getElementById('restrictedText').textContent = t(restrictedKey());
  }

  // On an extension store the popup offers the practice chat instead (#20).
  function restrictedKey() {
    return uiState.onStorePage ? 'storeMsg' : 'restrictedMsg';
  }

  function showRestricted(tab) {
    uiState.canScriptTab = false;
    uiState.onStorePage = Boolean(tab && root.CleanPrintPages.isStorePage(tab.url));
    document.getElementById('restrictedText').textContent = t(restrictedKey());
    document.getElementById('btnPractice').classList.toggle('hidden', !uiState.onStorePage);
    document.getElementById('restrictedBanner').classList.remove('hidden');
    document.getElementById('btnPurify').disabled = true;
    document.getElementById('btnPrint').disabled = true;
  }

  function syncProControls() {
    document.getElementById('selTheme').value = (uiState.isPro && uiState.settings.theme) || 'standard';
    document.getElementById('chkRemoveHeaderFooter').checked = uiState.isPro && Boolean(uiState.settings.removeHeaderFooter);
  }

  function syncProVisualState() {
    var tierBadge = document.getElementById('tierBadge');
    var proLockLabel = document.getElementById('proLockLabel');
    var unlockDrawer = document.getElementById('unlockDrawer');

    if (uiState.isPro) {
      tierBadge.textContent = 'PRO';
      tierBadge.classList.add('is-pro');
      proLockLabel.textContent = uiState.lang === 'zh' ? 'PRO 已激活' : 'PRO UNLOCKED';
      proLockLabel.classList.add('unlocked');
      unlockDrawer.classList.add('hidden');
    } else {
      tierBadge.textContent = t('tierFree');
      tierBadge.classList.remove('is-pro');
      proLockLabel.textContent = 'PRO · ' + proPrice();
      proLockLabel.classList.remove('unlocked');
      unlockDrawer.classList.remove('hidden');
    }

    var prodCfg = proConfig();
    var buyLink = document.getElementById('lnkBuyPro');
    if (buyLink) {
      buyLink.href = (uiState.lang === 'zh' ? prodCfg.checkoutUrlZh : prodCfg.checkoutUrlEn) ||
        'https://963239327.github.io/craftleaf-studio/extensions/cleanprint/#pro';
    }
    refreshTranslations();
  }

  function renderStatusMetrics(status) {
    var btnPurify = document.getElementById('btnPurify');
    var btnPurifyLabel = document.getElementById('btnPurifyLabel');
    if (!status) {
      uiState.readerActive = false;
      btnPurify.classList.remove('is-active');
      btnPurifyLabel.textContent = t('purifyBtn');
      return;
    }
    uiState.readerActive = Boolean(status.active);
    if (uiState.readerActive) {
      btnPurify.classList.add('is-active');
      btnPurifyLabel.textContent = t('exitPurifyBtn');
    } else {
      btnPurify.classList.remove('is-active');
      btnPurifyLabel.textContent = t('purifyBtn');
    }

    uiState.lastStatus = status;
    document.getElementById('chatIncomplete').classList.toggle('hidden', !status.incomplete);
    renderStatusLine(status);
    document.getElementById('metricClutter').textContent = String(status.clutterRemoved || 6);
    document.getElementById('metricInk').textContent = '~' + String(status.inkSavedPct || (uiState.settings.lowInk ? 58 : 28)) + '%';
    document.getElementById('metricPages').textContent = '~' + String(status.estPages || 2) + 'p';
  }

  function renderStatusLine(status) {
    document.getElementById('statusPlatform').textContent =
      status.platform + t(status.pageType === 'ai-chat' ? 'statusAiChat' : 'statusLocal');
  }

  // The reader in the tab gets the popup's language with the settings; it is not stored with them (#29).
  function readerSettings() {
    return Object.assign({}, uiState.settings, { lang: uiState.lang });
  }

  function saveAndPushSettings() {
    var patch = {};
    patch[SETTINGS_KEY] = uiState.settings;
    storageSet(patch);
    document.getElementById('metricInk').textContent = uiState.settings.lowInk ? '~60%' : '~28%';
    if (uiState.canScriptTab) {
      callTabPurifier('updateSettings', readerSettings(), uiState.isPro).then(renderStatusMetrics);
    }
  }

  // Messages are kept as keys, so switching language redraws them (#69).
  function showQueueFeedback(key, isWarn, count) {
    uiState.feedback = { key: key, isWarn: isWarn, count: count };
    renderQueueFeedback();
  }

  function renderQueueFeedback() {
    var shown = uiState.feedback;
    if (!shown) return;
    var fb = document.getElementById('queueFeedback');
    fb.textContent = t(shown.key) + (shown.count || '');
    fb.className = 'feedback-line' + (shown.isWarn ? ' warn' : '');
  }

  function showLicenseMsg(key, isOk) {
    uiState.licenseMsg = { key: key, isOk: isOk };
    renderLicenseMsg();
  }

  function renderLicenseMsg() {
    var shown = uiState.licenseMsg;
    if (!shown) return;
    var msgEl = document.getElementById('licenseMsg');
    msgEl.textContent = t(shown.key);
    msgEl.className = 'license-msg ' + (shown.isOk ? 'ok' : 'err');
  }

  // At the top, beside the FREE badge: licenseMsg is below the visible part of the popup (#68).
  function toggleLicenseNotice(isUnchecked) {
    document.getElementById('licenseNotice').classList.toggle('hidden', !isUnchecked || uiState.isPro);
  }

  function savedKey(licence) {
    var key = licence && typeof licence.key === 'string' ? licence.key.trim() : '';
    return key.length >= 8 ? key : '';
  }

  function openQueueStudio() {
    if (api && api.tabs && api.tabs.create) {
      api.tabs.create({ url: api.runtime.getURL('queue-studio.html') });
      if (typeof window !== 'undefined' && window.close) window.close();
    }
  }

  function openOptionsPage() {
    if (!api) return;
    if (api.runtime && api.runtime.openOptionsPage) {
      api.runtime.openOptionsPage();
    } else if (api.tabs && api.tabs.create) {
      api.tabs.create({ url: api.runtime.getURL('options.html') });
    }
  }

  // The store of the running browser, or null where CleanPrint has no public listing (Chrome is unpublished, #21).
  function ratingStoreUrl() {
    if (api.runtime.getURL('').indexOf('moz-extension:') === 0) return AMO_REVIEWS_URL;
    if (/\bEdg\//.test(navigator.userAgent || '')) return EDGE_STORE_URL;
    return null;
  }

  // One rating ask after the third export (#35): shown in a single popup opening, never again after that.
  function maybeAskForRating(stored) {
    if (!api || stored[RATING_KEY] || (Number(stored[EXPORTS_KEY]) || 0) < RATE_AFTER_EXPORTS) return;
    var url = ratingStoreUrl();
    if (!url) return;
    var record = function (value) {
      var patch = {};
      patch[RATING_KEY] = value;
      storageSet(patch);
    };
    var box = document.getElementById('rateAsk');
    var link = document.getElementById('lnkRate');
    link.href = url;
    box.classList.remove('hidden');
    record('shown');
    link.addEventListener('click', function () {
      record('clicked');
      box.classList.add('hidden');
    });
    document.getElementById('btnRateDismiss').addEventListener('click', function () {
      record('dismissed');
      box.classList.add('hidden');
    });
  }

  function initPopup() {
    var sdkUnlocked = Boolean(root.CraftLeafSDK && root.CraftLeafSDK.isUnlocked('cleanPrintPro', 'CLEANPRO'));

    Promise.all([
      storageGet([SETTINGS_KEY, QUEUE_KEY, LICENSE_KEY, LANG_KEY, EXPORTS_KEY, RATING_KEY]),
      queryActiveTab()
    ]).then(function (arr) {
      /* node:coverage ignore next */ // defensive: storageGet always resolves an object
      var stored = arr[0] || {};
      var tab = arr[1];

      if (stored[LANG_KEY] === 'zh' || stored[LANG_KEY] === 'en') {
        uiState.lang = stored[LANG_KEY];
      } else if (typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '')) {
        uiState.lang = 'zh';
      }

      var licObj = stored[LICENSE_KEY];
      // Up to 1.1.11, Reset Key left the SDK's copy behind (#51).
      root.CleanPrintPages.forgetIfReset(licObj);
      uiState.isPro = Boolean(sdkUnlocked);
      if (!uiState.isPro && savedKey(licObj) && root.CraftLeafSDK) {
        root.CraftLeafSDK.verifyLicense('cleanPrintPro', savedKey(licObj)).then(function (vRes) {
          if (vRes && vRes.valid) {
            storageGet([LICENSE_KEY]).then(function (now) {
              if (root.CleanPrintPages.forgetIfReset(now[LICENSE_KEY])) return;
              uiState.isPro = true;
              syncProControls();
              syncProVisualState();
            });
          } else if (vRes && vRes.reason !== 'network_error') {
            var clearPatch = {};
            clearPatch[LICENSE_KEY] = null;
            storageSet(clearPatch);
          } else if (vRes) {
            showLicenseMsg('keyOfflineMsg');
            toggleLicenseNotice(true);
          }
        });
      }

      // Saved Pro choices stay in uiState.settings while the key is checked; the purifier ignores them for free users (#28).
      if (stored[SETTINGS_KEY]) {
        uiState.settings = Object.assign({}, uiState.settings, stored[SETTINGS_KEY]);
      }

      var queueItems = Array.isArray(stored[QUEUE_KEY]) ? stored[QUEUE_KEY] : [];
      uiState.queueCount = queueItems.length;
      document.getElementById('queueCountBadge').textContent = String(uiState.queueCount);

      document.getElementById('chkLowInk').checked = Boolean(uiState.settings.lowInk);
      document.getElementById('chkHideImages').checked = Boolean(uiState.settings.hideImages);
      document.getElementById('rngFontSize').value = String(uiState.settings.fontSize || 12);
      document.getElementById('fontSizeVal').textContent = (uiState.settings.fontSize || 12) + 'pt';
      syncProControls();
      syncProVisualState();
      maybeAskForRating(stored);

      if (tab && tab.id && root.CleanPrintPages.isScriptableUrl(tab.url || '')) {
        uiState.activeTabId = tab.id;
        uiState.canScriptTab = true;
        callTabPurifier('getStatus').then(function (status) {
          if (status) {
            renderStatusMetrics(status);
          } else {
            showRestricted(null);
          }
        });
      } else {
        showRestricted(tab);
      }
    });

    document.getElementById('btnPractice').addEventListener('click', function () {
      api.tabs.create({ url: root.CleanPrintPages.PRACTICE_URL });
      window.close();
    });

    document.getElementById('langBtn').addEventListener('click', function () {
      uiState.lang = uiState.lang === 'en' ? 'zh' : 'en';
      var patch = {};
      patch[LANG_KEY] = uiState.lang;
      storageSet(patch);
      syncProVisualState();
      if (uiState.readerActive) {
        callTabPurifier('updateSettings', readerSettings(), uiState.isPro).then(renderStatusMetrics);
      }
    });

    document.getElementById('btnPurify').addEventListener('click', function () {
      callTabPurifier('toggle', readerSettings(), uiState.isPro).then(renderStatusMetrics);
    });

    document.getElementById('btnPrint').addEventListener('click', function () {
      callTabPurifier('triggerPrint', readerSettings(), uiState.isPro).then(function (status) {
        renderStatusMetrics(status);
      });
    });

    document.getElementById('chkLowInk').addEventListener('change', function (ev) {
      uiState.settings.lowInk = Boolean(ev.target.checked);
      saveAndPushSettings();
    });

    document.getElementById('chkHideImages').addEventListener('change', function (ev) {
      uiState.settings.hideImages = Boolean(ev.target.checked);
      saveAndPushSettings();
    });

    document.getElementById('rngFontSize').addEventListener('input', function (ev) {
      /* node:coverage ignore next */ // defensive: a range input always holds a number between its min (10) and max
      var val = Number(ev.target.value) || 12;
      uiState.settings.fontSize = val;
      document.getElementById('fontSizeVal').textContent = val + 'pt';
      saveAndPushSettings();
    });

    document.getElementById('selTheme').addEventListener('change', function (ev) {
      var picked = ev.target.value;
      if (picked !== 'standard' && !uiState.isPro) {
        ev.target.value = 'standard';
        showQueueFeedback('proRequiredHint', true);
        document.getElementById('inpLicenseKey').focus();
        return;
      }
      uiState.settings.theme = picked;
      saveAndPushSettings();
    });

    document.getElementById('chkRemoveHeaderFooter').addEventListener('change', function (ev) {
      if (!uiState.isPro) {
        ev.target.checked = false;
        showQueueFeedback('proRequiredHint', true);
        document.getElementById('inpLicenseKey').focus();
        return;
      }
      uiState.settings.removeHeaderFooter = Boolean(ev.target.checked);
      saveAndPushSettings();
    });

    document.getElementById('btnClipTab').addEventListener('click', function () {
      if (!uiState.isPro) {
        showQueueFeedback('proRequiredHint', true);
        document.getElementById('inpLicenseKey').focus();
        return;
      }
      if (!uiState.canScriptTab) {
        showQueueFeedback(restrictedKey(), true);
        return;
      }
      callTabPurifier('extractClip', true).then(function (res) {
        if (!res || !res.ok || !res.clip) {
          showQueueFeedback('clipFailed', true);
          return;
        }
        storageGet([QUEUE_KEY]).then(function (data) {
          var list = Array.isArray(data[QUEUE_KEY]) ? data[QUEUE_KEY] : [];
          if (list.length >= MAX_QUEUE) {
            showQueueFeedback('queueFull', true);
            return;
          }
          list.push(res.clip);
          var patch = {};
          patch[QUEUE_KEY] = list;
          storageSet(patch).then(function (saved) {
            if (!saved) {
              showQueueFeedback('notSaved', true);
              return;
            }
            uiState.queueCount = list.length;
            document.getElementById('queueCountBadge').textContent = String(list.length);
            showQueueFeedback(res.fromSelection ? 'clippedSelOk' : 'clippedOk', false, list.length);
            if (api && api.runtime && api.runtime.sendMessage) {
              api.runtime.sendMessage({ type: 'SYNC_BADGE' });
            }
          });
        });
      });
    });

    document.getElementById('btnOpenQueue').addEventListener('click', openQueueStudio);
    document.getElementById('btnOpenOptions').addEventListener('click', openOptionsPage);
    document.getElementById('btnFooterOptions').addEventListener('click', openOptionsPage);

    document.getElementById('btnVerifyKey').addEventListener('click', function () {
      var typed = (document.getElementById('inpLicenseKey').value || '').trim();
      if (typed) {
        unlockWith(typed, false);
        return;
      }
      // An owner whose key was not checked on open, e.g. offline, can retry without pasting it again (#67).
      storageGet([LICENSE_KEY]).then(function (stored) {
        var key = savedKey(stored[LICENSE_KEY]);
        if (key) unlockWith(key, true);
        else showLicenseMsg('needKey');
      });
    });
  }

  function unlockWith(key, isSaved) {
    if (!root.CraftLeafSDK) {
      showLicenseMsg('keyInvalidMsg');
      return;
    }
    root.CraftLeafSDK.verifyLicense('cleanPrintPro', key, { keyPrefix: 'CLEANPRO' }).then(function (result) {
      if (result && result.reason !== 'network_error') toggleLicenseNotice(false);
      if (!result || !result.valid) {
        showLicenseMsg(result && result.reason === 'network_error' ? 'keyOfflineMsg' : 'keyInvalidMsg');
        return;
      }
      if (!isSaved) {
        unlocked(key, result.mode);
        return;
      }
      storageGet([LICENSE_KEY]).then(function (now) {
        if (root.CleanPrintPages.forgetIfReset(now[LICENSE_KEY])) showLicenseMsg('needKey');
        else unlocked(key, result.mode);
      });
    });
  }

  function unlocked(key, mode) {
    uiState.isPro = true;
    var patch = {};
    patch[LICENSE_KEY] = {
      key: key,
      mode: mode,
      cachedAt: new Date().toISOString()
    };
    storageSet(patch).then(function (saved) {
      showLicenseMsg(saved ? 'keyValidMsg' : 'keyNotSaved', saved);
      // Pro hides the box with licenseMsg, so the result is shown here too.
      showQueueFeedback(saved ? 'keyValidMsg' : 'keyNotSaved', !saved);
      syncProControls();
      syncProVisualState();
      saveAndPushSettings();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initPopup);
    } else {
      initPopup();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
