import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function packInto(dir, env) {
  const { SOURCE_DATE_EPOCH, ...base } = process.env;
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/pack.mjs')], { cwd: ROOT, stdio: 'pipe', env: { ...base, CLEANPRINT_PACK_DIST: dir, ...env } });
  return Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex')]));
}

test('pack: rebuilds of the same src are byte-identical whatever the file times or time zone (#31)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanprint-pack-test-'));
  const touched = path.join(ROOT, 'src/popup.html');
  const { atime, mtime } = fs.statSync(touched);
  try {
    const first = packInto(path.join(tmp, 'a'), { TZ: 'America/Los_Angeles' });
    fs.utimesSync(touched, new Date(), new Date(Date.now() + 86_400_000));
    const second = packInto(path.join(tmp, 'b'), { TZ: 'Asia/Shanghai' });
    assert.equal(Object.keys(first).length, 2);
    assert.deepEqual(second, first);
    const dated = packInto(path.join(tmp, 'c'), { SOURCE_DATE_EPOCH: '1766534400' });
    assert.notDeepEqual(dated, first);
  } finally {
    fs.utimesSync(touched, atime, mtime);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
