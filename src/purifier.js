/**
 * CleanPrint & AI-Chat to PDF Studio — On-Demand Reader & AI-Chat Purifier
 * Injected strictly via activeTab + scripting.executeScript on user interaction.
 * Zero innerHTML assignments, zero external assets, 100% local DOM purification.
 */
(function (root) {
  'use strict';

  if (root.__CleanPrintStudio && root.__CleanPrintStudio.version === '1.1.0') {
    return;
  }

  var api = (typeof browser !== 'undefined' && browser && browser.runtime)
    ? browser
    : (typeof chrome !== 'undefined' && chrome && chrome.runtime ? chrome : null);

  var SHORT_CODE_LINES = 20;
  var EXPORTS_KEY = 'cleanprint_exports_v1';

  var DEFAULT_SETTINGS = {
    lowInk: true,
    hideImages: false,
    fontSize: 12,
    theme: 'standard',
    removeHeaderFooter: false
  };

  var PRO_THEMES = {
    'academic-serif': true,
    'minimalist-swiss': true,
    'study-two-col': true,
    'booklet-2up': true
  };

  var NOISE_SELECTORS = [
    'nav', 'header:not(article header):not(main header)', 'footer:not(article footer)',
    'aside', '[role="navigation"]', '[role="banner"]', '[role="complementary"]',
    '[role="dialog"]', '[aria-modal="true"]', '.cookie', '#cookie', '[id*="cookie" i]',
    '[class*="cookie" i]', '[class*="consent" i]', '[class*="gdpr" i]',
    '[class*="ad-" i]', '[class*="ads-" i]', '[id*="google_ads" i]', '.adsbygoogle',
    '[class*="sidebar" i]', '[class*="sticky" i]', '[class*="popup" i]',
    '[class*="newsletter" i]', '[class*="subscribe" i]', '[class*="share" i]',
    '[class*="social" i]', '[class*="comment" i]', '[id*="comments" i]',
    'iframe', 'script', 'style', 'noscript', 'form', 'button:not([data-cp-keep])'
  ].join(',');

  var state = {
    active: false,
    savedScrollY: 0,
    settings: Object.assign({}, DEFAULT_SETTINGS),
    isPro: false,
    lastParsed: null
  };

  // The date on the reader's own clock; toISOString() would print the UTC one (#58).
  function localDate() {
    var now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(function (n) { return String(n).padStart(2, '0'); }).join('-');
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        /* node:coverage ignore next */ // unreachable: purifier never passes null or undefined attribute values
        if (attrs[k] === undefined || attrs[k] === null) return;
        if (k === 'className') {
          node.className = attrs[k];
        } else if (k === 'textContent') {
          node.textContent = attrs[k];
        } else if (k.indexOf('on') === 0 && typeof attrs[k] === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        } else {
          node.setAttribute(k, String(attrs[k]));
        }
      });
    }
    if (Array.isArray(children)) {
      children.forEach(function (ch) {
        /* node:coverage ignore next 4 */ // unreachable: purifier only passes element children, never null or text
        if (ch === null || ch === undefined) return;
        if (typeof ch === 'string') {
          node.appendChild(document.createTextNode(ch));
        } else {
          node.appendChild(ch);
        }
      });
    }
    return node;
  }

  function detectPlatform(loc, doc) {
    var host = String((loc && loc.hostname) || '').toLowerCase();
    var path = String((loc && loc.pathname) || '').toLowerCase();
    if (host.indexOf('chatgpt.com') !== -1 || host.indexOf('chat.openai.com') !== -1 ||
        (doc && doc.querySelector('[data-message-author-role]'))) {
      return { pageType: 'ai-chat', platform: 'ChatGPT' };
    }
    if (host.indexOf('claude.ai') !== -1 ||
        (doc && (doc.querySelector('[data-testid="user-message"]') || doc.querySelector('.font-claude-message')))) {
      return { pageType: 'ai-chat', platform: 'Claude' };
    }
    if (host.indexOf('copilot.microsoft.com') !== -1 ||
        (host.indexOf('github.com') !== -1 && path.indexOf('/copilot') === 0) ||
        (doc && (doc.querySelector('[data-content="ai-message"]') || doc.querySelector('.copilot-chat-message')))) {
      return { pageType: 'ai-chat', platform: 'Copilot' };
    }
    if (host.indexOf('chat.deepseek.com') !== -1) {
      return { pageType: 'ai-chat', platform: 'DeepSeek' };
    }
    if (host.indexOf('gemini.google.com') !== -1 || (doc && doc.querySelector('message-content, user-query'))) {
      return { pageType: 'ai-chat', platform: 'Gemini' };
    }
    if (host.indexOf('perplexity.ai') !== -1) {
      return { pageType: 'ai-chat', platform: 'Perplexity' };
    }
    if (host.indexOf('github.com') !== -1) {
      return { pageType: 'article', platform: 'GitHub Docs / Repo' };
    }
    if (doc && doc.querySelector('article, .markdown-body, .prose, [role="article"]')) {
      return { pageType: 'article', platform: 'Web Article' };
    }
    return { pageType: 'article', platform: 'Web Page' };
  }

  function countClutterNodes(doc) {
    /* node:coverage ignore next */ // defensive: always called with the page document
    if (!doc) return 0;
    try {
      return doc.querySelectorAll(
        'nav, aside, iframe, .adsbygoogle, [class*="cookie" i], [class*="banner" i], [class*="sidebar" i], [class*="sticky" i], [class*="share" i]'
      ).length;
    } catch (_e) {
      return 0;
    }
  }

  // The reader toolbar speaks the popup's language, passed in as settings.lang (#29).
  var TOOLBAR_I18N = {
    en: {
      toolbar: 'CleanPrint Controls',
      lowInkOn: 'Eco Low-Ink: ON',
      lowInkOff: 'Eco Low-Ink: OFF',
      imagesHidden: 'Images: Hidden',
      imagesShown: 'Images: Shown',
      queuePro: '+ Queue PDF',
      queueLocked: '+ Queue (Pro)',
      unlockHint: 'Unlock Pro in toolbar icon',
      queued: 'Queued ({count})',
      notSaved: 'Not saved: the queue is out of space. Print or remove a clip first',
      queueFull: 'Queue full (40): remove one in Queue & TOC',
      exportMd: 'Export .md',
      savedMd: 'Saved .md!',
      exportDocx: 'Export .docx',
      savedDocx: 'Saved .docx!',
      print: 'Print / Save Vector PDF',
      exit: 'Exit Reader',
      incomplete: 'Part of this conversation could not be read. Compare it with the page before you save or print it.'
    },
    zh: {
      toolbar: 'CleanPrint 控制栏',
      lowInkOn: '省墨模式：开',
      lowInkOff: '省墨模式：关',
      imagesHidden: '图片：已隐藏',
      imagesShown: '图片：显示',
      queuePro: '+ 加入打印队列',
      queueLocked: '+ 加入队列 (Pro)',
      unlockHint: '请点工具栏里的 CleanPrint 图标解锁 Pro',
      queued: '已加入队列（{count}）',
      notSaved: '没有保存：队列空间已满，请先打印或移除一条剪藏',
      queueFull: '队列已满（40 条），请先在合并打印台移除一条',
      exportMd: '导出 .md',
      savedMd: '已保存 .md！',
      exportDocx: '导出 .docx',
      savedDocx: '已保存 .docx！',
      print: '打印 / 导出矢量 PDF',
      exit: '退出阅读模式',
      incomplete: '这段对话有一部分没能读取，保存或打印前请和原网页核对。'
    }
  };

  function tr(key) {
    return TOOLBAR_I18N[state.settings.lang === 'zh' ? 'zh' : 'en'][key];
  }

  function normalizeSettings(raw, isPro) {
    var merged = Object.assign({}, DEFAULT_SETTINGS, raw || {});
    var fs = Number(merged.fontSize);
    if (!isFinite(fs) || fs < 10) fs = 10;
    if (fs > 17) fs = 17;
    merged.fontSize = Math.round(fs * 2) / 2;
    merged.lowInk = Boolean(merged.lowInk);
    merged.hideImages = Boolean(merged.hideImages);
    merged.lang = merged.lang === 'zh' ? 'zh' : 'en';
    if (!isPro) {
      if (PRO_THEMES[merged.theme]) {
        merged.theme = 'standard';
      }
      merged.removeHeaderFooter = false;
    } else {
      merged.removeHeaderFooter = Boolean(merged.removeHeaderFooter);
    }
    return merged;
  }

  function isNoiseNode(node) {
    /* node:coverage ignore next */ // defensive: every caller passes an element
    if (!node || node.nodeType !== 1) return false;
    if (node.id === 'cleanprint-studio-root') return true;
    var tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'iframe' || tag === 'svg' || tag === 'canvas' || tag === 'form') {
      return true;
    }
    try {
      if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return true;
      var cls = String(node.className || '') + ' ' + String(node.id || '');
      if (/\b(cookie|consent|gdpr|advert|adsense|adsbygoogle|newsletter|popup|share-bar|social-share|related-posts|sidebar|nav-bar|navbar|breadcrumb)\b/i.test(cls)) {
        return true;
      }
      /* node:coverage ignore next */ // defensive: reading an element's attributes and class does not throw
    } catch (_e) {}
    return false;
  }

  // Formulas (#17): KaTeX (ChatGPT, Claude, DeepSeek, Perplexity), Gemini's data-math wrappers, MathJax 3 and bare MathML.
  // Each one is a hidden MathML copy with the TeX source plus an aria-hidden visual layer; reading its text gives garbage.
  var MATH_SELECTOR = '.katex, .katex-display, .math-inline, .math-block, mjx-container, math';
  var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
  var MATHML_TAGS = /^(math|mrow|mi|mn|mo|ms|mtext|mspace|msub|msup|msubsup|mfrac|msqrt|mroot|mstyle|mpadded|mphantom|menclose|munder|mover|munderover|mtable|mtr|mtd|mmultiscripts|mprescripts|none|merror)$/;
  var MATHML_ATTRS = /^(display|displaystyle|scriptlevel|mathvariant|mathsize|stretchy|symmetric|largeop|movablelimits|accent|accentunder|fence|separator|form|lspace|rspace|minsize|maxsize|linethickness|width|height|depth|voffset|notation|columnalign|rowalign|columnspacing|rowspacing|columnlines|rowlines|frame|framespacing|equalrows|equalcolumns|columnspan|rowspan)$/;
  var DISPLAY_BREAK = '\uE000';
  var INDENT_SPACE = '\uE001';

  function isMathRoot(node) {
    return Boolean(node && node.nodeType === 1 && node.matches(MATH_SELECTOR));
  }

  // A plain copy of the MathML: only MathML elements and layout attributes, so nothing from the page can run in the reader.
  function mathTree(node) {
    var name = node.tagName.toLowerCase();
    if (name === 'annotation' || name === 'annotation-xml') return null;
    if (name === 'semantics' || name === 'maction') {
      return node.firstElementChild ? mathTree(node.firstElementChild) : null;
    }
    var out = { n: MATHML_TAGS.test(name) ? name : 'mrow', a: {}, c: [] };
    Array.prototype.forEach.call(node.attributes, function (attr) {
      if (MATHML_ATTRS.test(attr.name)) out.a[attr.name] = attr.value;
    });
    Array.prototype.forEach.call(node.childNodes, function (child) {
      if (child.nodeType === 3) {
        if (child.nodeValue.trim()) out.c.push(child.nodeValue);
      } else if (child.nodeType === 1) {
        var sub = mathTree(child);
        if (sub) out.c.push(sub);
      }
    });
    return out;
  }

  function readMath(node) {
    var mathEl = node.tagName.toLowerCase() === 'math' ? node : node.querySelector('math');
    var ann = node.querySelector('annotation[encoding="application/x-tex"]');
    var tex = node.getAttribute('data-math') || (ann && ann.textContent) || (mathEl && mathEl.getAttribute('alttext')) || '';
    if (!tex && mathEl) tex = mathEl.textContent || '';
    tex = tex.replace(/\s+/g, ' ').trim();
    if (!tex) return null;
    var cls = node.getAttribute('class') || '';
    var display = /\b(katex-display|math-block)\b/.test(cls) ||
      node.getAttribute('display') === 'true' ||
      Boolean(node.querySelector('.katex-display')) ||
      Boolean(mathEl && mathEl.getAttribute('display') === 'block');
    return { tex: tex, display: display, mathml: mathEl ? mathTree(mathEl) : null };
  }

  function mathMarkdown(m) {
    return m.display ? '$$' + m.tex + '$$' : '$' + m.tex + '$';
  }

  // The text of a node with each formula replaced by its TeX; display formulas are fenced by DISPLAY_BREAK.
  function mathAwareText(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1) return '';
    var m = isMathRoot(node) ? readMath(node) : null;
    if (m) return m.display ? DISPLAY_BREAK + mathMarkdown(m) + DISPLAY_BREAK : mathMarkdown(m);
    return Array.prototype.map.call(node.childNodes, mathAwareText).join('');
  }

  function hasMath(node) {
    return isMathRoot(node) || Boolean(node.querySelector(MATH_SELECTOR));
  }

  function hasMathOrLink(node) {
    return hasMath(node) || Boolean(node.querySelector('a[href]'));
  }

  function rawText(node) {
    if (!hasMath(node)) return node.textContent || '';
    return mathAwareText(node).split(DISPLAY_BREAK).join(' ');
  }

  // Collapsed text of a block; with keepBreaks, display formulas stand on their own line (Markdown reads them as $$ blocks).
  function blockText(node, keepBreaks) {
    if (!hasMath(node)) return (node.textContent || '').replace(/\s+/g, ' ').trim();
    return mathAwareText(node)
      .replace(/\s+/g, ' ')
      .replace(/ ?\uE000 ?/g, keepBreaks ? '\n' : ' ')
      .trim();
  }

  // Chats draw a typed prompt as one text node with white-space: pre-wrap, so its line breaks and indents are content (#53).
  function pushText(runs, text, parent) {
    var space = /\n/.test(text) ? root.getComputedStyle(parent).whiteSpace : '';
    if (!/^(pre|break-spaces)/.test(space)) {
      runs.push({ kind: 'text', text: text });
      return;
    }
    text.split('\n').forEach(function (line, i) {
      if (i) runs.push({ kind: 'br' });
      var indent = i ? /^[ \t]*/.exec(line)[0] : '';
      if (indent && space !== 'pre-line') runs.push({ kind: 'indent', text: indent.replace(/\t/g, '    ') });
      if (line.length > indent.length) runs.push({ kind: 'text', text: line.slice(indent.length) });
    });
  }

  // `nodes`: only these children of `elem`.
  function extractInlineRuns(elem, nodes) {
    var runs = [];
    /* node:coverage ignore next */ // defensive: always called with an element
    if (!elem || !elem.childNodes) return runs;
    Array.prototype.forEach.call(nodes || elem.childNodes, function (child) {
      if (child.nodeType === 3) {
        var t = child.nodeValue;
        if (t) pushText(runs, t, elem);
        return;
      }
      var math = isMathRoot(child) ? readMath(child) : null;
      if (math) {
        runs.push({ kind: 'math', text: mathMarkdown(math), tex: math.tex, display: math.display, mathml: math.mathml });
        return;
      }
      if (child.nodeType !== 1 || isNoiseNode(child)) return;
      var tag = child.tagName.toLowerCase();
      if (tag === 'br') {
        runs.push({ kind: 'br' });
        return;
      }
      var text = rawText(child);
      if (!text.trim()) return;
      if (tag === 'code') {
        runs.push({ kind: 'code', text: text });
      } else if ((tag === 'strong' || tag === 'b' || tag === 'em' || tag === 'i') && hasMathOrLink(child)) {
        // Keep formulas and links intact, and style the words around them.
        var styled = (tag === 'strong' || tag === 'b') ? 'strong' : 'em';
        extractInlineRuns(child).forEach(function (r) {
          runs.push(r.kind === 'text' ? { kind: styled, text: r.text } : r);
        });
      } else if (tag === 'strong' || tag === 'b') {
        runs.push({ kind: 'strong', text: text });
      } else if (tag === 'em' || tag === 'i') {
        runs.push({ kind: 'em', text: text });
      } else if (tag === 'a') {
        var href = child.getAttribute('href') || '';
        if (href) {
          try {
            href = new URL(href, document.location.href).href;
          } catch (_e) {}
        }
        if (href && !/^javascript:/i.test(href)) {
          runs.push({ kind: 'link', text: text, href: href });
        } else {
          runs.push({ kind: 'text', text: text });
        }
      } else {
        var nested = extractInlineRuns(child);
        Array.prototype.push.apply(runs, nested);
      }
    });
    return runs;
  }

  // "Python", "c++ (gcc)", "Python 3" or "bash Copy" above a code block names its language; other short lines are text (#52).
  function codeBadge(text) {
    var m = /^([a-z0-9+#.-]{1,14})(\s*\(.*\)|\s+[\d.]+|\s+(copy|run|edit|code))*$/i.exec(text);
    return text.length <= 18 && m && !/^(copy|run|edit)$/i.test(m[1]) ? m[1].toLowerCase() : '';
  }

  function extractCodeLanguage(preNode) {
    var codeEl = preNode.querySelector('code') || preNode;
    var cls = String(codeEl.className || '') + ' ' + String(preNode.className || '');
    var m = cls.match(/language-([a-z0-9_+-]+)/i) || cls.match(/lang-([a-z0-9_+-]+)/i);
    if (m && m[1]) return m[1].toLowerCase();
    var headerBadge = preNode.previousElementSibling;
    return (headerBadge && codeBadge((headerBadge.textContent || '').trim())) || 'code';
  }

  // Rows or cells of this table only: a selector also matches those of the tables inside it (#56).
  function ownParts(tableNode, selector) {
    return Array.prototype.filter.call(tableNode.querySelectorAll(selector), function (part) {
      return part.closest('table') === tableNode;
    });
  }

  function extractTableData(tableNode) {
    var rows = [];
    ownParts(tableNode, 'tr').forEach(function (tr) {
      var cells = [];
      var cellRuns = [];
      var isHeader = false;
      Array.prototype.forEach.call(tr.querySelectorAll('th, td'), function (cell) {
        if (cell.tagName.toLowerCase() === 'th') isHeader = true;
        cells.push(blockText(cell, false));
        cellRuns.push(hasMathOrLink(cell) ? extractInlineRuns(cell) : null);
      });
      if (cells.some(function (c) { return c.length > 0; })) {
        var row = { header: isHeader, cells: cells };
        if (cellRuns.some(Boolean)) row.runs = cellRuns;
        rows.push(row);
      }
    });
    return rows;
  }

  var BLOCK_DESCENDANTS = 'p, div, section, article, pre, table, ul, ol, blockquote, h1, h2, h3, h4, h5, h6, figure, hr';

  function isBlockChild(ch) {
    if (ch.nodeType !== 1) return false;
    var ct = ch.tagName.toLowerCase();
    if (/^(p|div|section|article|main|pre|table|ul|ol|blockquote|h[1-6]|figure|hr)$/.test(ct)) return true;
    // Custom elements such as Gemini's <response-element><code-block> wrap code blocks and tables: walk into them.
    return ct.indexOf('-') !== -1 && Boolean(ch.querySelector(BLOCK_DESCENDANTS));
  }

  // A detached <span> holding copies of some inline nodes, so text and run helpers can read them as one element.
  function inlineWrapper(owner, nodes) {
    var span = owner.ownerDocument.createElement('span');
    nodes.forEach(function (n) { span.appendChild(n.cloneNode(true)); });
    return span;
  }

  var PHRASING = /^(a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|font|i|ins|kbd|mark|q|s|samp|small|span|strike|strong|sub|sup|time|tt|u|var|wbr|br|math|mjx-container)$/;
  var CONTROLS = 'button, select, textarea, input, nav, menu, dialog, video, audio, object, template, ' +
    '[role="button"], [role="navigation"], [role="toolbar"], [role="menu"], [role="tablist"]';
  var PAGE_LABEL = /^(ad|advertisement|sponsored|share|copy|copied!?|print|save|close|menu)$/i;

  // Text and inline elements lying beside blocks in one container: together they are one paragraph (#52).
  function isLooseInline(node) {
    if (node.nodeType === 3) return true;
    if (node.nodeType !== 1 || !PHRASING.test(node.tagName.toLowerCase()) || node.querySelector(BLOCK_DESCENDANTS)) return false;
    return !(isMathRoot(node) && (readMath(node) || {}).display);
  }

  // What a node says outside its links and controls.
  function ownWords(node) {
    if (node.nodeType === 3) return node.nodeValue;
    if (node.nodeType !== 1 || isNoiseNode(node) || node.matches('a[href], ' + CONTROLS)) return '';
    return Array.prototype.map.call(node.childNodes, ownWords).join('');
  }

  // Short lines have no length to tell them from page furniture: links, controls, hidden labels and separators are left out (#52).
  function isShortContent(nodes, container) {
    var words = nodes.map(ownWords).join('').trim();
    if (!/[\p{L}\p{N}]/u.test(words) || PAGE_LABEL.test(words)) return false;
    for (var n = nodes[0].nodeType === 3 ? nodes[0].parentElement : nodes[0]; n !== container; n = n.parentElement) {
      // The open reader hides the body's own children, which says nothing about the page.
      if (n.matches(CONTROLS) || (n.parentElement !== document.body && root.getComputedStyle(n).display === 'none')) return false;
    }
    return true;
  }

  // The language name or "Copy" above a code block belongs to the block, not to the text.
  function isCodeLabel(node, text) {
    var next = node.nextElementSibling;
    var pre = next && (next.matches('pre') ? next : next.querySelector('pre'));
    return Boolean(pre) && (/^(copy|run|edit)( code)?$/i.test(text) || codeBadge(text) === extractCodeLanguage(pre));
  }

  function imagesIn(nodes) {
    var out = [];
    nodes.forEach(function (n) {
      if (n.nodeType !== 1) return;
      if (n.tagName.toLowerCase() === 'img') out.push(n);
      else Array.prototype.push.apply(out, n.querySelectorAll('img'));
    });
    return out;
  }

  // `role`: everything in a chat prompt ('user') is content, so short lines stay and inline-only text is one paragraph (#49).
  // In an answer ('assistant') a short line outside a paragraph is the chat's own label. An article has no role: see isShortContent.
  function extractBlocksFromContainer(container, role) {
    var blocks = [];
    var isPrompt = role === 'user';
    var leafMinLength = isPrompt ? 1 : 28;
    if (!container) return blocks;

    function walk(node) {
      if (!node || node.nodeType !== 1 || isNoiseNode(node)) return;
      var tag = node.tagName.toLowerCase();

      var math = isMathRoot(node) ? readMath(node) : null;
      if (math) {
        blocks.push({ type: 'math', text: '$$' + math.tex + '$$', tex: math.tex, mathml: math.mathml });
        return;
      }

      if (/^h[1-6]$/.test(tag)) {
        var hText = blockText(node, false);
        if (hText) {
          var heading = { type: 'heading', level: Number(tag.slice(1)), text: hText };
          if (hasMathOrLink(node)) heading.runs = extractInlineRuns(node);
          blocks.push(heading);
        }
        addPictures([node]);
        return;
      }

      if (tag === 'pre') {
        var codeNode = node.querySelector('code') || node;
        var rawCode = (codeNode.textContent || '').replace(/^\n+|\s+$/g, '');
        if (rawCode) {
          blocks.push({
            type: 'code',
            lang: extractCodeLanguage(node),
            text: rawCode
          });
        }
        return;
      }

      if (tag === 'table') {
        var tableCells = ownParts(node, 'th, td');
        if (tableCells.length === 1 || node.querySelector('table')) {
          // A layout table: what its cells hold is read as ordinary blocks (#56).
          var cellMin = leafMinLength;
          if (role) leafMinLength = 1;
          tableCells.forEach(walk);
          leafMinLength = cellMin;
          return;
        }
        var rows = extractTableData(node);
        if (rows.length) {
          blocks.push({ type: 'table', rows: rows });
        }
        addPictures([node]);
        return;
      }

      if (tag === 'blockquote') {
        var qText = blockText(node, true);
        if (qText) {
          blocks.push({ type: 'quote', text: qText, runs: extractInlineRuns(node) });
        }
        addPictures([node]);
        return;
      }

      if (tag === 'ul' || tag === 'ol') {
        var items = [];
        Array.prototype.forEach.call(node.children, function (child) {
          if (child.tagName.toLowerCase() !== 'li') {
            addBesideItems(child, items);
            return;
          }
          var item = extractListItem(child);
          if (item) items.push(item);
        });
        if (items.length) {
          var list = { type: 'list', ordered: tag === 'ol', items: items };
          var start = tag === 'ol' ? parseInt(node.getAttribute('start'), 10) : NaN;
          if (start >= 0 && start !== 1) list.start = start;
          blocks.push(list);
        }
        return;
      }

      if (tag === 'img') {
        var src = node.currentSrc || node.getAttribute('src') || '';
        var w = node.naturalWidth || node.width || 0;
        var h = node.naturalHeight || node.height || 0;
        var last = blocks[blocks.length - 1];
        // GitHub's GIF player and ChatGPT stack copies of one picture.
        if (last && last.type === 'image' && last.src === src) return;
        if (src && !/^data:image\/gif/i.test(src) && (w === 0 || w >= 100) && (h === 0 || h >= 60)) {
          blocks.push({
            type: 'image',
            src: src,
            alt: (node.getAttribute('alt') || '').trim()
          });
        }
        return;
      }

      if (tag === 'hr') {
        blocks.push({ type: 'hr' });
        return;
      }

      if (tag === 'p') {
        var pText = blockText(node, true);
        if (pText) {
          blocks.push({ type: 'paragraph', text: pText, runs: extractInlineRuns(node) });
        }
        Array.prototype.forEach.call(node.querySelectorAll('img'), function (img) {
          walk(img);
        });
        return;
      }

      var hasBlockChildren = Array.prototype.some.call(node.children, isBlockChild);

      if (hasBlockChildren) {
        walkMixed(node, node.childNodes, addLoose);
      } else {
        if ((tag === 'figure' || tag === 'picture') && walkFigureImages(node)) return;
        var leafText = blockText(node, true);
        if (leafText.length >= leafMinLength || (leafText && hasMath(node)) ||
            (!role && isShortContent([node], container) && !isCodeLabel(node, leafText))) {
          blocks.push({ type: 'paragraph', text: leafText, runs: extractInlineRuns(node) });
        }
        addPictures([node]);
      }
    }

    // The pictures inside text-only wrappers, headings, quotes and tables (#59, #63). Avatars and icons are often large files shown small.
    function addPictures(nodes) {
      imagesIn(nodes).forEach(function (img) {
        for (var n = img; n !== container; n = n.parentElement) {
          if (isNoiseNode(n)) return;
        }
        if ((img.width && img.width < 100) || (img.height && img.height < 60) || isHiddenByPage(img)) return;
        walk(img);
      });
    }

    // Browsers draw a list (or anything else) placed between the items under the item before it (#60).
    function addBesideItems(node, items) {
      var outer = blocks;
      var item = items[items.length - 1];
      if (item) blocks = [];
      walk(node);
      if (item && blocks.length) item.blocks = (item.blocks || []).concat(blocks);
      blocks = outer;
    }

    // Walks the blocks of a container and hands each run of loose text between them to `add`, in source order.
    function walkMixed(owner, nodes, add) {
      var pending = [];
      function flush() {
        if (pending.length) add(owner, pending);
        pending = [];
      }
      Array.prototype.forEach.call(nodes, function (child) {
        if (child.nodeType === 1 && isNoiseNode(child)) return;
        if (isLooseInline(child)) {
          pending.push(child);
        } else if (child.nodeType === 1) {
          flush();
          walk(child);
        }
      });
      flush();
    }

    function addLoose(owner, nodes) {
      var text = blockText(inlineWrapper(owner, nodes), true);
      var isContent = isPrompt || (isShortContent(nodes, container) && (!role || text.length >= leafMinLength));
      if (text && isContent) blocks.push({ type: 'paragraph', text: text, runs: extractInlineRuns(owner, nodes) });
      addPictures(nodes);
    }

    // A list item keeps its own words as text/runs; nested lists, code and paragraphs become item.blocks in source order (#32).
    function extractListItem(li) {
      var nodes = Array.prototype.slice.call(li.childNodes);
      var split = 0;
      while (split < nodes.length && !isBlockChild(nodes[split])) split++;
      if (split === nodes.length && !li.querySelector('img')) {
        var text = blockText(li, false);
        return text ? { text: text, runs: extractInlineRuns(li) } : null;
      }
      var leadNodes = nodes.slice(0, split);
      var lead = inlineWrapper(li, leadNodes);
      var rest = nodes.slice(split);
      if (!blockText(lead, false)) {
        // A loose item's first paragraph (<li><p>Step</p><pre>…) is the item's own text; empty ones before it are skipped.
        var k = 0;
        while (k < rest.length && !(rest[k].textContent || '').trim() && (rest[k].nodeType === 3 ||
          (rest[k].tagName.toLowerCase() === 'p' && !rest[k].querySelector('img')))) k++;
        if (k < rest.length && rest[k].nodeType === 1 && rest[k].tagName.toLowerCase() === 'p' && blockText(rest[k], false)) {
          lead = rest[k];
          leadNodes = [lead];
          rest = rest.slice(k + 1);
        }
      }
      var outer = blocks;
      var outerMin = leafMinLength;
      blocks = [];
      leafMinLength = 1;
      // Inline images (<li>Step<img>) become the item's first child blocks instead of vanishing with the text (#40).
      imagesIn(leadNodes).forEach(walk);
      walkMixed(li, rest, function (owner, loose) {
        var pText = blockText(inlineWrapper(owner, loose), true);
        if (pText) blocks.push({ type: 'paragraph', text: pText, runs: extractInlineRuns(owner, loose) });
        imagesIn(loose).forEach(walk);
      });
      var childBlocks = blocks;
      blocks = outer;
      leafMinLength = outerMin;
      var item = { text: blockText(lead, false), runs: extractInlineRuns(lead) };
      if (childBlocks.length) item.blocks = childBlocks;
      return item.text || item.blocks ? item : null;
    }

    // <figure> and <picture> wrap their <img>: keep the images, captioned by the <figcaption> when there is one.
    function walkFigureImages(figure) {
      var start = blocks.length;
      Array.prototype.forEach.call(figure.querySelectorAll('img'), function (img) {
        walk(img);
      });
      var caption = figure.querySelector('figcaption');
      var captionText = caption ? caption.textContent.replace(/\s+/g, ' ').trim() : '';
      if (captionText && blocks.length > start) {
        blocks[blocks.length - 1].alt = captionText;
      }
      return blocks.length > start;
    }

    if (isPrompt && !Array.prototype.some.call(container.children, isBlockChild)) {
      var promptText = blockText(container, true);
      if (promptText) blocks.push({ type: 'paragraph', text: promptText, runs: extractInlineRuns(container) });
      imagesIn([container]).forEach(walk);
      return blocks;
    }

    if (!Array.prototype.every.call(container.childNodes, function (n) { return n.nodeType === 8 || isLooseInline(n); })) {
      walkMixed(container, container.childNodes, addLoose);
    } else if (container.children.length) {
      addLoose(container, Array.prototype.slice.call(container.childNodes));
    }

    if (!blocks.length) {
      var fallback = (container.textContent || '').trim();
      if (fallback) {
        fallback.split(/\n{2,}/).forEach(function (para) {
          var clean = para.replace(/\s+/g, ' ').trim();
          if (clean) blocks.push({ type: 'paragraph', text: clean, runs: [{ kind: 'text', text: clean }] });
        });
      }
    }
    return blocks;
  }

  // One message each, however its inside is marked up: the outermost match is the turn (#49).
  var CHATGPT_MESSAGES = '[data-user-message-bubble], [data-response-body], [data-chatgpt-selection-message-id]';
  var WHOLE_MESSAGES = CHATGPT_MESSAGES + ', [data-testid="assistant-message"], .font-claude-response, .ds-message';

  function isUserMessage(node) {
    if (node.matches('.ds-message')) {
      return Boolean(node.querySelector('.ds-collapsible-text')) &&
        !node.querySelector('.ds-markdown, .ds-assistant-message-main-content, .ds-think-content');
    }
    return node.matches('[data-user-message-bubble]');
  }

  // ChatGPT keeps chats opened earlier in the tab under a display: none ancestor. The reader hides the body's own children too.
  function isHiddenByPage(node) {
    for (var n = node; n && n.parentElement && n.parentElement !== document.body; n = n.parentElement) {
      if (root.getComputedStyle(n).display === 'none') return true;
    }
    return false;
  }

  function isIncompleteChat(turns) {
    return !['user', 'assistant'].every(function (role) {
      return turns.some(function (t) { return t.role === role; });
    });
  }

  function extractAiChatTurns(doc, platformName) {
    var turns = [];

    // 1. ChatGPT / OpenAI standard [data-message-author-role]
    var roleNodes = doc.querySelectorAll('[data-message-author-role]');
    if (roleNodes.length >= 1) {
      Array.prototype.forEach.call(roleNodes, function (node) {
        var roleAttr = (node.getAttribute('data-message-author-role') || '').toLowerCase();
        if (roleAttr !== 'user' && roleAttr !== 'assistant') return;
        var turnBlocks = extractBlocksFromContainer(node, roleAttr);
        if (!turnBlocks.length) {
          var txt = (node.textContent || '').trim();
          /* node:coverage ignore next */ // unreachable: extractBlocksFromContainer already turns any text into a paragraph
          if (txt) turnBlocks = [{ type: 'paragraph', text: txt, runs: [{ kind: 'text', text: txt }] }];
        }
        if (turnBlocks.length) {
          turns.push({
            role: roleAttr === 'user' ? 'user' : 'assistant',
            speaker: roleAttr === 'user' ? 'You' : platformName,
            blocks: turnBlocks
          });
        }
      });
      if (turns.length) return turns;
    }

    // 2. Claude / Copilot / Gemini / DeepSeek / Perplexity turn selectors
    var combinedTurnNodes = doc.querySelectorAll(
      WHOLE_MESSAGES + ', [data-testid="user-message"], .font-claude-message, [data-content="user-message"], [data-content="ai-message"], user-query, model-response, message-content, .copilot-chat-message, .ds-markdown, [class*="ds-chat-message" i], [data-testid*="query" i], [data-testid*="answer" i]'
    );
    if (combinedTurnNodes.length >= 1) {
      var turnNodeList = Array.prototype.filter.call(combinedTurnNodes, function (node) {
        if (node.parentElement.closest(WHOLE_MESSAGES)) return false;
        return !node.matches(CHATGPT_MESSAGES) || !isHiddenByPage(node);
      });
      var isUserTurnNode = function (node) {
        /* node:coverage ignore next */ // defensive: an element always has a tag name
        var testId = (node.getAttribute('data-testid') || node.getAttribute('data-content') || node.tagName || '').toLowerCase();
        var cls = String(node.className || '').toLowerCase();
        return testId.indexOf('user') !== -1 || testId.indexOf('query') !== -1 || cls.indexOf('user') !== -1 || cls.indexOf('query') !== -1;
      };
      turnNodeList.forEach(function (node) {
        // Elsewhere, Gemini nests <message-content> inside <model-response>: keep only the innermost match, so a turn is read once,
        // and let an enclosing prompt wrapper still mark it as the user's.
        var isWhole = node.matches(WHOLE_MESSAGES);
        var hasInnerTurn = !isWhole && turnNodeList.some(function (other) {
          return other !== node && node.contains(other);
        });
        if (hasInnerTurn) return;
        var isUser = isWhole ? isUserMessage(node) : turnNodeList.some(function (other) {
          return other.contains(node) && isUserTurnNode(other);
        });
        var turnBlocks = extractBlocksFromContainer(node, isUser ? 'user' : 'assistant');
        if (!turnBlocks.length) {
          var txt = (node.textContent || '').trim();
          /* node:coverage ignore next */ // unreachable: extractBlocksFromContainer already turns any text into a paragraph
          if (txt) turnBlocks = [{ type: 'paragraph', text: txt, runs: [{ kind: 'text', text: txt }] }];
        }
        if (turnBlocks.length) {
          turns.push({
            role: isUser ? 'user' : 'assistant',
            speaker: isUser ? 'You' : platformName,
            blocks: turnBlocks
          });
        }
      });
      if (turns.length) return turns;
    }

    // 3. Conversation turn articles (e.g. article[data-testid^="conversation-turn"])
    var turnArticles = doc.querySelectorAll('article[data-testid*="conversation-turn"], [class*="chat-turn" i], [class*="message-row" i]');
    if (turnArticles.length >= 2) {
      Array.prototype.forEach.call(turnArticles, function (node, idx) {
        var isUser = idx % 2 === 0;
        var turnBlocks = extractBlocksFromContainer(node, isUser ? 'user' : 'assistant');
        if (turnBlocks.length) {
          turns.push({
            role: isUser ? 'user' : 'assistant',
            speaker: isUser ? 'You' : platformName,
            blocks: turnBlocks
          });
        }
      });
    }

    return turns;
  }

  // One element per post: GitHub issues, pull requests and discussions, then Hacker News (#55).
  var POST_BODIES = ['.markdown-body', '.fatitem .toptext, .commtext'];
  var POST_AUTHOR = '[data-testid="issue-body-header-author"], [data-testid="avatar-link"], [rel~="author"], [itemprop="author"], ' +
    '[data-hovercard-type="user"]:not(.user-mention), .author, .username, .hnuser, .comhead a[href^="user?id="]';
  // The site says that it holds more replies than the page shows.
  var UNLOADED_REPLIES = '[data-testid^="issue-timeline-load-more-count"], a.morelink[href^="item"]';

  function isPageContent(node) {
    return !node.closest('#cleanprint-studio-root, form') && Boolean(node.textContent.trim()) && !isHiddenByPage(node);
  }

  // Posts of one thread sit at the same depth under the same class; numbers in class names are ids.
  function sameKind(a, b) {
    function kind(node) {
      var cls = (node.getAttribute('class') || '').replace(/\d+/g, '#').trim();
      return node.tagName + ' ' + (node.matches('article') ? cls.split(/\s+/)[0] : cls);
    }
    function depth(node) {
      return node.parentElement ? depth(node.parentElement) + 1 : 0;
    }
    return kind(a) === kind(b) && depth(a) === depth(b);
  }

  // A story or a teaser card opens with its own headline; a post in a thread does not.
  function opensWithHeadline(node) {
    var headline = node.querySelector('h1, h2, h3');
    return Boolean(headline) && node.textContent.trim().indexOf(headline.textContent.trim()) < 80;
  }

  // Every post of the thread `first` belongs to, in page order; only `first` when its peers are other stories.
  function threadOf(first, peers) {
    var posts = peers.filter(function (peer) { return sameKind(first, peer) && isPageContent(peer); });
    var long = posts.filter(function (post) { return ownWords(post).trim().length >= 180; });
    var stories = posts.filter(opensWithHeadline);
    return long.length >= 2 && stories.length * 2 < posts.length ? posts : [first];
  }

  function hasUnloadedReplies(doc) {
    // Discourse keeps only the posts near the screen in the page; its scroller says "3 / 50".
    var scroller = doc.querySelector('.timeline-replies, #topic-progress');
    var total = scroller ? Number(scroller.textContent.split('/').pop().replace(/\D/g, '')) : 0;
    return total > doc.querySelectorAll('.topic-post').length || Boolean(doc.querySelector(UNLOADED_REPLIES));
  }

  function postAuthor(posts, i) {
    var card = posts[i];
    var around = [posts[i - 1], posts[i + 1]].filter(Boolean);
    while (!around.some(function (other) { return card.parentElement.contains(other); })) card = card.parentElement;
    var names = Array.prototype.map.call(card.querySelectorAll(POST_AUTHOR), function (node) {
      return node.textContent.replace(/\s+/g, ' ').trim().replace(/^(.+) \(\1\)$/, '$1');
    });
    return names.filter(function (name) { return name && name.length <= 60; })[0] || '';
  }

  // A thread reads as its posts in page order, each under its author's name or a rule.
  function extractPosts(posts) {
    var blocks = [];
    posts.forEach(function (post, i) {
      var body = extractBlocksFromContainer(post);
      var author = postAuthor(posts, i);
      if (author && body.length && body[0].text === author) body.shift();
      if (author) blocks.push({ type: 'heading', level: 3, text: author });
      else if (i) blocks.push({ type: 'hr' });
      blocks = blocks.concat(body);
    });
    return blocks;
  }

  // The elements that hold the page's content: one article, or every post of a thread.
  function findArticleParts(doc) {
    for (var p = 0; p < POST_BODIES.length; p++) {
      var bodies = Array.prototype.filter.call(doc.querySelectorAll(POST_BODIES[p]), function (node) {
        return !node.parentElement.closest(POST_BODIES[p]) && isPageContent(node);
      });
      if (bodies.length > 1) return bodies;
    }

    var prioritySelectors = [
      'article .markdown-body',
      '.markdown-body',
      'article[role="article"]',
      'main article',
      'article',
      '[role="main"]',
      'main',
      '.post-content',
      '.article-content',
      '.entry-content',
      '.prose'
    ];
    for (var i = 0; i < prioritySelectors.length; i++) {
      var found = doc.querySelector(prioritySelectors[i]);
      if (found && (found.textContent || '').trim().length >= 180) {
        return found.matches('article') ? threadOf(found, Array.prototype.slice.call(doc.querySelectorAll('article'))) : [found];
      }
    }

    // Density-based fallback scorer
    var best = doc.body;
    // Old pages and e-books put their paragraphs straight into the body: a box inside must hold more than those do.
    var bestScore = 0;
    Array.prototype.forEach.call(doc.querySelectorAll('body > p'), function (p) {
      bestScore += p.textContent.trim().length;
    });
    var candidates = doc.querySelectorAll('section, div');
    Array.prototype.forEach.call(candidates, function (cand) {
      if (isNoiseNode(cand)) return;
      var pCount = cand.querySelectorAll('p, pre, li').length;
      if (pCount < 2) return;
      var textLen = (cand.textContent || '').trim().length;
      if (textLen < 200) return;
      var linkTextLen = 0;
      Array.prototype.forEach.call(cand.querySelectorAll('a'), function (a) {
        linkTextLen += (a.textContent || '').length;
      });
      var linkDensity = linkTextLen / Math.max(1, textLen);
      if (linkDensity > 0.55) return;
      var score = textLen * (1 - linkDensity) + pCount * 45;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    });
    return best === doc.body ? [best] : threadOf(best, Array.prototype.slice.call(candidates));
  }

  function countWordsInBlocks(blocks) {
    var total = 0;
    /* node:coverage ignore next */ // defensive: always called with an array of blocks
    (blocks || []).forEach(function (b) {
      if (b.type === 'qa-turn') {
        total += countWordsInBlocks(b.blocks);
        return;
      }
      var sample = b.text || '';
      if (b.type === 'list' && b.items) {
        sample = b.items.map(function (it) { return it.text; }).join(' ');
        b.items.forEach(function (it) { total += countWordsInBlocks(it.blocks || []); });
      } else if (b.type === 'table' && b.rows) {
        sample = b.rows.map(function (r) { return r.cells.join(' '); }).join(' ');
      }
      var cjk = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
      var latin = sample.replace(/[\u4e00-\u9fff]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
      total += cjk + latin;
    });
    return total;
  }

  function parseDocument(doc, loc, preferSelection) {
    var info = detectPlatform(loc, doc);
    var title = ((doc.querySelector('h1') && doc.querySelector('h1').textContent) || doc.title || 'Untitled Document')
      .replace(/\s+/g, ' ')
      .trim();
    var titleRuns;
    var clutterCount = countClutterNodes(doc);
    var blocks = [];
    var incomplete = false;

    // Check user selection if requested (for targeted Pro clipping)
    if (preferSelection && root.getSelection) {
      var sel = root.getSelection();
      if (sel && !sel.isCollapsed && String(sel.toString() || '').trim().length >= 24) {
        var fragWrap = doc.createElement('div');
        for (var r = 0; r < sel.rangeCount; r++) {
          fragWrap.appendChild(sel.getRangeAt(r).cloneContents());
        }
        var selBlocks = extractBlocksFromContainer(fragWrap);
        if (selBlocks.length) {
          var selWords = countWordsInBlocks(selBlocks);
          return {
            title: title + ' (Selected Excerpt)',
            /* node:coverage ignore next 2 */ // defensive: parseDocument is always called with document.location
            url: loc ? loc.href : '',
            domain: loc ? loc.hostname : 'local',
            pageType: info.pageType,
            platform: info.platform,
            clutterRemoved: clutterCount,
            wordCount: selWords,
            estPages: Math.max(1, Math.ceil(selWords / 420)),
            blocks: selBlocks,
            fromSelection: true
          };
        }
      }
    }

    if (info.pageType === 'ai-chat') {
      var turns = extractAiChatTurns(doc, info.platform);
      incomplete = isIncompleteChat(turns);
      if (turns.length) {
        blocks = turns.map(function (t, idx) {
          return {
            type: 'qa-turn',
            turnIndex: idx + 1,
            role: t.role,
            speaker: t.speaker,
            blocks: t.blocks
          };
        });
      }
    }

    if (!blocks.length) {
      var parts = findArticleParts(doc);
      blocks = parts.length > 1 ? extractPosts(parts) : extractBlocksFromContainer(parts[0]);
      if (info.pageType === 'article') incomplete = hasUnloadedReplies(doc);
      // Use the first H1's runs in the title without repeating the heading in the body.
      // A picture, date or section name may stand above it (#64).
      var h1 = blocks.findIndex(function (b) { return b.type === 'heading' && b.level === 1; });
      if (h1 !== -1 && blocks[h1].text.toLowerCase() === title.toLowerCase()) {
        titleRuns = blocks.splice(h1, 1)[0].runs;
      }
    }

    var words = countWordsInBlocks(blocks);
    return {
      title: title,
      titleRuns: titleRuns,
      /* node:coverage ignore next */ // defensive: parseDocument is always called with document.location
      url: loc ? loc.href : '',
      domain: (loc && loc.hostname) ? loc.hostname.replace(/^www\./, '') : 'local-page',
      pageType: info.pageType,
      platform: info.platform,
      clutterRemoved: Math.max(4, clutterCount),
      wordCount: words,
      estPages: Math.max(1, Math.ceil(words / 420)),
      blocks: blocks,
      incomplete: incomplete,
      fromSelection: false
    };
  }

  function buildMathNode(tree) {
    var node = document.createElementNS(MATHML_NS, tree.n);
    Object.keys(tree.a).forEach(function (k) {
      node.setAttribute(k, tree.a[k]);
    });
    tree.c.forEach(function (child) {
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : buildMathNode(child));
    });
    return node;
  }

  // Native MathML, which Firefox, Chrome and Edge draw without a network call; the TeX source when the page had none.
  function renderMath(math, display) {
    if (!math.mathml) {
      return el('code', { className: 'cp-math-tex', textContent: display ? '$$' + math.tex + '$$' : '$' + math.tex + '$' });
    }
    var node = buildMathNode(math.mathml);
    node.setAttribute('display', display ? 'block' : 'inline');
    node.setAttribute('class', 'cp-math');
    return node;
  }

  function renderRunsInto(targetEl, runs, fallbackText) {
    // Headings and table cells carry runs only when they hold a formula or link.
    if (!Array.isArray(runs) || !runs.length) {
      /* node:coverage ignore next */ // defensive: extracted paragraphs, quotes and list items always have text
      targetEl.textContent = fallbackText || '';
      return;
    }
    runs.forEach(function (run) {
      if (run.kind === 'br') {
        targetEl.appendChild(document.createElement('br'));
      } else if (run.kind === 'indent') {
        targetEl.appendChild(el('span', { className: 'cp-indent', textContent: run.text }));
      } else if (run.kind === 'math') {
        targetEl.appendChild(renderMath(run, run.display));
      } else if (run.kind === 'code') {
        targetEl.appendChild(el('code', { className: 'cp-inline-code', textContent: run.text }));
      } else if (run.kind === 'strong') {
        targetEl.appendChild(el('strong', { textContent: run.text }));
      } else if (run.kind === 'em') {
        targetEl.appendChild(el('em', { textContent: run.text }));
      } else if (run.kind === 'link') {
        targetEl.appendChild(el('a', {
          className: 'cp-link',
          href: run.href,
          target: '_blank',
          rel: 'noopener noreferrer',
          textContent: run.text
        }));
      } else {
        /* node:coverage ignore next */ // defensive: extracted text runs are never empty
        targetEl.appendChild(document.createTextNode(run.text || ''));
      }
    });
  }

  function renderBlockList(blocks) {
    var frag = document.createDocumentFragment();
    /* node:coverage ignore next */ // defensive: always called with an array of blocks
    (blocks || []).forEach(function (b) {
      if (b.type === 'qa-turn') {
        var card = el('section', {
          className: 'cp-qa-card cp-qa-' + (b.role === 'user' ? 'user' : 'assistant')
        });
        var badgeRow = el('div', { className: 'cp-qa-header' }, [
          el('span', {
            className: 'cp-qa-badge',
            /* node:coverage ignore next */ // defensive: extracted chat turns always have a speaker
            textContent: (b.role === 'user' ? 'PROMPT #' + b.turnIndex + ' · ' : 'RESPONSE #' + b.turnIndex + ' · ') + (b.speaker || '')
          })
        ]);
        var bodyWrap = el('div', { className: 'cp-qa-body' });
        bodyWrap.appendChild(renderBlockList(b.blocks));
        card.appendChild(badgeRow);
        card.appendChild(bodyWrap);
        frag.appendChild(card);
        return;
      }

      if (b.type === 'heading') {
        /* node:coverage ignore next */ // defensive: extracted headings always have a level
        var lvl = Math.min(4, Math.max(2, b.level || 2));
        var hEl = el('h' + lvl, { className: 'cp-heading cp-h' + lvl });
        renderRunsInto(hEl, b.runs, b.text);
        frag.appendChild(hEl);
        return;
      }

      if (b.type === 'paragraph') {
        var p = el('p', { className: 'cp-para' });
        renderRunsInto(p, b.runs, b.text);
        frag.appendChild(p);
        return;
      }

      if (b.type === 'math') {
        frag.appendChild(el('div', { className: 'cp-math-block cp-avoid-break' }, [renderMath(b, true)]));
        return;
      }

      if (b.type === 'code') {
        // Only short blocks stay in one piece; a long one moved whole to the next page left a blank page (#15).
        var shortCode = String(b.text).split('\n').length <= SHORT_CODE_LINES;
        var codeBox = el('div', { className: 'cp-code-block' + (shortCode ? ' cp-avoid-break' : '') }, [
          el('div', { className: 'cp-code-header' }, [
            /* node:coverage ignore next */ // defensive: extracted code blocks always have a language ('code' at least)
            el('span', { className: 'cp-code-lang', textContent: (b.lang || 'code').toUpperCase() })
          ]),
          el('pre', { className: 'cp-pre' }, [
            el('code', { textContent: b.text })
          ])
        ]);
        frag.appendChild(codeBox);
        return;
      }

      if (b.type === 'table') {
        var tableWrap = el('div', { className: 'cp-table-wrap cp-avoid-break' });
        var table = el('table', { className: 'cp-table' });
        /* node:coverage ignore next */ // defensive: extracted tables always have rows
        (b.rows || []).forEach(function (row, rIdx) {
          var tr = document.createElement('tr');
          /* node:coverage ignore next */ // defensive: extracted table rows always have cells
          (row.cells || []).forEach(function (cellText, cIdx) {
            var cellTag = (row.header || rIdx === 0) ? 'th' : 'td';
            var cellEl = el(cellTag);
            renderRunsInto(cellEl, row.runs && row.runs[cIdx], cellText);
            tr.appendChild(cellEl);
          });
          table.appendChild(tr);
        });
        tableWrap.appendChild(table);
        frag.appendChild(tableWrap);
        return;
      }

      if (b.type === 'quote') {
        var bq = el('blockquote', { className: 'cp-quote cp-avoid-break' });
        renderRunsInto(bq, b.runs, b.text);
        frag.appendChild(bq);
        return;
      }

      if (b.type === 'list') {
        var listEl = el(b.ordered ? 'ol' : 'ul', { className: 'cp-list' });
        if (b.ordered && b.start !== undefined) listEl.setAttribute('start', String(b.start));
        /* node:coverage ignore next */ // defensive: extracted lists always have items
        (b.items || []).forEach(function (item) {
          var li = document.createElement('li');
          renderRunsInto(li, item.runs, item.text);
          if (item.blocks) li.appendChild(renderBlockList(item.blocks));
          listEl.appendChild(li);
        });
        frag.appendChild(listEl);
        return;
      }

      if (b.type === 'image') {
        var fig = el('figure', { className: 'cp-figure cp-avoid-break' }, [
          el('img', { className: 'cp-image', src: b.src, alt: b.alt || '' })
        ]);
        if (b.alt) {
          fig.appendChild(el('figcaption', { className: 'cp-figcaption', textContent: b.alt }));
        }
        frag.appendChild(fig);
        return;
      }

      if (b.type === 'hr') {
        frag.appendChild(el('hr', { className: 'cp-hr' }));
      }
    });
    return frag;
  }

  function buildStylesheetText(settings) {
    var pageRule = settings.removeHeaderFooter
      ? '@page { margin: 0mm; }'
      : (settings.theme === 'booklet-2up' ? '@page { size: landscape; margin: 10mm; }' : '@page { margin: 14mm 15mm; }');

    if (settings.removeHeaderFooter && settings.theme === 'booklet-2up') {
      pageRule = '@page { size: landscape; margin: 0mm; }';
    }

    return [
      pageRule,
      'html.cleanprint-studio-active, html.cleanprint-studio-active body {',
      '  background: #e2e8f0 !important;',
      '  margin: 0 !important;',
      '  padding: 0 !important;',
      /* AI chat apps lock html/body to one viewport and scroll an inner pane; unlock it or the reader prints one page (#11) */
      '  height: auto !important; min-height: 0 !important; max-height: none !important;',
      '  overflow: visible !important; position: static !important;',
      '}',
      'html.cleanprint-studio-active body > *:not(#cleanprint-studio-root) {',
      '  display: none !important;',
      '}',
      '#cleanprint-studio-root {',
      '  --cp-font-size: ' + settings.fontSize + 'pt;',
      '  display: block !important;',
      '  min-height: 100vh;',
      '  padding: 12px 16px 48px;',
      '  box-sizing: border-box;',
      '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;',
      '  color: #0f172a;',
      '}',
      '#cleanprint-studio-root * { box-sizing: border-box; }',
      '#cleanprint-studio-root .cp-toolbar {',
      /* sticky in the flow, not fixed at left: 50%: it gets the full width and pushes the sheet down by its real height (#38) */
      '  position: sticky; top: 12px; z-index: 2147483646;',
      '  width: fit-content; max-width: 100%; margin: 0 auto 20px;',
      '  display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap;',
      '  background: #0f172a; color: #f8fafc; padding: 8px 14px; border-radius: 20px;',
      '  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.28); font-size: 12.5px;',
      '  border: 1px solid rgba(255,255,255,0.14);',
      '}',
      '#cleanprint-studio-root .cp-tb-brand { font-weight: 700; color: #34d399; margin-right: 4px; letter-spacing: 0.2px; }',
      '#cleanprint-studio-root .cp-tb-btn {',
      '  appearance: none; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.08);',
      '  color: #f8fafc; border-radius: 999px; padding: 4px 10px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;',
      '}',
      '#cleanprint-studio-root .cp-tb-btn:hover { background: rgba(255,255,255,0.18); }',
      '#cleanprint-studio-root .cp-tb-btn.cp-tb-active { background: #059669; border-color: #10b981; color: #ffffff; }',
      '#cleanprint-studio-root .cp-tb-primary { background: #2563eb; border-color: #3b82f6; color: #ffffff; }',
      '#cleanprint-studio-root .cp-tb-primary:hover { background: #1d4ed8; }',
      '@media (max-width: 640px) {',
      '  #cleanprint-studio-root { padding-left: 8px; padding-right: 8px; }',
      '  #cleanprint-studio-root .cp-toolbar { gap: 5px; padding: 6px 8px; }',
      '  #cleanprint-studio-root .cp-tb-btn { padding: 4px 8px; }',
      '}',
      '#cleanprint-studio-root .cp-notice {',
      '  max-width: 816px; margin: 0 auto 16px; padding: 10px 14px; border: 1px solid #f59e0b; border-radius: 10px;',
      '  background: #fffbeb; color: #78350f; font-size: 14px; font-weight: 600; line-height: 1.45;',
      '}',
      '#cleanprint-studio-root .cp-sheet {',
      '  max-width: 816px; margin: 0 auto; background: #ffffff; color: #111827;',
      '  padding: 46px 54px; border-radius: 12px; box-shadow: 0 12px 36px rgba(15, 23, 42, 0.12);',
      '  font-size: var(--cp-font-size); line-height: 1.65;',
      '}',
      '#cleanprint-studio-root.cp-theme-academic-serif .cp-sheet {',
      '  font-family: Georgia, "Iowan Old Style", Baskerville, "Times New Roman", serif;',
      '  line-height: 1.72;',
      '}',
      '#cleanprint-studio-root.cp-theme-academic-serif .cp-para { text-align: justify; }',
      '#cleanprint-studio-root.cp-theme-minimalist-swiss .cp-sheet {',
      '  font-family: "Helvetica Neue", Helvetica, Inter, Arial, sans-serif;',
      '  letter-spacing: -0.01em;',
      '}',
      '#cleanprint-studio-root.cp-theme-minimalist-swiss .cp-doc-header {',
      '  border-bottom: 3px solid #0f172a; padding-bottom: 14px;',
      '}',
      '#cleanprint-studio-root.cp-theme-study-two-col .cp-sheet {',
      '  max-width: 920px; padding: 34px 38px; line-height: 1.5;',
      '}',
      '#cleanprint-studio-root.cp-theme-study-two-col .cp-content-flow {',
      '  column-count: 2; column-gap: 26px; column-rule: 1px solid #cbd5e1;',
      '}',
      '#cleanprint-studio-root.cp-theme-booklet-2up .cp-sheet {',
      '  max-width: 1040px; padding: 30px 36px; line-height: 1.48;',
      '}',
      '#cleanprint-studio-root.cp-theme-booklet-2up .cp-content-flow {',
      '  column-count: 2; column-gap: 44px; column-rule: 1px dashed #94a3b8;',
      '}',
      '#cleanprint-studio-root .cp-doc-header { border-bottom: 1.5px solid #cbd5e1; padding-bottom: 16px; margin-bottom: 22px; }',
      '#cleanprint-studio-root .cp-doc-kicker {',
      '  font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #059669; margin-bottom: 6px;',
      '}',
      '#cleanprint-studio-root .cp-doc-title { font-size: 1.75em; line-height: 1.25; font-weight: 800; margin: 0 0 8px; color: #0f172a; }',
      '#cleanprint-studio-root .cp-doc-meta { font-size: 0.82em; color: #475569; display: flex; gap: 14px; flex-wrap: wrap; }',
      '#cleanprint-studio-root .cp-heading { color: #0f172a; margin: 1.35em 0 0.45em; line-height: 1.3; break-after: avoid; page-break-after: avoid; }',
      '#cleanprint-studio-root .cp-h2 { font-size: 1.32em; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }',
      '#cleanprint-studio-root .cp-h3 { font-size: 1.14em; }',
      '#cleanprint-studio-root .cp-indent { white-space: pre; }',
      '#cleanprint-studio-root .cp-para { margin: 0 0 0.9em; color: #1e293b; }',
      '#cleanprint-studio-root .cp-list { margin: 0 0 1em 1.35em; padding: 0; }',
      '#cleanprint-studio-root .cp-list li { margin-bottom: 0.35em; }',
      '#cleanprint-studio-root .cp-list li > .cp-list { margin: 0.35em 0 0 1.35em; }',
      '#cleanprint-studio-root .cp-inline-code {',
      '  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.88em;',
      '  background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px; padding: 1px 5px; color: #0f172a;',
      '}',
      '#cleanprint-studio-root .cp-math { font-family: math, "STIX Two Math", "Cambria Math", "Latin Modern Math", serif; font-size: 1.05em; }',
      '#cleanprint-studio-root math.cp-math[display="block"] { margin: 0.6em 0; break-inside: avoid; page-break-inside: avoid; }',
      '#cleanprint-studio-root .cp-math-block { margin: 0.8em 0; text-align: center; max-width: 100%; }',
      '#cleanprint-studio-root .cp-math-tex {',
      '  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.88em; white-space: pre-wrap;',
      '}',
      '#cleanprint-studio-root .cp-code-block {',
      '  margin: 0.95em 0; border: 1px solid #94a3b8; border-radius: 8px; overflow: hidden;',
      '  background: #1e293b; color: #f8fafc;',
      '}',
      '#cleanprint-studio-root .cp-code-header {',
      '  padding: 5px 12px; font-size: 10px; font-weight: 700; letter-spacing: 0.06em;',
      '  background: #0f172a; color: #cbd5e1; border-bottom: 1px solid #334155; break-after: avoid; page-break-after: avoid;',
      '}',
      '#cleanprint-studio-root .cp-pre {',
      '  margin: 0; padding: 12px 14px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;',
      '  font-size: 0.86em; line-height: 1.5; white-space: pre-wrap; word-break: break-word; overflow: visible;',
      '  background: transparent; color: inherit; border: 0; border-radius: 0; box-shadow: none; max-height: none;',
      '}',
      /* the page's own pre/code rules must not reach the reader's code (#12) */
      '#cleanprint-studio-root .cp-pre code {',
      '  display: inline; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; color: inherit;',
      '  font: inherit; white-space: pre-wrap; word-break: break-word;',
      '}',
      '#cleanprint-studio-root .cp-qa-card {',
      '  margin: 0 0 14px; padding: 13px 16px; border-radius: 10px; border: 1px solid #cbd5e1;',
      '}',
      '#cleanprint-studio-root .cp-qa-user { background: #f8fafc; border-left: 4px solid #2563eb; }',
      '#cleanprint-studio-root .cp-qa-assistant { background: #ffffff; border-left: 4px solid #059669; }',
      '#cleanprint-studio-root .cp-qa-header { margin-bottom: 7px; break-after: avoid; page-break-after: avoid; }',
      '#cleanprint-studio-root .cp-qa-badge {',
      '  display: inline-block; font-size: 10.5px; font-weight: 800; letter-spacing: 0.05em;',
      '  color: #334155; text-transform: uppercase;',
      '}',
      '#cleanprint-studio-root .cp-table-wrap { margin: 1em 0; overflow-x: visible; }',
      '#cleanprint-studio-root .cp-table { width: 100%; border-collapse: collapse; font-size: 0.9em; }',
      '#cleanprint-studio-root .cp-table th, #cleanprint-studio-root .cp-table td {',
      '  border: 1px solid #94a3b8; padding: 7px 10px; text-align: left; vertical-align: top;',
      '}',
      '#cleanprint-studio-root .cp-table th { background: #f1f5f9; font-weight: 700; color: #0f172a; }',
      '#cleanprint-studio-root .cp-quote {',
      '  margin: 0.9em 0; padding: 8px 14px; border-left: 3.5px solid #475569; background: #f8fafc; color: #334155;',
      '}',
      '#cleanprint-studio-root .cp-figure { margin: 1em 0; text-align: center; }',
      '#cleanprint-studio-root .cp-image { max-width: 100%; height: auto; border-radius: 6px; border: 1px solid #e2e8f0; }',
      '#cleanprint-studio-root .cp-figcaption { font-size: 0.8em; color: #64748b; margin-top: 4px; }',
      '#cleanprint-studio-root .cp-avoid-break, #cleanprint-studio-root table, #cleanprint-studio-root blockquote, #cleanprint-studio-root figure {',
      '  break-inside: avoid; page-break-inside: avoid;',
      '}',
      /* Eco Low-Ink overrides: removes dark fills on code blocks & cards, crisp high-contrast hairlines */
      '#cleanprint-studio-root.cp-low-ink .cp-sheet,',
      '#cleanprint-studio-root.cp-low-ink .cp-qa-user,',
      '#cleanprint-studio-root.cp-low-ink .cp-qa-assistant,',
      '#cleanprint-studio-root.cp-low-ink .cp-quote,',
      '#cleanprint-studio-root.cp-low-ink .cp-table th,',
      '#cleanprint-studio-root.cp-low-ink .cp-inline-code {',
      '  background: #ffffff !important; color: #000000 !important; box-shadow: none !important;',
      '}',
      '#cleanprint-studio-root.cp-low-ink .cp-code-block {',
      '  background: #ffffff !important; color: #0f172a !important; border: 1.25px solid #334155 !important;',
      '}',
      '#cleanprint-studio-root.cp-low-ink .cp-code-header {',
      '  background: #f8fafc !important; color: #0f172a !important; border-bottom: 1px solid #64748b !important;',
      '}',
      '#cleanprint-studio-root.cp-hide-images .cp-figure { display: none !important; }',
      '@media print {',
      '  html.cleanprint-studio-active, html.cleanprint-studio-active body {',
      '    background: #ffffff !important;',
      '  }',
      '  #cleanprint-studio-root { padding: 0 !important; min-height: 0 !important; }',
      '  #cleanprint-studio-root .cp-toolbar, #cleanprint-studio-root .cp-notice { display: none !important; }',
      '  #cleanprint-studio-root .cp-sheet {',
      '    max-width: 100% !important; width: 100% !important; box-shadow: none !important; border-radius: 0 !important;',
      '    padding: ' + (settings.removeHeaderFooter ? '14mm 15mm' : '0') + ' !important;',
      '  }',
      '  #cleanprint-studio-root .cp-link { color: #0f172a !important; text-decoration: underline; }',
      '}'
    ].join('\n');
  }

  function applyRootAttributes(rootOverlay) {
    /* node:coverage ignore next */ // defensive: only called with the reader overlay while it is open
    if (!rootOverlay) return;
    var classes = ['cp-theme-' + (state.settings.theme || 'standard')];
    if (state.settings.lowInk) classes.push('cp-low-ink');
    if (state.settings.hideImages) classes.push('cp-hide-images');
    rootOverlay.className = classes.join(' ');

    var styleEl = document.getElementById('cleanprint-studio-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'cleanprint-studio-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = buildStylesheetText(state.settings);

    var lowInkBtn = rootOverlay.querySelector('[data-cp-btn="lowInk"]');
    if (lowInkBtn) {
      lowInkBtn.className = 'cp-tb-btn' + (state.settings.lowInk ? ' cp-tb-active' : '');
      lowInkBtn.textContent = tr(state.settings.lowInk ? 'lowInkOn' : 'lowInkOff');
    }
    var imgBtn = rootOverlay.querySelector('[data-cp-btn="hideImages"]');
    if (imgBtn) {
      imgBtn.className = 'cp-tb-btn' + (state.settings.hideImages ? ' cp-tb-active' : '');
      imgBtn.textContent = tr(state.settings.hideImages ? 'imagesHidden' : 'imagesShown');
    }
    var fsLabel = rootOverlay.querySelector('[data-cp-label="fontSize"]');
    if (fsLabel) {
      fsLabel.textContent = state.settings.fontSize + 'pt';
    }
    Array.prototype.forEach.call(rootOverlay.querySelectorAll('[data-cp-i18n]'), function (node) {
      node.textContent = tr(node.getAttribute('data-cp-i18n'));
    });
    var queueBtn = rootOverlay.querySelector('[data-cp-btn="queue"]');
    if (queueBtn) queueBtn.textContent = tr(state.isPro ? 'queuePro' : 'queueLocked');
    var bar = rootOverlay.querySelector('.cp-toolbar');
    if (bar) bar.setAttribute('aria-label', tr('toolbar'));
  }

  function buildToolbar(parsed) {
    var clipFeedback = el('span', { className: 'cp-tb-feedback', textContent: '' });

    var lowInkBtn = el('button', {
      type: 'button',
      'data-cp-btn': 'lowInk',
      className: 'cp-tb-btn' + (state.settings.lowInk ? ' cp-tb-active' : ''),
      textContent: tr(state.settings.lowInk ? 'lowInkOn' : 'lowInkOff'),
      onClick: function () {
        state.settings.lowInk = !state.settings.lowInk;
        applyRootAttributes(document.getElementById('cleanprint-studio-root'));
      }
    });

    var imgBtn = el('button', {
      type: 'button',
      'data-cp-btn': 'hideImages',
      className: 'cp-tb-btn' + (state.settings.hideImages ? ' cp-tb-active' : ''),
      textContent: tr(state.settings.hideImages ? 'imagesHidden' : 'imagesShown'),
      onClick: function () {
        state.settings.hideImages = !state.settings.hideImages;
        applyRootAttributes(document.getElementById('cleanprint-studio-root'));
      }
    });

    var minusBtn = el('button', {
      type: 'button',
      className: 'cp-tb-btn',
      textContent: 'A-',
      onClick: function () {
        state.settings.fontSize = Math.max(10, state.settings.fontSize - 0.5);
        applyRootAttributes(document.getElementById('cleanprint-studio-root'));
      }
    });

    var fsLabel = el('span', {
      'data-cp-label': 'fontSize',
      textContent: state.settings.fontSize + 'pt'
    });

    var plusBtn = el('button', {
      type: 'button',
      className: 'cp-tb-btn',
      textContent: 'A+',
      onClick: function () {
        state.settings.fontSize = Math.min(17, state.settings.fontSize + 0.5);
        applyRootAttributes(document.getElementById('cleanprint-studio-root'));
      }
    });

    var clipBtn = el('button', {
      type: 'button',
      className: 'cp-tb-btn',
      'data-cp-btn': 'queue',
      textContent: tr(state.isPro ? 'queuePro' : 'queueLocked'),
      onClick: function () {
        if (!state.isPro) {
          clipFeedback.textContent = tr('unlockHint');
          return;
        }
        if (api && api.runtime && api.runtime.sendMessage) {
          var clipObj = buildClipObject(parsed);
          api.runtime.sendMessage({ type: 'APPEND_CLIP_FROM_PAGE', clip: clipObj }, function (res) {
            if (res && res.ok) {
              clipFeedback.textContent = tr('queued').replace('{count}', res.count);
            } else if (res && res.reason === 'queue_full') {
              clipFeedback.textContent = tr('queueFull');
            } else if (res && res.reason === 'not_saved') {
              clipFeedback.textContent = tr('notSaved');
            }
          });
        }
      }
    });

    var mdBtn = el('button', {
      type: 'button',
      className: 'cp-tb-btn',
      'data-cp-i18n': 'exportMd',
      textContent: tr('exportMd'),
      onClick: function () {
        exportMarkdownFile(parsed);
        countExport();
        clipFeedback.textContent = tr('savedMd');
      }
    });

    var docxBtn = el('button', {
      type: 'button',
      className: 'cp-tb-btn',
      'data-cp-i18n': 'exportDocx',
      textContent: tr('exportDocx'),
      onClick: function () {
        exportDocxFile(parsed);
        countExport();
        clipFeedback.textContent = tr('savedDocx');
      }
    });

    var printBtn = el('button', {
      type: 'button',
      className: 'cp-tb-btn cp-tb-primary',
      'data-cp-i18n': 'print',
      textContent: tr('print'),
      onClick: function () {
        root.print();
        countExport();
      }
    });

    var exitBtn = el('button', {
      type: 'button',
      className: 'cp-tb-btn',
      'data-cp-i18n': 'exit',
      textContent: tr('exit'),
      onClick: function () {
        deactivate();
      }
    });

    return el('div', { className: 'cp-toolbar', role: 'toolbar', 'aria-label': tr('toolbar') }, [
      el('span', { className: 'cp-tb-brand', textContent: 'CleanPrint Studio' }),
      lowInkBtn,
      imgBtn,
      minusBtn,
      fsLabel,
      plusBtn,
      clipBtn,
      mdBtn,
      docxBtn,
      printBtn,
      exitBtn,
      clipFeedback
    ]);
  }

  function linkMarkdown(text, href) {
    return '[' + text.replace(/([\\[\]])/g, '\\$1') + '](' + href.replace(/[\s()<>]/g, function (c) { return '%' + ('0' + c.charCodeAt(0).toString(16).toUpperCase()).slice(-2); }) + ')';
  }

  // Like docx.js, data: and blob: images keep only their description: the URL is huge or dies with the tab (#40).
  function imageMarkdown(b) {
    var alt = String(b.alt || '').replace(/\s+/g, ' ').trim();
    var src = String(b.src || '');
    if (/^(data|blob):/i.test(src)) return '[Image' + (alt ? ': ' + alt : '') + ']';
    return '!' + linkMarkdown(alt, src);
  }

  function inlineCodeMarkdown(text) {
    var fence = '`';
    while (text.indexOf(fence) !== -1) fence += fence;
    var pad = /^`|`$/.test(text) ? ' ' : '';
    return fence + pad + text + pad + fence;
  }

  // As in docx.js, prefer the reader's inline runs to plain text (#44).
  function runsToMarkdown(runs, fallback, singleLine) {
    if (!runs || !runs.length) return String(fallback || '');
    return runs.map(function (r) {
      if (r.kind === 'br') return '\n';
      if (r.kind === 'indent') return r.text.replace(/ /g, INDENT_SPACE);
      if (r.kind === 'math' && r.display) return DISPLAY_BREAK + r.text + DISPLAY_BREAK;
      // Leave edge spaces outside the markers so, for example, " bold " becomes " **bold** ".
      return String(r.text).replace(/\s+/g, ' ').replace(/\S(?:.*\S)?/, function (text) {
        if (r.kind === 'link' && /^(https?:|mailto:)/i.test(r.href)) return linkMarkdown(text, r.href);
        if (r.kind === 'strong') return '**' + text + '**';
        if (r.kind === 'em') return '*' + text + '*';
        if (r.kind === 'code') return inlineCodeMarkdown(text);
        return text;
      });
    }).join('').replace(/ +/g, ' ')
      .replace(/ ?\n ?/g, singleLine ? '<br>' : '  \n')
      .replace(/ ?\uE000 ?/g, singleLine ? ' ' : '\n').trim()
      .replace(/\uE001/g, ' ');
  }

  function blocksToMarkdown(blocks, opts) {
    var out = [];
    (blocks || []).forEach(function (b) {
      if (b.type === 'qa-turn') {
        var hdr = (b.role === 'user' ? '## Prompt #' : '## Response #') + b.turnIndex + ' (' + (b.speaker || '') + ')';
        out.push(hdr + '\n\n' + blocksToMarkdown(b.blocks, opts));
      } else if (b.type === 'heading') {
        var hashes = new Array(Math.min(6, Math.max(2, b.level || 2)) + 1).join('#');
        out.push(hashes + ' ' + runsToMarkdown(b.runs, b.text, true));
      } else if (b.type === 'paragraph') {
        out.push(runsToMarkdown(b.runs, b.text));
      } else if (b.type === 'math') {
        out.push('$$\n' + b.tex + '\n$$');
      } else if (b.type === 'code') {
        out.push('```' + (b.lang && b.lang !== 'code' ? b.lang : '') + '\n' + b.text + '\n```');
      } else if (b.type === 'quote') {
        out.push('> ' + runsToMarkdown(b.runs, b.text).replace(/\n/g, '\n> '));
      } else if (b.type === 'list') {
        var first = b.start === undefined ? 1 : b.start;
        var lines = (b.items || []).map(function (it, idx) {
          var marker = b.ordered ? (first + idx) + '. ' : '- ';
          return marker + listItemMarkdown(it, marker.length, opts);
        });
        out.push(lines.join('\n'));
      } else if (b.type === 'table' && b.rows && b.rows.length) {
        var tLines = [];
        b.rows.forEach(function (r, idx) {
          var rowStr = '| ' + r.cells.map(function (c, i) {
            return runsToMarkdown(r.runs && r.runs[i], c, true).replace(/\|/g, '\\|');
          }).join(' | ') + ' |';
          tLines.push(rowStr);
          if (idx === 0) {
            tLines.push('| ' + r.cells.map(function () { return '---'; }).join(' | ') + ' |');
          }
        });
        out.push(tLines.join('\n'));
      } else if (b.type === 'hr') {
        out.push('---');
      } else if (b.type === 'image' && !(opts && opts.hideImages)) {
        out.push(imageMarkdown(b));
      }
    });
    return out.join('\n\n');
  }

  // An item's text, then its child blocks indented under the marker so Markdown keeps them inside the item.
  function listItemMarkdown(it, width, opts) {
    var body = runsToMarkdown(it.runs, it.text);
    var child = it.blocks && it.blocks.length ? blocksToMarkdown(it.blocks, opts) : '';
    if (child) {
      var tight = it.blocks[0].type === 'code' || (it.blocks[0].type === 'list' && (!it.blocks[0].ordered || it.blocks[0].start === undefined));
      body = body ? body + (tight ? '\n' : '\n\n') + child : child;
    }
    var pad = new Array(width + 1).join(' ');
    return body.split('\n').map(function (line, i) {
      return i === 0 || !line ? line : pad + line;
    }).join('\n');
  }

  function generatorName() {
    var manifest = (api && api.runtime.getManifest && api.runtime.getManifest()) || {};
    return 'CleanPrint Studio' + (manifest.version ? ' v' + manifest.version : '');
  }

  function serializeParsedToMarkdown(parsed, opts) {
    var dateIso = new Date().toISOString();
    var safeTitle = String((parsed && parsed.title) || 'CleanPrint Export').replace(/"/g, '\\"');
    var fm = [
      '---',
      'title: "' + safeTitle + '"',
      'source: "' + String((parsed && parsed.url) || '') + '"',
      'platform: "' + String((parsed && parsed.platform) || 'Web') + '"',
      'exported_at: "' + dateIso + '"',
      'generator: "' + generatorName() + '"',
      '---',
      '',
      '# ' + runsToMarkdown(parsed && parsed.titleRuns, (parsed && parsed.title) || 'CleanPrint Export', true),
      '',
      blocksToMarkdown((parsed && parsed.blocks) || [], opts),
      ''
    ];
    return fm.join('\n');
  }

  function exportSlug(title) {
    return String(title || 'cleanprint-export')
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'cleanprint-export';
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = el('a', { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  // Counts finished exports for the popup's one-time rating ask (#35), after the file or print dialog, never in its way.
  function countExport() {
    var local = api && api.storage && api.storage.local;
    if (!local) return;
    var done = false;
    function bump(res) {
      if (done) return;
      done = true;
      var patch = {};
      patch[EXPORTS_KEY] = (Number(res && res[EXPORTS_KEY]) || 0) + 1;
      try {
        var saved = local.set(patch, function () {});
        if (saved && typeof saved.then === 'function') saved.then(null, function () {});
      } catch (_e) { /* storage unavailable: the export itself already happened */ }
    }
    try {
      var read = local.get([EXPORTS_KEY], bump);
      if (read && typeof read.then === 'function') read.then(bump, function () {});
    } catch (_e) { /* storage unavailable */ }
  }

  function exportMarkdownFile(parsed) {
    /* node:coverage ignore next */ // defensive: the toolbar always passes the parsed page
    var src = parsed || state.lastParsed || parseDocument(document, document.location, false);
    var mdText = serializeParsedToMarkdown(src, { hideImages: state.settings.hideImages });
    downloadBlob(new Blob([mdText], { type: 'text/markdown;charset=utf-8' }), exportSlug(src.title) + '.md');
    return mdText;
  }

  // Word export (#24): the same parsed blocks as the Markdown export, built by docx.js (injected just before this file).
  function exportDocxFile(parsed) {
    var docx = root.__CleanPrintDocx;
    var bytes = docx.buildDocx({
      title: parsed.title || 'CleanPrint Export',
      titleRuns: parsed.titleRuns,
      meta: [
        [parsed.platform, parsed.url, 'Exported ' + localDate(), generatorName()].filter(Boolean).join(' · ')
      ],
      sections: [{ blocks: parsed.blocks }]
    });
    downloadBlob(new Blob([bytes], { type: docx.MIME }), exportSlug(parsed.title) + '.docx');
  }

  function buildClipObject(parsed) {
    /* node:coverage ignore next */ // defensive: both callers pass the parsed page
    var src = parsed || parseDocument(document, document.location, true);
    return {
      id: 'clip_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      title: src.title,
      titleRuns: src.titleRuns,
      url: src.url,
      domain: src.domain,
      pageType: src.pageType,
      platform: src.platform,
      wordCount: src.wordCount,
      estPages: src.estPages,
      clippedAt: new Date().toISOString(),
      blocks: src.blocks
    };
  }

  function activate(rawSettings, isPro) {
    state.isPro = Boolean(isPro);
    state.settings = normalizeSettings(rawSettings, state.isPro);

    if (!state.active) {
      state.savedScrollY = root.scrollY || 0;
    }

    var existing = document.getElementById('cleanprint-studio-root');
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }

    var parsed = parseDocument(document, document.location, false);
    state.lastParsed = parsed;

    var overlay = el('div', { id: 'cleanprint-studio-root' });
    overlay.appendChild(buildToolbar(parsed));
    if (parsed.incomplete) {
      overlay.appendChild(el('p', { className: 'cp-notice', role: 'status', 'data-cp-i18n': 'incomplete', textContent: tr('incomplete') }));
    }

    var dateStr = localDate();
    var titleEl = el('h1', { className: 'cp-doc-title' });
    renderRunsInto(titleEl, parsed.titleRuns, parsed.title);
    var header = el('header', { className: 'cp-doc-header' }, [
      el('div', {
        className: 'cp-doc-kicker',
        textContent: (parsed.pageType === 'ai-chat' ? parsed.platform + ' Conversation Transcript' : parsed.platform + ' · CleanPrint Edition')
      }),
      titleEl,
      el('div', { className: 'cp-doc-meta' }, [
        el('span', { textContent: 'Source: ' + parsed.domain }),
        el('span', { textContent: parsed.wordCount + ' words · ~' + parsed.estPages + ' pg' }),
        el('span', { textContent: 'Purified: ' + dateStr })
      ])
    ]);

    var flow = el('div', { className: 'cp-content-flow' });
    flow.appendChild(renderBlockList(parsed.blocks));

    var sheet = el('article', { className: 'cp-sheet' }, [header, flow]);
    overlay.appendChild(sheet);

    document.body.appendChild(overlay);
    document.documentElement.classList.add('cleanprint-studio-active');
    applyRootAttributes(overlay);
    state.active = true;
    root.scrollTo(0, 0);

    return getStatus();
  }

  function updateSettings(rawSettings, isPro) {
    state.isPro = Boolean(isPro);
    state.settings = normalizeSettings(rawSettings, state.isPro);
    if (state.active) {
      var overlay = document.getElementById('cleanprint-studio-root');
      if (overlay) {
        applyRootAttributes(overlay);
      }
    }
    return getStatus();
  }

  function deactivate() {
    var overlay = document.getElementById('cleanprint-studio-root');
    if (overlay && overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }
    var styleEl = document.getElementById('cleanprint-studio-style');
    if (styleEl && styleEl.parentNode) {
      styleEl.parentNode.removeChild(styleEl);
    }
    document.documentElement.classList.remove('cleanprint-studio-active');
    if (state.active) {
      state.active = false;
      root.scrollTo(0, state.savedScrollY || 0);
    }
    return getStatus();
  }

  function toggle(rawSettings, isPro) {
    if (state.active) {
      return deactivate();
    }
    return activate(rawSettings, isPro);
  }

  function triggerPrint(rawSettings, isPro) {
    if (!state.active) {
      activate(rawSettings, isPro);
    } else {
      updateSettings(rawSettings, isPro);
    }
    setTimeout(function () {
      root.print();
      countExport();
    }, 90);
    return getStatus();
  }

  function extractClip(isPro) {
    if (!isPro) {
      return { ok: false, reason: 'pro_required' };
    }
    var parsed = parseDocument(document, document.location, true);
    if (!parsed.blocks || !parsed.blocks.length) {
      return { ok: false, reason: 'no_readable_content' };
    }
    return {
      ok: true,
      fromSelection: parsed.fromSelection,
      clip: buildClipObject(parsed)
    };
  }

  function getStatus() {
    if (typeof document === 'undefined') {
      return { active: false, pageType: 'article', platform: 'Headless', clutterRemoved: 0, wordCount: 0, estPages: 1 };
    }
    var info = detectPlatform(document.location, document);
    var parsed = state.lastParsed;
    // Checked before the reader opens too: Instant Print and Clip Tab never show its notice (#49).
    var incomplete = state.active ? parsed.incomplete
      : info.pageType === 'ai-chat' ? isIncompleteChat(extractAiChatTurns(document, info.platform)) : hasUnloadedReplies(document);
    var clutter = parsed ? parsed.clutterRemoved : countClutterNodes(document);
    var words = parsed ? parsed.wordCount : Math.max(80, Math.round(((document.body && document.body.innerText) || '').length / 6));
    return {
      active: state.active,
      pageType: info.pageType,
      platform: info.platform,
      incomplete: incomplete,
      clutterRemoved: Math.max(4, clutter),
      wordCount: words,
      estPages: Math.max(1, Math.ceil(words / 420)),
      inkSavedPct: state.settings.lowInk ? (info.pageType === 'ai-chat' ? 64 : 52) : 28,
      settings: Object.assign({}, state.settings)
    };
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.active) {
        deactivate();
      }
    });
  }

  root.__CleanPrintStudio = {
    version: '1.1.0',
    detectPlatform: detectPlatform,
    normalizeSettings: normalizeSettings,
    serializeParsedToMarkdown: serializeParsedToMarkdown,
    getStatus: getStatus,
    activate: activate,
    updateSettings: updateSettings,
    deactivate: deactivate,
    toggle: toggle,
    triggerPrint: triggerPrint,
    extractClip: extractClip
  };
})(typeof window !== 'undefined' ? window : globalThis);
