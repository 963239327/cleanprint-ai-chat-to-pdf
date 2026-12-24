// Reads back the .docx files CleanPrint writes: a minimal reader for stored (uncompressed) ZIP archives
// and a well-formedness check for their XML parts.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

/** The entries of a store-only ZIP as { name: text }, checked against the central directory and each CRC-32. */
export function unzip(bytes) {
  const buf = Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength);
  const eocd = buf.length - 22;
  assert.equal(buf.readUInt32LE(eocd), 0x06054b50, 'end of central directory record');
  const count = buf.readUInt16LE(eocd + 10);
  let cd = buf.readUInt32LE(eocd + 16);
  assert.equal(cd + buf.readUInt32LE(eocd + 12), eocd, 'central directory ends at the end record');
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(cd), 0x02014b50, 'central directory header');
    const [method, crc, size, nameLen, offset] = [buf.readUInt16LE(cd + 10), buf.readUInt32LE(cd + 16), buf.readUInt32LE(cd + 24),
      buf.readUInt16LE(cd + 28), buf.readUInt32LE(cd + 42)];
    const name = buf.toString('utf8', cd + 46, cd + 46 + nameLen);
    assert.equal(method, 0, `${name} is stored`);
    assert.equal(buf.readUInt32LE(offset), 0x04034b50, `${name} local header`);
    assert.equal(buf.readUInt32LE(offset + 14), crc, `${name} local CRC`);
    const start = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28);
    const data = buf.subarray(start, start + size);
    assert.equal(zlib.crc32(data), crc, `${name} CRC-32`);
    files[name] = data.toString('utf8');
    cd += 46 + nameLen;
  }
  return files;
}

/** Fails unless `xml` is one well-formed element tree with only escaped text (a small stand-in for an XML parser). */
export function assertWellFormed(xml, label) {
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  const stack = [];
  let roots = 0;
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w:.-]+="[^"<&]*(?:&(?:amp|lt|gt|quot|apos);[^"<&]*)*")*)\s*(\/?)>/y;
  let i = 0;
  while (i < body.length) {
    if (body[i] === '<') {
      tag.lastIndex = i;
      const m = tag.exec(body);
      assert.ok(m, `${label}: bad markup at ${i}: ${body.slice(i, i + 40)}`);
      const [, close, name, , selfClose] = m;
      if (close) {
        assert.equal(stack.pop(), name, `${label}: </${name}> closes the open element`);
      } else {
        if (!stack.length) roots++;
        if (!selfClose) stack.push(name);
      }
      i = tag.lastIndex;
    } else {
      const next = body.indexOf('<', i);
      const text = body.slice(i, next === -1 ? body.length : next);
      assert.doesNotMatch(text, /&(?!(?:amp|lt|gt|quot|apos);)|>/, `${label}: unescaped text ${JSON.stringify(text.slice(0, 40))}`);
      assert.ok(stack.length, `${label}: text outside the root element`);
      i = next === -1 ? body.length : next;
    }
  }
  assert.equal(stack.length, 0, `${label}: unclosed ${stack.join(', ')}`);
  assert.equal(roots, 1, `${label}: one root element`);
}

/** Unzips a .docx, checks every XML part and returns the parts plus the visible text of word/document.xml. */
export function readDocx(bytes) {
  const parts = unzip(bytes);
  for (const [name, text] of Object.entries(parts)) assertWellFormed(text, name);
  const paragraphs = [...parts['word/document.xml'].matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)].map(([, p]) => ({
    style: /<w:pStyle w:val="([^"]+)"/.exec(p)[1],
    text: [...p.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>|<w:(br|tab)\/>/g)]
      .map(([, t, el]) => (el === 'br' ? '\n' : el === 'tab' ? '\t' : t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')))
      .join(''),
    xml: p,
  }));
  return { parts, paragraphs, text: (style) => paragraphs.filter((p) => p.style === style).map((p) => p.text) };
}
