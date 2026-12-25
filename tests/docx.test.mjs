// docx.js: the Word (.docx) writer behind Export .docx and Queue Studio's combined Word export (#24).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRealm, runScript } from './helpers/dom.mjs';
import { unzip, readDocx } from './helpers/docx.mjs';

function loadDocx() {
  const realm = createRealm({ TextEncoder });
  runScript('docx.js', realm);
  return realm.__CleanPrintDocx;
}

const BLOCKS = [
  {
    type: 'qa-turn', turnIndex: 1, role: 'user', speaker: 'You',
    blocks: [{ type: 'paragraph', text: 'Is 1 < 2 && "x" > y?\u0007' }],
  },
  {
    type: 'qa-turn', turnIndex: 2, role: 'assistant', speaker: '',
    blocks: [
      { type: 'heading', level: 3, text: 'Answer' },
      { type: 'heading', text: 'No level' },
      {
        type: 'paragraph', text: 'ignored when runs exist',
        runs: [
          { kind: 'text', text: '\n   Use ' },
          { kind: 'code', text: 'a < b' },
          { kind: 'text', text: ', ' },
          { kind: 'strong', text: 'bold' },
          { kind: 'em', text: ' italic ' },
          { kind: 'br' },
          { kind: 'link', text: 'docs', href: 'https://ref.example/?a=1&b=2' },
          { kind: 'link', text: 'local', href: 'chrome://settings' },
          { kind: 'math', text: '$x^2$', tex: 'x^2' },
          { kind: 'text', text: ' end.  ' },
        ],
      },
      { type: 'code', lang: 'py', text: 'def f():\n\treturn "<ok>"' },
      { type: 'math', text: '$$\\frac{a}{b}$$', tex: '\\frac{a}{b}' },
      { type: 'quote', text: 'Quoted', runs: [] },
      { type: 'list', ordered: false, items: [{ text: 'Bullet', runs: [{ kind: 'text', text: 'Bullet' }] }] },
      { type: 'list', ordered: true, items: [{ text: 'One' }, { text: 'Two' }] },
      { type: 'list', ordered: true },
      {
        type: 'table',
        rows: [
          { header: false, cells: ['Head A', 'Head B', 'Head C'] },
          { header: true, cells: ['Row head', 'Cell'] },
          { header: false, cells: ['', 'x'], runs: [[{ kind: 'math', text: '$x^2$' }], null] },
        ],
      },
      { type: 'table', rows: [] },
      { type: 'image', src: 'https://img.example/a.png', alt: 'A chart' },
      { type: 'image', src: 'data:image/png;base64,AAAA', alt: '' },
      { type: 'image', src: 'blob:https://x/1', alt: 'Blob' },
      { type: 'hr' },
      { type: 'unknown' },
    ],
  },
];

test('crc32 matches the standard check value', () => {
  const { crc32 } = loadDocx();
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});

test('zipStore writes a stored ZIP with DOS timestamps that a reader opens', () => {
  const { zipStore } = loadDocx();
  const bytes = zipStore([{ name: 'a.txt', data: 'héllo' }, { name: 'dir/b.xml', data: '' }], new Date(2026, 11, 23, 22, 8, 31));
  assert.deepEqual(unzip(bytes), { 'a.txt': 'héllo', 'dir/b.xml': '' });
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint16(10, true), (22 << 11) | (8 << 5) | 15, 'time');
  assert.equal(view.getUint16(12, true), (46 << 9) | (12 << 5) | 23, 'date');
});

test('buildDocx writes a Word package with styles, numbering, links and every block type', () => {
  const { buildDocx, MIME } = loadDocx();
  assert.equal(MIME, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const doc = readDocx(buildDocx({ title: 'Chat & "Notes" <1>', meta: ['ChatGPT · https://chatgpt.com/c/1'], sections: [{ blocks: BLOCKS }] }));

  assert.deepEqual(Object.keys(doc.parts), ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/document.xml',
    'word/styles.xml', 'word/numbering.xml', 'word/_rels/document.xml.rels']);
  assert.match(doc.parts['docProps/core.xml'], /<dc:title>Chat &amp; &quot;Notes&quot; &lt;1&gt;<\/dc:title>/);
  assert.match(doc.parts['docProps/core.xml'], /<dcterms:created xsi:type="dcterms:W3CDTF">\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ</);
  assert.deepEqual(doc.text('Title'), ['Chat & "Notes" <1>']);
  assert.deepEqual(doc.text('Subtitle'), ['ChatGPT · https://chatgpt.com/c/1']);
  assert.deepEqual(doc.text('Heading1'), ['Prompt #1 (You)', 'Response #2']);
  assert.deepEqual(doc.text('Heading3'), ['Answer']);
  assert.deepEqual(doc.text('Heading2'), ['No level']);

  const normal = doc.text('Normal');
  assert.equal(normal[0], 'Is 1 < 2 && "x" > y?', 'escaped, control character dropped');
  assert.equal(normal[1], 'Use a < b, bold italic \ndocslocal$x^2$ end.', 'whitespace collapses and the ends are trimmed');
  const rich = doc.paragraphs.find((p) => p.text.startsWith('Use ')).xml;
  assert.match(rich, /<w:rFonts w:ascii="Consolas"[^>]*\/><w:shd [^>]*\/><\/w:rPr><w:t xml:space="preserve">a &lt; b</);
  assert.match(rich, /<w:b\/><\/w:rPr><w:t xml:space="preserve">bold</);
  assert.match(rich, /<w:i\/><\/w:rPr><w:t xml:space="preserve"> italic </);
  assert.match(rich, /<w:hyperlink r:id="rIdLink1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"\/><\/w:rPr><w:t xml:space="preserve">docs</);
  assert.match(rich, /<\/w:hyperlink><w:r><w:t xml:space="preserve">local</, 'non-web links stay plain text');

  assert.deepEqual(doc.text('Code'), ['def f():\n\treturn "<ok>"', '$$\n\\frac{a}{b}\n$$']);
  assert.match(doc.paragraphs.find((p) => p.style === 'Code').xml, /<w:tab\/>/);
  assert.deepEqual(doc.text('Quote'), ['Quoted']);
  assert.deepEqual(doc.text('ListParagraph'), ['Bullet', 'One', 'Two']);
  const numIds = doc.paragraphs.filter((p) => p.style === 'ListParagraph').map((p) => /<w:numId w:val="(\d+)"/.exec(p.xml)[1]);
  assert.deepEqual(numIds, ['1', '2', '2']);
  assert.equal((doc.parts['word/numbering.xml'].match(/<w:startOverride w:val="1"\/>/g) || []).length, 2, 'each ordered list restarts');
  assert.match(doc.parts['word/numbering.xml'], /<w:numFmt w:val="bullet"\/><w:lvlText w:val="•"\/>/);

  const table = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(doc.parts['word/document.xml'])[0];
  assert.equal((table.match(/<w:gridCol w:w="3212"\/>/g) || []).length, 3);
  assert.equal((table.match(/<w:tc>/g) || []).length, 9, 'short rows are padded to the widest');
  assert.equal((table.match(/<w:tblHeader\/>/g) || []).length, 1);
  assert.deepEqual(doc.text('TableText'), ['Head A', 'Head B', 'Head C', 'Row head', 'Cell', '', '$x^2$', 'x', '']);
  assert.equal((table.match(/<w:b\/>/g) || []).length, 5, 'the first row and th rows are bold');
  assert.equal((doc.parts['word/document.xml'].match(/<w:tbl>/g) || []).length, 1, 'empty tables are skipped');

  assert.deepEqual(doc.text('Caption'), ['[Image: A chart] https://img.example/a.png', '[Image]', '[Image: Blob] blob:https://x/1']);
  assert.match(doc.parts['word/document.xml'], /<w:pBdr><w:bottom w:val="single"/);

  const rels = doc.parts['word/_rels/document.xml.rels'];
  assert.match(rels, /Id="rIdLink1" Type="[^"]+\/hyperlink" Target="https:\/\/ref.example\/\?a=1&amp;b=2" TargetMode="External"/);
  assert.match(rels, /Id="rIdLink2" Type="[^"]+\/hyperlink" Target="https:\/\/img.example\/a.png" TargetMode="External"/);
  assert.doesNotMatch(rels, /blob:|data:/);
  assert.match(doc.parts['[Content_Types].xml'], /PartName="\/word\/document.xml" ContentType="application\/vnd.openxmlformats-officedocument.wordprocessingml.document.main\+xml"/);
  for (const id of ['Normal', 'Title', 'Subtitle', 'Heading1', 'Heading6', 'Quote', 'Code', 'ListParagraph', 'TableText', 'Caption', 'Hyperlink', 'TableGrid']) {
    assert.match(doc.parts['word/styles.xml'], new RegExp(`w:styleId="${id}"`));
  }
});

test('titled sections become Heading 1 with their turns and headings one level deeper', () => {
  const { buildDocx } = loadDocx();
  const doc = readDocx(buildDocx({
    title: 'Binder',
    sections: [
      { title: 'Clip one', meta: 'ChatGPT · chatgpt.com', blocks: [{ type: 'qa-turn', turnIndex: 1, role: 'user', speaker: 'You', blocks: [{ type: 'heading', level: 6, text: 'Deep' }] }] },
      { title: 'Clip two', meta: '', blocks: [{ type: 'heading', level: 2, text: 'Section' }] },
      { blocks: undefined },
    ],
  }));
  assert.deepEqual(doc.text('Heading1'), ['Clip one', 'Clip two']);
  assert.deepEqual(doc.text('Heading2'), ['Prompt #1 (You)']);
  assert.deepEqual(doc.text('Heading3'), ['Section']);
  assert.deepEqual(doc.text('Heading6'), ['Deep']);
  assert.deepEqual(doc.text('Subtitle'), ['ChatGPT · chatgpt.com']);
  assert.doesNotMatch(doc.parts['word/_rels/document.xml.rels'], /hyperlink/);
});

test('buildDocx nests list levels and indents every block inside an item under its text (#32)', () => {
  const { buildDocx } = loadDocx();
  const item = (text, blocks) => ({ text, blocks });
  const deep = (n) => (n ? [{ type: 'list', items: [item('L' + (10 - n), deep(n - 1))] }] : undefined);
  const doc = readDocx(buildDocx({
    title: 'Nested',
    sections: [{
      blocks: [{
        type: 'list', ordered: true, items: [item('Step', [
          { type: 'paragraph', text: 'Note' },
          { type: 'quote', text: 'Quoted' },
          { type: 'math', tex: 'x' },
          { type: 'image', src: 'https://img.example/a.png', alt: 'Chart' },
          { type: 'hr' },
          { type: 'list', ordered: true, start: 7, items: [item('Sub')] },
          ...deep(9),
        ])],
      }],
    }],
  }));
  const ind = (p) => /<w:ind [^>]*\/>/.exec(p.xml)?.[0];
  const ilvl = (p) => /<w:ilvl w:val="(\d)"\/>/.exec(p.xml)?.[1];
  assert.deepEqual(doc.paragraphs.slice(1).map((p) => [p.style, p.text, ilvl(p), ind(p)]), [
    ['ListParagraph', 'Step', '0', undefined],
    ['Normal', 'Note', undefined, '<w:ind w:left="720"/>'],
    ['Quote', 'Quoted', undefined, '<w:ind w:left="1080"/>'],
    ['Code', '$$\nx\n$$', undefined, '<w:ind w:left="840" w:right="120"/>'],
    ['Caption', '[Image: Chart] https://img.example/a.png', undefined, '<w:ind w:left="720"/>'],
    ['Normal', '', undefined, '<w:ind w:left="720"/>'],
    ['ListParagraph', 'Sub', '1', '<w:ind w:left="1440" w:hanging="360"/>'],
    ...[1, 2, 3, 4, 5, 6, 7, 8, 8].map((lvl, i) => ['ListParagraph', 'L' + (i + 1), String(lvl), `<w:ind w:left="${720 * (lvl + 1)}" w:hanging="360"/>`]),
  ]);
  assert.match(doc.paragraphs[6].xml, /<w:pBdr>.*<\/w:pBdr><w:ind /, 'the rule keeps its border');
  const numbering = doc.parts['word/numbering.xml'];
  assert.match(numbering, /<w:num w:numId="2"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"\/>/);
  assert.match(numbering, /<w:num w:numId="3"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="1"><w:startOverride w:val="7"\/>/);
  assert.match(numbering, /<w:lvl w:ilvl="1"><w:start w:val="1"\/><w:numFmt w:val="decimal"\/><w:lvlText w:val="%2."\/>/);
  assert.match(numbering, /<w:lvl w:ilvl="1"><w:start w:val="1"\/><w:numFmt w:val="bullet"\/><w:lvlText w:val="\u25E6"\/>/);
  assert.match(numbering, /<w:lvl w:ilvl="3"><w:start w:val="1"\/><w:numFmt w:val="bullet"\/><w:lvlText w:val="\u2022"\/>/);
  assert.match(numbering, /<w:lvl w:ilvl="8"><[^]*?<w:ind w:left="6480" w:hanging="360"\/>/);
});
