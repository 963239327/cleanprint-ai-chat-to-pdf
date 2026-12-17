/**
 * CleanPrint — welcome page, opened once on first install (#20). Loads only the extension's own files.
 * Language follows the popup's rule: the saved choice, else the browser language.
 */
(function (root) {
  'use strict';

  var api = (typeof browser !== 'undefined' && browser && browser.runtime) ? browser : chrome;
  var LANG_KEY = 'cleanprint_lang_v1';

  var I18N = {
    en: {
      title: 'Welcome to CleanPrint',
      heading: 'CleanPrint is ready',
      lead: 'Turn an AI chat or a web article into a clean PDF in two clicks.',
      pinTitle: 'Pin CleanPrint.',
      pinChromium: 'Click the puzzle-piece icon in the toolbar, then the pin next to CleanPrint, so its icon stays in reach.',
      pinFirefox: 'Click the Extensions button (the puzzle piece) in the toolbar, then the gear next to CleanPrint, and choose Pin to Toolbar.',
      openTitle: 'Open an AI chat or an article.',
      openText: 'Any AI conversation, blog post or documentation page works. No chat at hand? Practise on a made-up one with a code block, a table and a formula.',
      practiceBtn: 'Try it on a sample chat',
      printTitle: 'Purify, then save the PDF.',
      printText: 'Click the CleanPrint icon and press Purify Article / AI Chat to see the clean page. Then press Instant Print / Save Vector PDF and choose Save as PDF as the printer.',
      limitsNote: 'Browser pages (such as chrome:// or about:) and the extension stores block every extension: use any regular website.',
      privacyNote: 'Everything runs in your browser: no account, no upload, no tracking.',
      optionsLink: 'Settings & Privacy',
      proNote: 'Pro, a one-time key, adds a multi-tab PDF queue with a table of contents and four print themes.'
    },
    zh: {
      title: '欢迎使用 CleanPrint',
      heading: 'CleanPrint 已安装好',
      lead: '两次点击，把 AI 对话或网页文章存成干净的 PDF。',
      pinTitle: '固定 CleanPrint 图标。',
      pinChromium: '点工具栏里的拼图图标，再点 CleanPrint 旁边的图钉，图标就会一直显示在工具栏上。',
      pinFirefox: '点工具栏里的扩展按钮（拼图图标），再点 CleanPrint 旁边的齿轮，选择“固定到工具栏”。',
      openTitle: '打开一个 AI 对话或一篇文章。',
      openText: '任何 AI 对话、博客文章或文档页都可以。手边没有对话？先用一段虚构的示例对话练习，里面有代码块、表格和公式。',
      practiceBtn: '用示例对话试试',
      printTitle: '先净化，再存成 PDF。',
      printText: '点 CleanPrint 图标，按“一键净化网页 / AI 对话”看到干净的页面；再按“立即打印 / 导出高清矢量 PDF”，打印机选“另存为 PDF”。',
      limitsNote: '浏览器自带页面（如 chrome:// 或 about:）和扩展商店页面不允许任何扩展运行，请在普通网站上使用。',
      privacyNote: '全部在你的浏览器里完成：无需账号，不上传，不跟踪。',
      optionsLink: '偏好与隐私说明',
      proNote: 'Pro 版一次买断，增加多标签合并导出 PDF（自动生成目录）和 4 款打印主题。'
    }
  };

  var lang = 'en';
  var doc = root.document;

  function render() {
    var dict = I18N[lang];
    doc.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    doc.title = dict.title;
    Array.prototype.forEach.call(doc.querySelectorAll('[data-i18n]'), function (node) {
      node.textContent = dict[node.getAttribute('data-i18n')];
    });
    var langBtn = doc.getElementById('langBtn');
    langBtn.textContent = lang === 'zh' ? 'EN' : '中文';
    langBtn.lang = lang === 'zh' ? 'en' : 'zh';
  }

  function storageGet(keys) {
    return new Promise(function (resolve) {
      var p = api.storage.local.get(keys, resolve);
      if (p) p.then(resolve);
    });
  }

  var isFirefox = api.runtime.getURL('').indexOf('moz-extension:') === 0;
  doc.getElementById('pinText').setAttribute('data-i18n', isFirefox ? 'pinFirefox' : 'pinChromium');
  doc.getElementById('practiceLink').href = root.CleanPrintPages.PRACTICE_URL;

  doc.getElementById('optionsBtn').addEventListener('click', function () {
    api.runtime.openOptionsPage();
  });

  doc.getElementById('langBtn').addEventListener('click', function () {
    lang = lang === 'zh' ? 'en' : 'zh';
    var patch = {};
    patch[LANG_KEY] = lang;
    api.storage.local.set(patch, function () {});
    render();
  });

  storageGet([LANG_KEY]).then(function (stored) {
    if (stored[LANG_KEY] === 'zh' || stored[LANG_KEY] === 'en') {
      lang = stored[LANG_KEY];
    } else if (/^zh/i.test(root.navigator.language || '')) {
      lang = 'zh';
    }
    render();
  });
})(window);
