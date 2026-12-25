// Reads text and its positions back from a saved PDF, enough for the files Chromium (Skia) prints: uncompressed or
// Flate content streams, Type0/Identity-H and simple fonts with ToUnicode maps, form XObjects. No dependencies.
// Anything it cannot read (object streams, other filters, a glyph without a Unicode mapping) throws instead of
// returning less text, so a check built on it cannot pass on an empty read.
import zlib from 'node:zlib';

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));

class Ref { constructor(num) { this.num = num; } }
class Name { constructor(name) { this.name = name; } }
class Op { constructor(op) { this.op = op; } }

function lexer(buf, start = 0, end = buf.length) {
  let i = start;
  const skip = () => {
    while (i < end) {
      if (WS.has(buf[i])) i++;
      else if (buf[i] === 37) { while (i < end && buf[i] !== 10 && buf[i] !== 13) i++; }
      else break;
    }
  };
  const next = () => {
    skip();
    if (i >= end) return undefined;
    const c = buf[i];
    if (c === 60 && buf[i + 1] === 60) { i += 2; return '<<'; }
    if (c === 62 && buf[i + 1] === 62) { i += 2; return '>>'; }
    if (c === 91 || c === 93 || c === 123 || c === 125) { i++; return String.fromCharCode(c); }
    if (c === 47) {
      let j = ++i;
      while (j < end && !WS.has(buf[j]) && !DELIM.has(buf[j])) j++;
      const raw = buf.toString('latin1', i, j).replace(/#([0-9a-fA-F]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
      i = j;
      return new Name(raw);
    }
    if (c === 60) {
      const j = buf.indexOf(62, i);
      const hex = buf.toString('latin1', i + 1, j).replace(/\s+/g, '');
      i = j + 1;
      return Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex');
    }
    if (c === 40) {
      const out = [];
      let depth = 1;
      i++;
      while (i < end) {
        let b = buf[i++];
        if (b === 92) {
          b = buf[i++];
          const esc = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[b];
          if (esc !== undefined) out.push(esc);
          else if (b >= 48 && b <= 55) {
            let oct = b - 48;
            for (let k = 0; k < 2 && buf[i] >= 48 && buf[i] <= 55; k++) oct = oct * 8 + buf[i++] - 48;
            out.push(oct & 255);
          } else if (b === 13) { if (buf[i] === 10) i++; } else if (b !== 10) out.push(b);
          continue;
        }
        if (b === 40) depth++;
        if (b === 41 && --depth === 0) break;
        out.push(b);
      }
      return Buffer.from(out);
    }
    let j = i;
    while (j < end && !WS.has(buf[j]) && !DELIM.has(buf[j])) j++;
    if (j === i) j++;
    const word = buf.toString('latin1', i, j);
    i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return Number(word);
    if (word === 'true' || word === 'false') return word === 'true';
    if (word === 'null') return null;
    return new Op(word);
  };
  return { next, get pos() { return i; }, set pos(v) { i = v; } };
}

/** Parses one value; numbers followed by `g R` become references. */
function parseValue(lex, tok = lex.next()) {
  if (tok === '<<') {
    const dict = {};
    for (let t = lex.next(); t !== '>>'; t = lex.next()) {
      if (!(t instanceof Name)) throw new Error('PDF: dictionary key expected');
      dict[t.name] = parseValue(lex);
    }
    return dict;
  }
  if (tok === '[') {
    const arr = [];
    for (let t = lex.next(); t !== ']'; t = lex.next()) arr.push(parseValue(lex, t));
    return arr;
  }
  if (typeof tok === 'number' && Number.isInteger(tok)) {
    const save = lex.pos;
    const gen = lex.next();
    if (typeof gen === 'number') {
      const r = lex.next();
      if (r instanceof Op && r.op === 'R') return new Ref(tok);
    }
    lex.pos = save;
  }
  return tok;
}

function loadObjects(buf) {
  const objects = new Map();
  const src = buf.toString('latin1');
  const re = /(\d+)\s+\d+\s+obj\b/g;
  let m;
  while ((m = re.exec(src))) {
    const lex = lexer(buf, m.index + m[0].length);
    const value = parseValue(lex);
    const after = lexer(buf, lex.pos);
    const kw = after.next();
    let stream = null;
    if (kw instanceof Op && kw.op === 'stream') {
      let s = after.pos;
      if (buf[s] === 13) s++;
      if (buf[s] === 10) s++;
      const len = value.Length instanceof Ref ? null : value.Length;
      const e = len != null ? s + len : src.indexOf('endstream', s);
      stream = buf.subarray(s, e);
      re.lastIndex = src.indexOf('endobj', e);
    }
    objects.set(Number(m[1]), { value, stream });
  }
  return objects;
}

export function readPdf(bytes) {
  const buf = Buffer.from(bytes);
  if (buf.toString('latin1', 0, 5) !== '%PDF-') throw new Error('PDF: not a PDF file');
  const objects = loadObjects(buf);
  const get = (v) => (v instanceof Ref ? objects.get(v.num)?.value : v);
  const streamOf = (ref) => {
    const obj = objects.get(ref.num);
    if (!obj?.stream) throw new Error(`PDF: object ${ref.num} has no stream`);
    let data = obj.stream;
    const len = get(obj.value.Length);
    if (typeof len === 'number') data = data.subarray(0, len);
    const filters = [get(obj.value.Filter)].flat().filter(Boolean).map((f) => f.name);
    for (const f of filters) {
      if (f !== 'FlateDecode') throw new Error(`PDF: unsupported filter ${f}`);
      data = zlib.inflateSync(data);
    }
    return data;
  };
  for (const { value } of objects.values()) {
    if (value?.Type?.name === 'ObjStm') throw new Error('PDF: object streams are not supported');
  }

  const fonts = new Map();
  const fontOf = (ref) => {
    const key = ref instanceof Ref ? ref.num : ref;
    if (fonts.has(key)) return fonts.get(key);
    const dict = get(ref);
    const type0 = dict.Subtype?.name === 'Type0';
    const font = { bytes: type0 ? 2 : 1, map: new Map(), widths: new Map(), dw: 1000, scale: 0.001 };
    if (type0) {
      const cid = get(get(dict.DescendantFonts)[0]);
      font.dw = get(cid.DW) ?? 1000;
      const w = get(cid.W) || [];
      for (let k = 0; k < w.length;) {
        const first = get(w[k]);
        const next = get(w[k + 1]);
        if (Array.isArray(next)) { next.forEach((x, n) => font.widths.set(first + n, get(x))); k += 2; }
        else { for (let c = first; c <= next; c++) font.widths.set(c, get(w[k + 2])); k += 3; }
      }
    } else {
      const first = get(dict.FirstChar) ?? 0;
      (get(dict.Widths) || []).forEach((x, n) => font.widths.set(first + n, get(x)));
      if (dict.Subtype?.name === 'Type3') font.scale = get(dict.FontMatrix)[0];
    }
    if (dict.ToUnicode) {
      const cmap = streamOf(dict.ToUnicode).toString('latin1');
      const range = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(cmap);
      if (range) font.bytes = range[1].length / 2;
      const u16 = (hex) => Buffer.from(hex, 'hex').swap16().toString('utf16le');
      for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
        for (const [, code, uni] of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) font.map.set(parseInt(code, 16), u16(uni));
      }
      for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
        for (const [, lo, hi, dst] of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
          const a = parseInt(lo, 16);
          const b = parseInt(hi, 16);
          if (dst.startsWith('[')) [...dst.matchAll(/<([0-9a-fA-F]*)>/g)].forEach(([, h], n) => font.map.set(a + n, u16(h)));
          else {
            const base = Buffer.from(dst.slice(1, -1), 'hex');
            for (let c = a; c <= b; c++) {
              const out = Buffer.from(base);
              out.writeUInt16BE(out.readUInt16BE(out.length - 2) + c - a, out.length - 2);
              font.map.set(c, out.swap16().toString('utf16le'));
            }
          }
        }
      }
    }
    fonts.set(key, font);
    return font;
  };

  const mul = (a, b) => [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ];

  const pages = [];
  const walkPages = (ref, inherited) => {
    const node = get(ref);
    const attrs = { MediaBox: get(node.MediaBox) ?? inherited.MediaBox, Resources: node.Resources ?? inherited.Resources };
    if (node.Type?.name === 'Pages') { for (const kid of get(node.Kids)) walkPages(kid, attrs); return; }
    const [x0, y0, x1, y1] = attrs.MediaBox.map(get);
    const page = { width: x1 - x0, height: y1 - y0, glyphs: [] };
    const contents = [get(node.Contents) instanceof Array ? get(node.Contents) : [node.Contents]].flat();
    const data = Buffer.concat(contents.flatMap((c) => [streamOf(c), Buffer.from('\n')]));
    runContent(page, data, get(attrs.Resources), [1, 0, 0, 1, -x0, -y0], 0);
    pages.push(page);
  };

  const runContent = (page, data, resources, baseCtm, depth) => {
    if (depth > 8) throw new Error('PDF: form XObjects nest too deep');
    const fontDict = get(resources?.Font) || {};
    const xobjects = get(resources?.XObject) || {};
    const lex = lexer(data);
    const stack = [];
    let gs = { ctm: baseCtm };
    let ts = { font: null, size: 0, tc: 0, tw: 0, th: 1, tl: 0 };
    let tm = [1, 0, 0, 1, 0, 0];
    let tlm = tm;
    const operands = [];
    const show = (str) => {
      const font = ts.font;
      if (!font) throw new Error('PDF: text shown before a font was set');
      for (let k = 0; k + font.bytes <= str.length; k += font.bytes) {
        const code = font.bytes === 2 ? str.readUInt16BE(k) : str[k];
        const ch = font.map.get(code);
        if (ch === undefined) throw new Error(`PDF: glyph ${code} has no Unicode mapping`);
        const m = mul([ts.size * ts.th, 0, 0, ts.size, 0, 0], mul(tm, gs.ctm));
        const w = (font.widths.get(code) ?? font.dw) * font.scale;
        const advance = (w * ts.size + ts.tc + (font.bytes === 1 && code === 32 ? ts.tw : 0)) * ts.th;
        const end = mul([1, 0, 0, 1, advance, 0], mul(tm, gs.ctm));
        const size = Math.hypot(m[2], m[3]);
        page.glyphs.push({ ch, x: m[4], y: page.height - m[5], end: end[4], size });
        tm = mul([1, 0, 0, 1, advance, 0], tm);
      }
    };
    for (let tok = lex.next(); tok !== undefined; tok = lex.next()) {
      if (!(tok instanceof Op)) { operands.push(parseValue(lex, tok)); continue; }
      const a = operands.splice(0);
      switch (tok.op) {
        case 'q': stack.push(gs); gs = { ...gs }; break;
        case 'Q': gs = stack.pop() || gs; break;
        case 'cm': gs = { ...gs, ctm: mul(a, gs.ctm) }; break;
        case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
        case 'Tf': ts.font = fontOf(fontDict[a[0].name]); ts.size = a[1]; break;
        case 'Tc': ts.tc = a[0]; break;
        case 'Tw': ts.tw = a[0]; break;
        case 'Tz': ts.th = a[0] / 100; break;
        case 'TL': ts.tl = a[0]; break;
        case 'Tm': tm = tlm = a; break;
        case 'Td': tm = tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); break;
        case 'TD': ts.tl = -a[1]; tm = tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); break;
        case 'T*': tm = tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); break;
        case 'Tj': show(a[0]); break;
        case "'": tm = tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); show(a[0]); break;
        case '"': ts.tw = a[0]; ts.tc = a[1]; tm = tlm = mul([1, 0, 0, 1, 0, -ts.tl], tlm); show(a[2]); break;
        case 'TJ':
          for (const part of a[0]) {
            if (typeof part === 'number') tm = mul([1, 0, 0, 1, (-part / 1000) * ts.size * ts.th, 0], tm);
            else show(part);
          }
          break;
        case 'Do': {
          const ref = xobjects[a[0].name];
          const xo = get(ref);
          if (xo?.Subtype?.name === 'Form') {
            const matrix = get(xo.Matrix) || [1, 0, 0, 1, 0, 0];
            const saved = ts;
            runContent(page, streamOf(ref), get(xo.Resources) || resources, mul(matrix, gs.ctm), depth + 1);
            ts = saved;
          }
          break;
        }
        case 'BI': {
          const at = data.indexOf('EI', lex.pos);
          lex.pos = at + 2;
          break;
        }
        default: break;
      }
    }
  };

  const catalog = [...objects.values()].find(({ value }) => value?.Type?.name === 'Catalog');
  if (!catalog) throw new Error('PDF: no catalog');
  walkPages(catalog.value.Pages, {});
  return { pages, lines: () => pages.flatMap((page, index) => linesOf(page.glyphs).map((line) => ({ ...line, page: index + 1 }))) };
}

/**
 * Groups glyphs into lines from top to bottom. A line's x is its first visible glyph; a gap wider than a quarter of the
 * font size between two glyphs reads as a space, so text keeps its words whether or not the PDF draws space glyphs.
 */
export function linesOf(glyphs) {
  const sorted = glyphs.filter((g) => g.ch.trim() || g.ch === ' ').slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const g of sorted) {
    const line = lines.find((l) => Math.abs(l.baseline - g.y) < Math.max(l.size, g.size) * 0.3);
    if (line) line.glyphs.push(g);
    else lines.push({ baseline: g.y, size: g.size, glyphs: [g] });
  }
  return lines
    .map((l) => {
      const gs = l.glyphs.sort((a, b) => a.x - b.x);
      let text = '';
      let prevEnd = null;
      for (const g of gs) {
        if (prevEnd !== null && g.x - prevEnd > l.size * 0.25 && !text.endsWith(' ') && g.ch !== ' ') text += ' ';
        text += g.ch;
        prevEnd = g.end;
      }
      const visible = gs.filter((g) => g.ch.trim());
      const x = visible.length ? visible[0].x : gs[0].x;
      const width = visible.length ? visible[visible.length - 1].end - x : 0;
      return { text: text.trim(), x, y: l.baseline, size: l.size, width };
    })
    .filter((l) => l.text)
    .sort((a, b) => a.y - b.y || a.x - b.x);
}
