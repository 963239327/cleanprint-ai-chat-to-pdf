/**
 * CleanPrint Studio — Word (.docx) writer.
 * Turns the reader's parsed blocks into a minimal WordprocessingML package, zipped without compression.
 * Zero dependencies, zero network: it only builds bytes for a local download.
 */
(function (root) {
  'use strict';

  var MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  var W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  var MONO = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>';
  // A4 with 2 cm margins: the text column is 11906 - 2 * 1134 twentieths of a point wide.
  var TEXT_WIDTH = 9638;
  var BULLET_NUM_ID = 1;
  var LIST_INDENT = 720;
  var MAX_LIST_LEVEL = 8;
  var BULLETS = ['\u2022', '\u25E6', '\u25AA'];

  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // entries: [{ name, data: string }]. A ZIP archive with every entry stored (method 0): Word reads these, and no deflate code is needed.
  function zipStore(entries, date) {
    var enc = new TextEncoder();
    var dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    var dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    var files = entries.map(function (e) {
      var data = enc.encode(e.data);
      return { name: enc.encode(e.name), data: data, crc: crc32(data) };
    });
    var localSize = 0;
    var centralSize = 0;
    files.forEach(function (f) {
      localSize += 30 + f.name.length + f.data.length;
      centralSize += 46 + f.name.length;
    });
    var out = new Uint8Array(localSize + centralSize + 22);
    var view = new DataView(out.buffer);
    var pos = 0;
    function u16(v) { view.setUint16(pos, v, true); pos += 2; }
    function u32(v) { view.setUint32(pos, v, true); pos += 4; }
    function bytes(b) { out.set(b, pos); pos += b.length; }

    files.forEach(function (f) {
      f.offset = pos;
      u32(0x04034B50); u16(20); u16(0); u16(0); u16(dosTime); u16(dosDate);
      u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0);
      bytes(f.name);
      bytes(f.data);
    });
    files.forEach(function (f) {
      u32(0x02014B50); u16(20); u16(20); u16(0); u16(0); u16(dosTime); u16(dosDate);
      u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0); u16(0);
      u16(0); u16(0); u32(0); u32(f.offset);
      bytes(f.name);
    });
    u32(0x06054B50); u16(0); u16(0); u16(files.length); u16(files.length);
    u32(centralSize); u32(localSize); u16(0);
    return out;
  }

  // XML-escape text and drop the control characters XML 1.0 forbids (TextEncoder turns lone surrogates into U+FFFD).
  function esc(s) {
    return String(s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // One run; "\n" becomes a line break and "\t" a tab, so code keeps its lines (Word wraps long ones, never cuts them).
  function textRun(text, rPr) {
    var body = '';
    String(text).split(/(\n|\t)/).forEach(function (part) {
      if (part === '\n') body += '<w:br/>';
      else if (part === '\t') body += '<w:tab/>';
      else if (part) body += '<w:t xml:space="preserve">' + esc(part) + '</w:t>';
    });
    if (!body) return '';
    return '<w:r>' + (rPr ? '<w:rPr>' + rPr + '</w:rPr>' : '') + body + '</w:r>';
  }

  function para(style, inner, pPr) {
    return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' + (pPr || '') + '</w:pPr>' + inner + '</w:p>';
  }

  function hyperlink(ctx, href, text) {
    if (!/^(https?:|mailto:)/i.test(href)) return textRun(text);
    var id = 'rIdLink' + (ctx.links.length + 1);
    ctx.links.push({ id: id, href: href });
    return '<w:hyperlink r:id="' + id + '">' + textRun(text, '<w:rStyle w:val="Hyperlink"/>') + '</w:hyperlink>';
  }

  // Inline runs from the reader (text, bold, italic, code, links, formulas as LaTeX); page whitespace collapses as in HTML.
  function inlineXml(ctx, runs, fallback) {
    if (!runs || !runs.length) return textRun(fallback);
    var last = runs.length - 1;
    return runs.map(function (r, i) {
      if (r.kind === 'br') return '<w:r><w:br/></w:r>';
      if (r.kind === 'indent') return textRun(r.text);
      var t = String(r.text).replace(/\s+/g, ' ');
      if (i === 0) t = t.replace(/^ /, '');
      if (i === last) t = t.replace(/ $/, '');
      if (r.kind === 'strong') return textRun(t, '<w:b/>');
      if (r.kind === 'em') return textRun(t, '<w:i/>');
      if (r.kind === 'code') return textRun(t, MONO + '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>');
      if (r.kind === 'link') return hyperlink(ctx, r.href, t);
      return textRun(t);
    }).join('');
  }

  function tableXml(ctx, rows) {
    var cols = rows.reduce(function (max, r) { return Math.max(max, r.cells.length); }, 1);
    var colWidth = Math.floor(TEXT_WIDTH / cols);
    var grid = '';
    for (var g = 0; g < cols; g++) grid += '<w:gridCol w:w="' + colWidth + '"/>';
    var trs = rows.map(function (row, idx) {
      var head = idx === 0 || row.header;
      var cells = '';
      for (var c = 0; c < cols; c++) {
        var runs = row.runs && row.runs[c];
        var inner = runs ? inlineXml(ctx, runs, '') : textRun(c < row.cells.length ? row.cells[c] : '', head ? '<w:b/>' : '');
        cells += '<w:tc><w:tcPr><w:tcW w:w="' + colWidth + '" w:type="dxa"/>' +
          (head ? '<w:shd w:val="clear" w:color="auto" w:fill="EDEDED"/>' : '') + '</w:tcPr>' +
          para('TableText', inner) + '</w:tc>';
      }
      return '<w:tr>' + (idx === 0 ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>') + cells + '</w:tr>';
    }).join('');
    return '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr>' +
      '<w:tblGrid>' + grid + '</w:tblGrid>' + trs + '</w:tbl>' + para('Normal', '');
  }

  // Left indent for a block inside list items: level 1 sits under a top-level item's text (#32).
  function nestedIndent(level, extraLeft, right) {
    if (!level) return '';
    return '<w:ind w:left="' + (LIST_INDENT * level + extraLeft) + '"' + (right ? ' w:right="' + right + '"' : '') + '/>';
  }

  // depth 0: a page (turn headings are Heading 1); depth 1: a binder clip under its own Heading 1.
  // listLevel: how many list items the blocks sit inside (0 outside any list).
  function blocksXml(ctx, blocks, depth, listLevel) {
    var level = listLevel || 0;
    return (blocks || []).map(function (b) {
      if (b.type === 'qa-turn') {
        var label = (b.role === 'user' ? 'Prompt #' : 'Response #') + b.turnIndex + (b.speaker ? ' (' + b.speaker + ')' : '');
        return para('Heading' + (depth + 1), textRun(label)) + blocksXml(ctx, b.blocks, depth);
      }
      if (b.type === 'heading') {
        return para('Heading' + Math.min(6, depth + Math.max(2, b.level || 2)), inlineXml(ctx, b.runs, b.text));
      }
      if (b.type === 'paragraph') return para('Normal', inlineXml(ctx, b.runs, b.text), nestedIndent(level, 0));
      if (b.type === 'quote') return para('Quote', inlineXml(ctx, b.runs, b.text), nestedIndent(level, 360));
      if (b.type === 'math') return para('Code', textRun('$$\n' + b.tex + '\n$$', MONO), nestedIndent(level, 120, 120));
      if (b.type === 'code') return para('Code', textRun(b.text, MONO), nestedIndent(level, 120, 120));
      if (b.type === 'list') {
        var ilvl = Math.min(level, MAX_LIST_LEVEL);
        var numId = BULLET_NUM_ID;
        if (b.ordered) {
          ctx.orderedLists.push({ ilvl: ilvl, start: b.start === undefined ? 1 : b.start });
          numId = BULLET_NUM_ID + ctx.orderedLists.length;
        }
        var ind = ilvl ? '<w:ind w:left="' + LIST_INDENT * (ilvl + 1) + '" w:hanging="360"/>' : '';
        return (b.items || []).map(function (it) {
          return para('ListParagraph', inlineXml(ctx, it.runs, it.text),
            '<w:numPr><w:ilvl w:val="' + ilvl + '"/><w:numId w:val="' + numId + '"/></w:numPr>' + ind) +
            blocksXml(ctx, it.blocks, depth, level + 1);
        }).join('');
      }
      if (b.type === 'table' && b.rows && b.rows.length) return tableXml(ctx, b.rows);
      if (b.type === 'image') {
        // Images stay as their description and source link (data: URLs are dropped: they can be megabytes long).
        var src = /^data:/i.test(b.src) ? '' : b.src;
        return para('Caption', textRun('[Image' + (b.alt ? ': ' + b.alt : '') + ']' + (src ? ' ' : '')) +
          (src ? hyperlink(ctx, src, src) : ''), nestedIndent(level, 0));
      }
      if (b.type === 'hr') {
        return para('Normal', '', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A6A6A6"/></w:pBdr>' +
          nestedIndent(level, 0));
      }
      return '';
    }).join('');
  }

  function stylesXml() {
    function style(id, name, pPr, rPr) {
      return '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' +
        '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
        '<w:pPr>' + pPr + '</w:pPr><w:rPr>' + rPr + '</w:rPr></w:style>';
    }
    var headingSizes = [36, 30, 26, 24, 22, 22];
    var headings = headingSizes.map(function (sz, i) {
      return style('Heading' + (i + 1), 'heading ' + (i + 1),
        '<w:keepNext/><w:keepLines/><w:spacing w:before="' + (i < 2 ? 320 : 200) + '" w:after="80"/><w:outlineLvl w:val="' + i + '"/>',
        '<w:b/><w:color w:val="1F2937"/><w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/>');
    }).join('');
    return XML_HEAD + '<w:styles xmlns:w="' + W_NS + '">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei" w:cs="Calibri"/>' +
      '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      style('Title', 'Title', '<w:spacing w:after="120"/>', '<w:b/><w:sz w:val="44"/><w:szCs w:val="44"/>') +
      style('Subtitle', 'Subtitle', '<w:spacing w:after="240"/>', '<w:color w:val="595959"/><w:sz w:val="18"/><w:szCs w:val="18"/>') +
      headings +
      style('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="A6A6A6"/></w:pBdr><w:ind w:left="360"/>',
        '<w:i/><w:color w:val="404040"/>') +
      style('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="160" w:line="240" w:lineRule="auto"/>' +
        '<w:ind w:left="120" w:right="120"/>', MONO + '<w:sz w:val="18"/><w:szCs w:val="18"/>') +
      style('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/><w:ind w:left="720"/><w:contextualSpacing/>', '') +
      style('TableText', 'Table Text', '<w:spacing w:after="0"/>', '<w:sz w:val="20"/><w:szCs w:val="20"/>') +
      style('Caption', 'caption', '', '<w:i/><w:color w:val="595959"/><w:sz w:val="18"/><w:szCs w:val="18"/>') +
      '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/>' +
      '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
      '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>' +
      ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (side) {
        return '<w:' + side + ' w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>';
      }).join('') +
      '</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
      '</w:styles>';
  }

  function numberingXml(orderedLists) {
    function abstractNum(id, fmt, textAt) {
      var lvls = '';
      for (var l = 0; l <= MAX_LIST_LEVEL; l++) {
        lvls += '<w:lvl w:ilvl="' + l + '"><w:start w:val="1"/><w:numFmt w:val="' + fmt + '"/><w:lvlText w:val="' + textAt(l) + '"/>' +
          '<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + LIST_INDENT * (l + 1) + '" w:hanging="360"/></w:pPr></w:lvl>';
      }
      return '<w:abstractNum w:abstractNumId="' + id + '"><w:multiLevelType w:val="multilevel"/>' + lvls + '</w:abstractNum>';
    }
    var nums = '<w:num w:numId="' + BULLET_NUM_ID + '"><w:abstractNumId w:val="0"/></w:num>';
    // Each ordered list gets its own instance that restarts at its first number on its own level.
    orderedLists.forEach(function (list, i) {
      nums += '<w:num w:numId="' + (BULLET_NUM_ID + i + 1) + '"><w:abstractNumId w:val="1"/>' +
        '<w:lvlOverride w:ilvl="' + list.ilvl + '"><w:startOverride w:val="' + list.start + '"/></w:lvlOverride></w:num>';
    });
    return XML_HEAD + '<w:numbering xmlns:w="' + W_NS + '">' +
      abstractNum(0, 'bullet', function (l) { return BULLETS[l % BULLETS.length]; }) +
      abstractNum(1, 'decimal', function (l) { return '%' + (l + 1) + '.'; }) + nums + '</w:numbering>';
  }

  function relsXml(rels) {
    return XML_HEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      rels.map(function (r) {
        return '<Relationship Id="' + r.id + '" Type="' + r.type + '" Target="' + esc(r.target) + '"' +
          (r.external ? ' TargetMode="External"' : '') + '/>';
      }).join('') + '</Relationships>';
  }

  /**
   * doc: { title, titleRuns?, meta: [lines under the title], sections: [{ title?, titleRuns?, meta?, blocks }] }.
   * A section with a title becomes a Heading 1 with its blocks one level deeper (Queue Studio clips).
   * Returns the .docx file as a Uint8Array.
   */
  function buildDocx(doc) {
    var now = new Date();
    var ctx = { links: [], orderedLists: [] };
    var body = para('Title', inlineXml(ctx, doc.titleRuns, doc.title)) +
      (doc.meta || []).map(function (line) { return para('Subtitle', textRun(line)); }).join('');
    doc.sections.forEach(function (section) {
      var depth = 0;
      if (section.title) {
        depth = 1;
        body += para('Heading1', inlineXml(ctx, section.titleRuns, section.title));
        if (section.meta) body += para('Subtitle', textRun(section.meta));
      }
      body += blocksXml(ctx, section.blocks, depth);
    });
    var documentXml = XML_HEAD + '<w:document xmlns:w="' + W_NS + '" xmlns:r="' + R_NS + '"><w:body>' + body +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/>' +
      '</w:sectPr></w:body></w:document>';
    var rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    var docRels = [
      { id: 'rIdStyles', type: rel + 'styles', target: 'styles.xml' },
      { id: 'rIdNumbering', type: rel + 'numbering', target: 'numbering.xml' }
    ].concat(ctx.links.map(function (l) {
      return { id: l.id, type: rel + 'hyperlink', target: l.href, external: true };
    }));
    var override = function (part, type) {
      return '<Override PartName="' + part + '" ContentType="' + type + '"/>';
    };
    var ooxml = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
    var contentTypes = XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      override('/word/document.xml', ooxml + 'document.main+xml') +
      override('/word/styles.xml', ooxml + 'styles+xml') +
      override('/word/numbering.xml', ooxml + 'numbering+xml') +
      override('/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml') +
      '</Types>';
    var core = XML_HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"' +
      ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"' +
      ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + esc(doc.title) + '</dc:title><dc:creator>CleanPrint Studio</dc:creator>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + now.toISOString().replace(/\.\d+Z$/, 'Z') + '</dcterms:created>' +
      '</cp:coreProperties>';
    return zipStore([
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: relsXml([
        { id: 'rIdDocument', type: rel + 'officeDocument', target: 'word/document.xml' },
        { id: 'rIdCore', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' }
      ]) },
      { name: 'docProps/core.xml', data: core },
      { name: 'word/document.xml', data: documentXml },
      { name: 'word/styles.xml', data: stylesXml() },
      { name: 'word/numbering.xml', data: numberingXml(ctx.orderedLists) },
      { name: 'word/_rels/document.xml.rels', data: relsXml(docRels) }
    ], now);
  }

  root.__CleanPrintDocx = {
    MIME: MIME,
    buildDocx: buildDocx,
    crc32: crc32,
    zipStore: zipStore
  };
})(typeof window !== 'undefined' ? window : globalThis);
