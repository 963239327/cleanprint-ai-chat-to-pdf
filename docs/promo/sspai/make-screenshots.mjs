#!/usr/bin/env node
/**
 * Screenshots for the 少数派 article (#10): runs the real src/purifier.js on a local ChatGPT-style sample chat in muted
 * headless Chromium (analytics never load: the page is local and every outside request is aborted). Writes the PNGs,
 * the exported Markdown and the page counts next to this file. Tooling, not product code (D-018).
 * Run: node docs/promo/sspai/make-screenshots.mjs   (needs Playwright and macOS `sips` for the PDF page images)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const require = createRequire(import.meta.url);

function loadPlaywright() {
  for (const c of [process.env.PLAYWRIGHT_PATH, 'playwright', path.join(os.homedir(), 'MyGames/fate-legion/node_modules/playwright'), path.join(os.homedir(), 'MyGames/oops-only-guy/node_modules/playwright')].filter(Boolean)) {
    try { return require(c); } catch { /* next */ }
  }
  throw new Error('Playwright not found: install it or set PLAYWRIGHT_PATH.');
}
const { chromium } = loadPlaywright();

const CODE = `import sys
from datetime import datetime
from pathlib import Path

from PIL import Image

DATE_TAG = 36867  # EXIF DateTimeOriginal


def taken_at(photo: Path) -> datetime | None:
    """读取照片的拍摄时间；没有 EXIF 时返回 None，交给调用方决定怎么处理。"""
    with Image.open(photo) as img:
        raw = img.getexif().get_ifd(0x8769).get(DATE_TAG)
    return datetime.strptime(raw, "%Y:%m:%d %H:%M:%S") if raw else None


def plan_renames(folder: Path) -> list[tuple[Path, Path]]:
    plans, used = [], set()
    for photo in sorted(folder.glob("*.jpg")) + sorted(folder.glob("*.JPG")):
        when = taken_at(photo) or datetime.fromtimestamp(photo.stat().st_mtime)
        stem = when.strftime("%Y-%m-%d_%H%M%S")
        target, n = folder / f"{stem}.jpg", 1
        while target in used or (target.exists() and target != photo):
            target, n = folder / f"{stem}_{n}.jpg", n + 1
        used.add(target)
        plans.append((photo, target))
    return plans


if __name__ == "__main__":
    folder, dry_run = Path(sys.argv[1]), "--apply" not in sys.argv
    for old, new in plan_renames(folder):
        print(f"{old.name}  ->  {new.name}")
        if not dry_run:
            old.rename(new)
    print("预览模式：没有改动任何文件。加 --apply 才会真正改名。" if dry_run else "完成。")`;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CHAT = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>按拍摄日期批量重命名照片</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #212121; color: #ececec;
    font: 15px/1.7 -apple-system, "PingFang SC", "Helvetica Neue", sans-serif; }
  .shell { display: flex; height: 100vh; }
  nav { width: 240px; background: #171717; padding: 16px; box-sizing: border-box; color: #b4b4b4; font-size: 14px; }
  nav div { padding: 8px 10px; border-radius: 8px; } nav .on { background: #2f2f2f; color: #fff; }
  main { flex: 1; height: 100vh; overflow-y: auto; }
  .thread { max-width: 760px; margin: 0 auto; padding: 24px 24px 160px; }
  [data-message-author-role="user"] { margin: 24px 0 24px auto; max-width: 70%; background: #303030; padding: 10px 16px; border-radius: 18px; }
  .markdown pre { background: #0d0d0d; border-radius: 8px; padding: 0; overflow-x: auto; }
  .markdown pre > div { background: #2f2f2f; color: #b4b4b4; font-size: 12px; padding: 6px 12px; border-radius: 8px 8px 0 0; }
  .markdown pre code { display: block; padding: 12px; white-space: pre; font: 13px/1.5 Menlo, monospace; color: #e6e6e6; }
  .markdown table { border-collapse: collapse; } .markdown th, .markdown td { border: 1px solid #444; padding: 6px 10px; }
  .composer { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); margin-left: 120px; width: 700px; background: #303030;
    border-radius: 24px; padding: 14px 20px; color: #8f8f8f; }
</style></head><body><div class="shell">
<nav><div>新聊天</div><div class="on">按拍摄日期批量重命名照片</div><div>周报模板</div><div>SQLite WAL 是什么</div><div>旅行清单</div></nav>
<main><div class="thread">
  <div data-message-author-role="user"><div class="whitespace-pre-wrap">手机导出的几百张照片都叫 IMG_xxxx.jpg，想按拍摄时间重命名成 2026-12-09_143015.jpg 这种。帮我写个 Python 脚本，先预览，确认后再真的改。</div></div>
  <div data-message-author-role="assistant"><div class="markdown prose">
    <p>可以。下面的脚本先读 EXIF 里的拍摄时间，读不到就退回文件修改时间；同一秒拍的多张照片会加 <code>_1</code>、<code>_2</code> 后缀，默认只打印计划，不动文件。</p>
    <pre><div>python</div><code class="language-python">${esc(CODE)}</code></pre>
    <p>用法：</p>
    <pre><div>bash</div><code class="language-bash">pip install pillow
python rename_photos.py ~/Pictures/导出    # 只预览
python rename_photos.py ~/Pictures/导出 --apply</code></pre>
  </div></div>
  <div data-message-author-role="user"><div class="whitespace-pre-wrap">HEIC 和截图（PNG）也要处理吗？三种文件分别怎么办？</div></div>
  <div data-message-author-role="assistant"><div class="markdown prose">
    <p>三种文件的拍摄时间来源不一样：</p>
    <table><thead><tr><th>文件类型</th><th>拍摄时间从哪来</th><th>需要额外安装</th><th>建议</th></tr></thead>
    <tbody><tr><td>JPG</td><td>EXIF DateTimeOriginal</td><td>pillow</td><td>直接用上面的脚本</td></tr>
    <tr><td>HEIC</td><td>EXIF，但 Pillow 默认读不了</td><td>pillow-heif</td><td>import 后调用 register_heif_opener()</td></tr>
    <tr><td>PNG 截图</td><td>通常没有 EXIF</td><td>无</td><td>用文件修改时间，或保留原名</td></tr></tbody></table>
    <blockquote><p>改名前先把文件夹复制一份。脚本只做重命名，不会删除文件，但预览之后再加 <code>--apply</code> 更稳妥。</p></blockquote>
  </div></div>
</div></main></div>
<div class="composer">询问任何问题</div>
</body></html>`;

const server = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(CHAT); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const local = `http://127.0.0.1:${server.address().port}`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanprint-sspai-'));

const pdfFirstPage = (pdfPath, png) => {
  execFileSync('sips', ['-s', 'format', 'png', '-Z', '1400', pdfPath, '--out', path.join(HERE, png)], { stdio: 'ignore' });
};
const pdfPages = (pdfPath) => Math.max(0, ...[...fs.readFileSync(pdfPath, 'latin1').matchAll(/\/Count (\d+)/g)].map((m) => Number(m[1])));

const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5, acceptDownloads: true, locale: 'zh-CN' });
  await context.route('**/*', (route) => (route.request().url().startsWith(local) ? route.continue() : route.abort()));
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${local}/c/sample`);
  await page.screenshot({ path: path.join(HERE, '01-chat-page.png') });

  const nativePdf = path.join(work, 'native.pdf');
  await page.pdf({ path: nativePdf, format: 'A4', printBackground: true });
  pdfFirstPage(nativePdf, '02-native-print-page1.png');
  const nativePages = pdfPages(nativePdf);

  await page.evaluate(fs.readFileSync(path.join(ROOT, 'src/purifier.js'), 'utf8') + '\n;0');
  await page.evaluate(() => window.__CleanPrintStudio.activate({ lowInk: false }, false));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(HERE, '03-cleanprint-reader.png') });

  await page.click('[data-cp-btn="lowInk"]');
  await page.waitForTimeout(300);
  const cleanPdf = path.join(work, 'cleanprint.pdf');
  await page.pdf({ path: cleanPdf, format: 'A4', printBackground: true });
  pdfFirstPage(cleanPdf, '04-cleanprint-pdf-page1.png');
  const cleanPage2 = path.join(work, 'cleanprint-p2.pdf');
  await page.pdf({ path: cleanPage2, format: 'A4', printBackground: true, pageRanges: '2' });
  pdfFirstPage(cleanPage2, '05-cleanprint-pdf-page2.png');
  const cleanPages = pdfPages(cleanPdf);

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('text=Export .md')]);
  const mdPath = path.join(HERE, 'export-sample.md');
  await download.saveAs(mdPath);

  const summary = { nativePages, cleanPages, mdFile: download.suggestedFilename(), errors };
  fs.writeFileSync(path.join(HERE, 'screenshots.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary));
} finally {
  await browser.close();
  server.close();
  fs.rmSync(work, { recursive: true, force: true });
}
