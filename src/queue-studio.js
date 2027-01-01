/**
 * CleanPrint Pro — Multi-Article Print Queue & Booklet Studio Controller
 * Zero innerHTML assignments, 100% local compilation with automatic Table of Contents.
 */
(function (root) {
  'use strict';

  var api = (typeof browser !== 'undefined' && browser && browser.runtime)
    ? browser
    : (typeof chrome !== 'undefined' && chrome && chrome.runtime ? chrome : null);

  var QUEUE_KEY = 'cleanprint_queue_v1';
  // Same cap as the popup and the background; the user's clips are never replaced to make room (#39, #41).
  var MAX_QUEUE = 40;
  var LICENSE_KEY = 'cleanprint_license_v1';
  var EXPORTS_KEY = 'cleanprint_exports_v1';

  var studioState = {
    isPro: false,
    clips: [],
    theme: 'academic-serif',
    includeToc: true,
    pageBreak: false,
    lowInk: true,
    hideImages: false,
    marginless: true,
    fontSize: 11.5
  };

  // The studio follows the popup's language (#29): the saved choice, else the browser language. The HTML is English.
  var LANG_KEY = 'cleanprint_lang_v1';
  var I18N = {
    en: {
      emptyQueue: 'Queue is empty. Clip any tab from the popup or click "+ Sample Pack" to test.',
      moveUp: 'Move Up', moveUpLabel: 'Move up: ',
      moveDown: 'Move Down', moveDownLabel: 'Move down: ',
      remove: 'Remove', removeLabel: 'Remove: ',
      prompt: 'PROMPT #', response: 'RESPONSE #',
      defaultTitleShort: 'CleanPrint Research Compendium',
      kicker: 'CLEANPRINT PRO STUDIO · MULTI-TAB VECTOR PDF BINDER',
      statSources: ' Clipped Sources', statWords: ' Total Words', statCompiled: 'Compiled: ',
      emptyTitle: 'Your Multi-Article Print Queue is Ready',
      emptyCopy: 'Open any web article, GitHub README, or ChatGPT / Claude / Copilot conversation and click "+ Clip Tab / Selection", or click "+ Sample Pack" on the left to preview a multi-source binder with automatic Table of Contents.',
      toc: 'Table of Contents', section: 'SECTION ', sectionEnd: '', webArticle: 'WEB ARTICLE',
      docxMeta: ' clipped sources · Compiled ', untitled: 'Untitled clip',
      needKey: 'Paste the Gumroad License Key from your CleanPrint Pro or All-Access receipt.',
      offline: 'Network unreachable — connect to verify your Gumroad License Key.',
      invalid: 'Invalid or refunded Gumroad License Key (XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX).',
      gatePrint: 'Please unlock CleanPrint Pro ($5.99 lifetime) above to export combined multi-tab PDFs.',
      gateDocx: 'Please unlock CleanPrint Pro ($5.99 lifetime) above to export the combined Word file.',
      addPrint: 'Add at least 1 clip (or click "+ Sample Pack") before printing.',
      addDocx: 'Add at least 1 clip (or click "+ Sample Pack") before exporting.',
      savedDocx1: 'Saved ', savedDocx2: ' clip(s) as one .docx file.',
      confirmClear: 'Remove all {count} clips from the queue? This cannot be undone.',
      notSaved: 'Not saved: the queue is out of space. Remove a clip first.',
      keyNotSaved: 'Pro is on for now, but the browser could not save your key. Remove a clip to free space, then enter the key again.',
      queueFull: 'Queue is full (40 clips). Remove one first; nothing was replaced.'
    },
    zh: {
      emptyQueue: '队列为空。在弹窗里剪藏任意标签页，或点“+ 示例合集”试一试。',
      moveUp: '上移', moveUpLabel: '上移：',
      moveDown: '下移', moveDownLabel: '下移：',
      remove: '移除', removeLabel: '移除：',
      prompt: '提问 #', response: '回答 #',
      defaultTitleShort: 'CleanPrint 研究合集',
      kicker: 'CLEANPRINT PRO 工作室 · 多标签矢量 PDF 合集',
      statSources: ' 个剪藏来源', statWords: ' 字', statCompiled: '编译日期：',
      emptyTitle: '你的多文章打印队列已就绪',
      emptyCopy: '打开任意网页文章、GitHub README 或 ChatGPT / Claude / Copilot 对话，点“+ 剪藏当前标签页”；或点左侧“+ 示例合集”，预览带自动目录的多来源合集。',
      toc: '目录', section: '第 ', sectionEnd: ' 节', webArticle: '网页文章',
      docxMeta: ' 个剪藏来源 · 编译于 ', untitled: '未命名剪藏',
      needKey: '请粘贴 CleanPrint Pro 或 All-Access 收据里的 Gumroad 激活密钥。',
      offline: '网络不可用，请联网后再验证 Gumroad 激活密钥。',
      invalid: 'Gumroad 激活密钥无效或已退款（XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX）。',
      gatePrint: '请先在上方解锁 CleanPrint Pro（$5.99 终身），再导出多标签合并 PDF。',
      gateDocx: '请先在上方解锁 CleanPrint Pro（$5.99 终身），再导出合并的 Word 文件。',
      addPrint: '打印前请至少添加 1 条剪藏（或点“+ 示例合集”）。',
      addDocx: '导出前请至少添加 1 条剪藏（或点“+ 示例合集”）。',
      savedDocx1: '已把 ', savedDocx2: ' 条剪藏保存为一个 .docx 文件。',
      confirmClear: '要从队列中移除全部 {count} 条剪藏吗？此操作无法撤销。',
      notSaved: '没有保存：队列空间已满。请先移除一条剪藏。',
      keyNotSaved: '本次已激活 Pro，但浏览器没能保存密钥。请先移除一条剪藏腾出空间，再重新输入密钥。',
      queueFull: '队列已满（40 条）。请先移除一条；现有内容没有被替换。',
      title: 'CleanPrint Pro — 多文章打印队列与小册子工作室',
      sbTitle: 'CleanPrint 队列工作室',
      sbSub: '多标签 PDF 合集与目录生成',
      gateTitle: '🔒 Pro 功能 — 终身解锁（$5.99）',
      gateCopy1: '粘贴你的 ',
      gateCopy2: ' 或 ',
      gateCopy3: ' Gumroad 激活密钥，即可导出带自动目录和小册子主题的多标签合并 PDF。',
      licenseKeyLabel: 'Gumroad 激活密钥',
      unlockBtn: '解锁',
      getKeyLink: '获取终身激活密钥（$5.99）→',
      headerLabel: '合集封面',
      binderTitleLabel: '合集标题', binderTitlePh: '合集标题',
      binderSubLabel: '合集副标题', binderSubPh: '副标题 / 项目名（可选）',
      defaultTitle: 'CleanPrint 研究与 AI 对话合集',
      defaultSub: '由 CleanPrint 工作室本地编译 · 矢量打印版',
      themeLabel: '版式与字体主题',
      themeAcademic: '学术论文衬线（期刊）',
      themeStandard: '现代简洁无衬线',
      themeSwiss: '极简瑞士网格',
      themeTwoCol: '紧凑双栏学习讲义',
      themeBooklet: '横向 2-Up 折叠小册子',
      tocChk: '自动生成目录',
      pageBreakChk: '每条剪藏另起一页',
      lowInkChk: '省墨打印样式',
      hideImgChk: '隐藏文章图片',
      marginlessChk: '去掉浏览器网址/日期页眉',
      fontLabel: '正文字号',
      clippedTabs: '已剪藏标签页',
      sampleBtn: '+ 示例合集',
      clearBtn: '清空',
      printBtn: '🖨️ 打印 / 保存合并矢量 PDF',
      docxBtn: '📝 导出合并 Word（.docx）',
      printHint: '100% 离线本地编译 · 在系统打印对话框中选择“另存为 PDF”。'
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
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-placeholder]'), function (node) {
      node.setAttribute('placeholder', t(node.getAttribute('data-i18n-placeholder')));
    });
    document.getElementById('inpDocTitle').value = t('defaultTitle');
    document.getElementById('inpDocSubtitle').value = t('defaultSub');
  }

  // The date on the reader's own clock; toISOString() would print the UTC one (#58).
  function localDate() {
    var now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(function (n) { return String(n).padStart(2, '0'); }).join('-');
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'className') node.className = attrs[k];
        else if (k === 'textContent') node.textContent = attrs[k];
        else if (k.indexOf('on') === 0 && typeof attrs[k] === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        } else {
          node.setAttribute(k, String(attrs[k]));
        }
      });
    }
    if (Array.isArray(children)) {
      children.forEach(function (ch) {
        if (ch === null || ch === undefined) return;
        /* node:coverage ignore next */ // unreachable: the studio never passes text children
        if (typeof ch === 'string') node.appendChild(document.createTextNode(ch));
        else node.appendChild(ch);
      });
    }
    return node;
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

  function buildSampleClips() {
    return [
      {
        id: 'sample_ai_1',
        title: 'Designing Zero-Latency SQLite Write-Ahead Logging (WAL) Systems',
        domain: 'chatgpt.com',
        platform: 'ChatGPT',
        pageType: 'ai-chat',
        wordCount: 310,
        estPages: 1,
        clippedAt: new Date().toISOString(),
        blocks: [
          {
            type: 'qa-turn',
            turnIndex: 1,
            role: 'user',
            speaker: 'You',
            blocks: [
              {
                type: 'paragraph',
                text: 'Explain why SQLite WAL mode dramatically improves concurrent read/write throughput, and provide the exact PRAGMA tuning snippet for production services.'
              }
            ]
          },
          {
            type: 'qa-turn',
            turnIndex: 2,
            role: 'assistant',
            speaker: 'ChatGPT',
            blocks: [
              {
                type: 'paragraph',
                text: 'In rollback-journal mode, writers lock out readers while mutating original database pages. Write-Ahead Logging (WAL) inverts this: readers keep reading consistent snapshots while writers append sequentially to the -wal file.'
              },
              {
                type: 'code',
                lang: 'sql',
                text: 'PRAGMA journal_mode = WAL;\nPRAGMA synchronous = NORMAL;\nPRAGMA busy_timeout = 5000;\nPRAGMA wal_autocheckpoint = 1000;'
              },
              {
                type: 'table',
                rows: [
                  { header: true, cells: ['Mode', 'Concurrent Readers + Writer', 'Fsync Per Commit'] },
                  { header: false, cells: ['DELETE (Legacy)', 'Blocked during write lock', '2x full barriers'] },
                  { header: false, cells: ['WAL + NORMAL', 'Non-blocking snapshot reads', '0 on commit (checkpointed)'] }
                ]
              }
            ]
          }
        ]
      },
      {
        id: 'sample_doc_2',
        title: 'Manifest V3 Least-Privilege Architecture Checklist',
        domain: 'developer.mozilla.org',
        platform: 'MDN Docs',
        pageType: 'article',
        wordCount: 240,
        estPages: 1,
        clippedAt: new Date().toISOString(),
        blocks: [
          {
            type: 'heading',
            level: 2,
            text: 'Prefer activeTab Over Broad Host Permissions'
          },
          {
            type: 'paragraph',
            text: 'Requesting activeTab instead of <all_urls> ensures extensions run strictly when invoked by an explicit user gesture, accelerating automated review on both Microsoft Edge Add-ons and Firefox AMO.'
          },
          {
            type: 'list',
            ordered: true,
            items: [
              { text: 'Zero background content-script overhead on untouched tabs.' },
              { text: 'Zero scary install-time "Read and change all your data" warning dialogs.' },
              { text: 'Full local DOM styling and vector PDF print control on click.' }
            ]
          }
        ]
      }
    ];
  }

  function updateDynamicPageRule() {
    var pageStyle = document.getElementById('cleanprint-binder-page-rule');
    if (!pageStyle) {
      pageStyle = document.createElement('style');
      pageStyle.id = 'cleanprint-binder-page-rule';
      document.head.appendChild(pageStyle);
    }
    var sizePart = studioState.theme === 'booklet-2up' ? 'size: landscape; ' : '';
    var marginPart = studioState.marginless ? 'margin: 0mm;' : 'margin: 13mm 15mm;';
    var sheetPrintPad = studioState.marginless ? '13mm 15mm' : '0';
    pageStyle.textContent = '@page { ' + sizePart + marginPart + ' }\n' +
      '@media print { .binder-sheet { padding: ' + sheetPrintPad + ' !important; } }';
  }

  // A clip's inline runs as in the reader; formulas stay LaTeX text, and clips saved without runs keep their plain text.
  function renderRuns(node, runs, text) {
    if (!runs || !runs.length) {
      node.textContent = text || '';
      return node;
    }
    runs.forEach(function (r) {
      if (r.kind === 'br') {
        node.appendChild(document.createElement('br'));
      } else if (r.kind === 'indent') {
        node.appendChild(el('span', { className: 'b-indent', textContent: r.text }));
      } else if (r.kind === 'strong' || r.kind === 'em' || r.kind === 'code') {
        node.appendChild(el(r.kind, { textContent: r.text }));
      } else if (r.kind === 'link' && /^(https?:|mailto:)/i.test(r.href)) {
        node.appendChild(el('a', { href: r.href, target: '_blank', rel: 'noopener noreferrer', textContent: r.text }));
      } else {
        node.appendChild(document.createTextNode(r.text));
      }
    });
    return node;
  }

  function renderBlocks(blocks) {
    var frag = document.createDocumentFragment();
    (blocks || []).forEach(function (b) {
      if (b.type === 'qa-turn') {
        var box = el('div', { className: 'b-qa ' + (b.role === 'user' ? 'b-qa-user' : 'b-qa-assistant') }, [
          el('div', {
            className: 'b-qa-role',
            textContent: (b.role === 'user' ? t('prompt') + b.turnIndex : t('response') + b.turnIndex) + ' · ' + (b.speaker || '')
          })
        ]);
        box.appendChild(renderBlocks(b.blocks));
        frag.appendChild(box);
      } else if (b.type === 'heading') {
        var lvl = Math.min(4, Math.max(2, b.level || 2));
        frag.appendChild(renderRuns(el('h' + lvl, { className: 'b-heading' }), b.runs, b.text));
      } else if (b.type === 'paragraph') {
        frag.appendChild(renderRuns(el('p', { className: 'b-para' }), b.runs, b.text));
      } else if (b.type === 'math') {
        frag.appendChild(el('div', { className: 'b-math', textContent: b.text }));
      } else if (b.type === 'code') {
        var shortCode = String(b.text).split('\n').length <= 20;
        frag.appendChild(el('div', { className: shortCode ? 'b-code b-keep' : 'b-code' }, [
          el('div', { className: 'b-code-head', textContent: b.lang || 'code' }),
          el('pre', {}, [el('code', { textContent: b.text })])
        ]));
      } else if (b.type === 'table') {
        var tbl = el('table', { className: 'b-table' });
        (b.rows || []).forEach(function (r, idx) {
          var tr = document.createElement('tr');
          (r.cells || []).forEach(function (c, i) {
            tr.appendChild(renderRuns(el((r.header || idx === 0) ? 'th' : 'td'), r.runs && r.runs[i], c));
          });
          tbl.appendChild(tr);
        });
        frag.appendChild(tbl);
      } else if (b.type === 'quote') {
        frag.appendChild(renderRuns(el('blockquote', { className: 'b-quote' }), b.runs, b.text));
      } else if (b.type === 'list') {
        var ul = el(b.ordered ? 'ol' : 'ul', { className: 'b-list' });
        if (b.ordered && b.start !== undefined) ul.setAttribute('start', String(b.start));
        (b.items || []).forEach(function (it) {
          var li = renderRuns(el('li'), it.runs, it.text);
          if (it.blocks) li.appendChild(renderBlocks(it.blocks));
          ul.appendChild(li);
        });
        frag.appendChild(ul);
      } else if (b.type === 'image' && b.src) {
        frag.appendChild(el('figure', { className: 'b-figure' }, [
          el('img', { src: b.src, alt: b.alt || '' })
        ]));
      }
    });
    return frag;
  }

  // A message below the visible part of the sidebar makes the button look dead, so it is scrolled into view (#73).
  function say(id, text) {
    var node = document.getElementById(id);
    node.textContent = text;
    node.scrollIntoView({ block: 'nearest' });
  }

  // The queue has room again: "not saved" and "queue is full" no longer hold.
  function clearQueueMsg() {
    var node = document.getElementById('queueMsg');
    if (node.textContent === t('notSaved') || node.textContent === t('queueFull')) node.textContent = '';
  }

  // The queue as stored. The list on screen can be ahead of it while a save is pending.
  var savedClips = [];

  // Shows the new queue at once and goes back to the stored one when it could not be saved (#54, #74).
  function applyClips(next) {
    var patch = {};
    patch[QUEUE_KEY] = next;
    studioState.clips = next;
    renderAll();
    return storageSet(patch).then(function (saved) {
      if (!saved) {
        // A newer list on screen has its own save pending and settles itself.
        if (studioState.clips === next) {
          studioState.clips = savedClips;
          renderAll();
        }
        say('queueMsg', t('notSaved'));
        return;
      }
      savedClips = next;
      clearQueueMsg();
      if (api && api.runtime && api.runtime.sendMessage) {
        api.runtime.sendMessage({ type: 'SYNC_BADGE' });
      }
    });
  }

  function moveClip(from, to) {
    var next = studioState.clips.slice();
    next.splice(to, 0, next.splice(from, 1)[0]);
    return next;
  }

  function renderSidebarQueue() {
    var listEl = document.getElementById('clipItemsList');
    listEl.replaceChildren();
    document.getElementById('lblClipCount').textContent = String(studioState.clips.length);

    if (!studioState.clips.length) {
      listEl.appendChild(el('div', {
        className: 'clip-sub',
        textContent: t('emptyQueue')
      }));
      return;
    }

    studioState.clips.forEach(function (clip, idx) {
      var upBtn = el('button', {
        type: 'button',
        className: 'icon-btn',
        title: t('moveUp'),
        'aria-label': t('moveUpLabel') + (idx + 1) + '. ' + clip.title,
        textContent: '↑',
        onClick: function () {
          if (idx === 0) return;
          applyClips(moveClip(idx, idx - 1));
        }
      });

      var downBtn = el('button', {
        type: 'button',
        className: 'icon-btn',
        title: t('moveDown'),
        'aria-label': t('moveDownLabel') + (idx + 1) + '. ' + clip.title,
        textContent: '↓',
        onClick: function () {
          if (idx >= studioState.clips.length - 1) return;
          applyClips(moveClip(idx, idx + 1));
        }
      });

      var delBtn = el('button', {
        type: 'button',
        className: 'icon-btn',
        title: t('remove'),
        'aria-label': t('removeLabel') + (idx + 1) + '. ' + clip.title,
        textContent: '✕',
        onClick: function () {
          applyClips(studioState.clips.filter(function (_c, i) { return i !== idx; }));
        }
      });

      var row = el('div', { className: 'clip-item' }, [
        el('div', { className: 'clip-meta' }, [
          el('div', { className: 'clip-name', textContent: (idx + 1) + '. ' + clip.title }),
          el('div', { className: 'clip-sub', textContent: (clip.platform || clip.domain) + ' · ' + (clip.wordCount || 0) + ' words' })
        ]),
        el('div', { className: 'clip-actions' }, [upBtn, downBtn, delBtn])
      ]);
      listEl.appendChild(row);
    });
  }

  function renderBinderSheet() {
    var sheet = document.getElementById('binderSheet');
    sheet.replaceChildren();

    var classes = ['binder-sheet', 'theme-' + studioState.theme];
    if (studioState.lowInk) classes.push('low-ink');
    if (studioState.hideImages) classes.push('hide-images');
    sheet.className = classes.join(' ');
    sheet.style.setProperty('--binder-font-size', studioState.fontSize + 'pt');
    updateDynamicPageRule();

    var docTitle = (document.getElementById('inpDocTitle').value || '').trim() || t('defaultTitleShort');
    var docSub = (document.getElementById('inpDocSubtitle').value || '').trim();

    var totalWords = studioState.clips.reduce(function (acc, c) { return acc + (c.wordCount || 0); }, 0);

    var cover = el('header', { className: 'binder-cover' }, [
      el('div', { className: 'binder-kicker', textContent: t('kicker') }),
      el('h1', { className: 'binder-title', textContent: docTitle }),
      docSub ? el('p', { className: 'binder-sub', textContent: docSub }) : null,
      el('div', { className: 'binder-stats' }, [
        el('span', { textContent: studioState.clips.length + t('statSources') }),
        el('span', { textContent: totalWords + t('statWords') }),
        el('span', { textContent: t('statCompiled') + localDate() })
      ])
    ]);
    sheet.appendChild(cover);

    if (!studioState.clips.length) {
      sheet.appendChild(el('div', { className: 'empty-state' }, [
        el('h2', { textContent: t('emptyTitle') }),
        el('p', { textContent: t('emptyCopy') })
      ]));
      return;
    }

    if (studioState.includeToc) {
      var tocList = el('ol', { className: 'toc-list' });
      studioState.clips.forEach(function (clip, idx) {
        var chapId = 'chapter-' + (idx + 1);
        var row = el('li', { className: 'toc-row' }, [
          el('a', {
            className: 'toc-link',
            href: '#' + chapId,
            textContent: (idx + 1) + '. ' + clip.title
          }),
          el('span', {
            className: 'toc-meta',
            textContent: (clip.platform || clip.domain) + ' · ' + (clip.wordCount || 0) + 'w'
          })
        ]);
        tocList.appendChild(row);
      });
      sheet.appendChild(el('nav', { className: 'binder-toc', 'aria-label': t('toc') }, [
        el('div', { className: 'toc-heading', textContent: t('toc') }),
        tocList
      ]));
    }

    studioState.clips.forEach(function (clip, idx) {
      var chapClasses = ['binder-chapter'];
      if (studioState.pageBreak && idx > 0) chapClasses.push('page-break-before');
      var chap = el('section', { className: chapClasses.join(' '), id: 'chapter-' + (idx + 1) }, [
        el('div', { className: 'chapter-head' }, [
          el('div', {
            className: 'chapter-badge',
            textContent: t('section') + (idx + 1) + t('sectionEnd') + ' · ' + (clip.platform || t('webArticle'))
          }),
          renderRuns(el('h2', { className: 'chapter-title' }), clip.titleRuns, clip.title),
          el('div', {
            className: 'chapter-source',
            textContent: (clip.domain || '') + (clip.url ? ' — ' + clip.url : '')
          })
        ])
      ]);
      var flow = el('div', { className: 'chapter-flow' });
      flow.appendChild(renderBlocks(clip.blocks));
      chap.appendChild(flow);
      sheet.appendChild(chap);
    });
  }

  // Counts finished exports for the popup's one-time rating ask (#35).
  function countExport() {
    return storageGet([EXPORTS_KEY]).then(function (res) {
      var patch = {};
      patch[EXPORTS_KEY] = (Number(res[EXPORTS_KEY]) || 0) + 1;
      return storageSet(patch);
    });
  }

  // Pro Word export (#24): one .docx with a Heading 1 per clip, built by docx.js.
  function exportBinderDocx() {
    var docx = root.__CleanPrintDocx;
    var title = document.getElementById('inpDocTitle').value.trim() || t('defaultTitleShort');
    var sub = document.getElementById('inpDocSubtitle').value.trim();
    var date = localDate();
    var bytes = docx.buildDocx({
      title: title,
      meta: [sub, studioState.clips.length + t('docxMeta') + date].filter(Boolean),
      sections: studioState.clips.map(function (clip) {
        return {
          title: clip.title || t('untitled'),
          titleRuns: clip.titleRuns,
          meta: [clip.platform, clip.domain, clip.url].filter(Boolean).join(' · '),
          blocks: clip.blocks
        };
      })
    });
    var url = URL.createObjectURL(new Blob([bytes], { type: docx.MIME }));
    var a = el('a', { href: url, download: 'cleanprint-binder-' + date + '.docx' });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function renderAll() {
    var gateBox = document.getElementById('proGateBox');
    if (studioState.isPro) {
      gateBox.classList.add('hidden');
    } else {
      gateBox.classList.remove('hidden');
    }
    renderSidebarQueue();
    renderBinderSheet();
  }

  function showGateMsg(key) {
    document.getElementById('studioGateMsg').textContent = key ? t(key) : '';
  }

  // Pro comes from a saved licence key that Gumroad verifies, never from other fields of the stored record.
  function unlockWithSavedKey(lic) {
    var key = root.CleanPrintPages.savedKey(lic);
    if (studioState.isPro || !key || !root.CraftLeafSDK) return;
    root.CraftLeafSDK.verifyLicense('cleanPrintPro', key).then(function (vRes) {
      if (!vRes || (!vRes.valid && vRes.reason !== 'network_error')) return;
      storageGet([LICENSE_KEY]).then(function (now) {
        if (root.CleanPrintPages.forgetIfReset(now[LICENSE_KEY])) return;
        if (vRes.valid) {
          studioState.isPro = true;
          renderAll();
        } else if (root.CleanPrintPages.savedKey(now[LICENSE_KEY]) && !document.getElementById('studioGateMsg').textContent) {
          // The owner is told why the gate is back (#71); a newer message stays.
          showGateMsg('offline');
        }
      });
    });
  }

  function unlockWith(key, isSaved) {
    root.CraftLeafSDK.verifyLicense('cleanPrintPro', key).then(function (res) {
      if (!res || !res.valid) {
        showGateMsg(res && res.reason === 'network_error' ? 'offline' : 'invalid');
        return;
      }
      if (!isSaved) {
        unlocked(key, res.mode);
        return;
      }
      storageGet([LICENSE_KEY]).then(function (now) {
        if (root.CleanPrintPages.forgetIfReset(now[LICENSE_KEY])) showGateMsg('needKey');
        else unlocked(key, res.mode);
      });
    });
  }

  function unlocked(key, mode) {
    studioState.isPro = true;
    var patch = {};
    patch[LICENSE_KEY] = { key: key, mode: mode, cachedAt: new Date().toISOString() };
    storageSet(patch).then(function (saved) {
      renderAll();
      if (!saved) say('queueMsg', t('keyNotSaved'));
    });
  }

  function initStudio() {
    var sdkUnlocked = Boolean(root.CraftLeafSDK && root.CraftLeafSDK.isUnlocked('cleanPrintPro', 'CLEANPRO'));

    storageGet([QUEUE_KEY, LICENSE_KEY, LANG_KEY]).then(function (data) {
      var savedLang = data[LANG_KEY];
      lang = savedLang === 'zh' || (savedLang !== 'en' && /^zh/i.test(navigator.language || '')) ? 'zh' : 'en';
      applyLanguage();
      root.CleanPrintPages.forgetIfReset(data[LICENSE_KEY]);
      studioState.isPro = Boolean(sdkUnlocked);
      savedClips = studioState.clips = Array.isArray(data[QUEUE_KEY]) ? data[QUEUE_KEY] : [];
      renderAll();
      unlockWithSavedKey(data[LICENSE_KEY]);
    });

    if (api && api.storage && api.storage.onChanged) {
      api.storage.onChanged.addListener(function (changes, area) {
        if (area === 'local') {
          if (changes[QUEUE_KEY]) {
            savedClips = studioState.clips = Array.isArray(changes[QUEUE_KEY].newValue) ? changes[QUEUE_KEY].newValue : [];
            renderAll();
            clearQueueMsg();
          }
          if (changes[LICENSE_KEY]) {
            if (root.CleanPrintPages.savedKey(changes[LICENSE_KEY].newValue)) {
              unlockWithSavedKey(changes[LICENSE_KEY].newValue);
            } else {
              // Reset Key, or the popup removed a key Gumroad rejected
              root.CleanPrintPages.forgetIfReset(changes[LICENSE_KEY].newValue);
              studioState.isPro = false;
              showGateMsg('');
              renderAll();
            }
          }
        }
      });
    }

    document.getElementById('inpDocTitle').addEventListener('input', renderBinderSheet);
    document.getElementById('inpDocSubtitle').addEventListener('input', renderBinderSheet);

    document.getElementById('selStudioTheme').addEventListener('change', function (ev) {
      studioState.theme = ev.target.value;
      renderBinderSheet();
    });

    document.getElementById('chkToc').addEventListener('change', function (ev) {
      studioState.includeToc = Boolean(ev.target.checked);
      renderBinderSheet();
    });

    document.getElementById('chkPageBreak').addEventListener('change', function (ev) {
      studioState.pageBreak = Boolean(ev.target.checked);
      renderBinderSheet();
    });

    document.getElementById('chkStudioLowInk').addEventListener('change', function (ev) {
      studioState.lowInk = Boolean(ev.target.checked);
      renderBinderSheet();
    });

    document.getElementById('chkStudioHideImg').addEventListener('change', function (ev) {
      studioState.hideImages = Boolean(ev.target.checked);
      renderBinderSheet();
    });

    document.getElementById('chkStudioMarginless').addEventListener('change', function (ev) {
      studioState.marginless = Boolean(ev.target.checked);
      renderBinderSheet();
    });

    document.getElementById('rngStudioFont').addEventListener('input', function (ev) {
      /* node:coverage ignore next */ // defensive: a range input always holds a number between its min (9.5) and max
      studioState.fontSize = Number(ev.target.value) || 11.5;
      document.getElementById('lblStudioFont').textContent = studioState.fontSize + 'pt';
      renderBinderSheet();
    });

    // "+ Sample Pack" adds the samples that are not queued yet, after the user's clips and within the cap (#41).
    document.getElementById('btnLoadSample').addEventListener('click', function () {
      var queued = {};
      studioState.clips.forEach(function (c) { queued[c && c.id] = true; });
      var samples = buildSampleClips().filter(function (c) { return !queued[c.id]; });
      if (samples.length && studioState.clips.length >= MAX_QUEUE) {
        say('queueMsg', t('queueFull'));
        return;
      }
      applyClips(studioState.clips.concat(samples.slice(0, Math.max(0, MAX_QUEUE - studioState.clips.length))));
    });

    document.getElementById('btnClearQueue').addEventListener('click', function () {
      var count = studioState.clips.length;
      if (count && !root.confirm(t('confirmClear').replace('{count}', count))) return;
      applyClips([]);
    });

    document.getElementById('btnStudioUnlock').addEventListener('click', function () {
      var typed = (document.getElementById('inpStudioKey').value || '').trim();
      if (!root.CraftLeafSDK) {
        showGateMsg('needKey');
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
        else showGateMsg('needKey');
      });
    });

    document.getElementById('btnPrintCombined').addEventListener('click', function () {
      if (!studioState.isPro) {
        document.getElementById('studioGateMsg').textContent = t('gatePrint');
        document.getElementById('inpStudioKey').focus();
        return;
      }
      if (!studioState.clips.length) {
        say('printStatusHint', t('addPrint'));
        return;
      }
      root.print();
      countExport();
    });

    document.getElementById('btnDocxCombined').addEventListener('click', function () {
      if (!studioState.isPro) {
        document.getElementById('studioGateMsg').textContent = t('gateDocx');
        document.getElementById('inpStudioKey').focus();
        return;
      }
      if (!studioState.clips.length) {
        say('printStatusHint', t('addDocx'));
        return;
      }
      exportBinderDocx();
      countExport();
      say('printStatusHint', t('savedDocx1') + studioState.clips.length + t('savedDocx2'));
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initStudio);
    } else {
      initStudio();
    }
  }

  root.__CleanPrintQueueStudio = {
    buildSampleClips: buildSampleClips
  };
})(typeof window !== 'undefined' ? window : globalThis);
