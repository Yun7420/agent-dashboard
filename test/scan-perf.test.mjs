// 틱 성능(점검 2026-12-04): 기록 폴더 · 파일 stat 을 동시에(상한 있는 mapLimit) — 결과 · 순서는 그대로, 오래된 폴더의 떠 있는 세션도 빠지지 않는다
// (폴더 mtime 은 안의 파일에 줄이 붙어도 그대로라 「오래된 폴더 건너뛰기」는 하지 않음). 세션 파일 읽기는 한꺼번에 · 살아 있나는 파일마다 한 번
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from './_helpers/tmp.mjs';

const HOME = tmpDir('ad-scanperf-');
process.env.DASHBOARD_TEST = '1';
process.env.DASHBOARD_HOME = HOME;
delete process.env.DEMO;
const { mapLimit } = await import('../lib/util.mjs');
const { default: claude } = await import('../adapters/claude.mjs');
const { createLiveSessions } = await import('../adapters/claude/live.mjs');

test('mapLimit: 결과는 넣은 순서 그대로, 동시에 도는 것은 limit 개까지', async () => {
  let running = 0, peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3, 0, 6], 3, async (x) => { running++; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, x)); running--; return x * 10; });
  assert.deepEqual(out, [50, 10, 40, 20, 30, 0, 60]);
  assert.equal(peak, 3);
  assert.deepEqual(await mapLimit([], 4, async () => 1), []);
});

test('scan: 폴더 · 파일 mtime 이 5일 전이어도(떠 있는 세션이 오래된 폴더에 줄을 붙이는 경우) 빠지지 않고, 폴더 여럿 · .jsonl 만', async () => {
  const projects = path.join(HOME, '.claude', 'projects');
  const old = Date.now() / 1000 - 5 * 86400;
  const want = [];
  for (let d = 0; d < 6; d++) {
    const dir = path.join(projects, `-p${d}`);
    fs.mkdirSync(dir, { recursive: true });
    for (let f = 0; f < 10; f++) { const id = `${d}${f}000000-1111-4222-8333-444455556666`; fs.writeFileSync(path.join(dir, `${id}.jsonl`), '{}\n'); want.push(id); }
    fs.writeFileSync(path.join(dir, 'note.txt'), 'x');
    for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), old, old);
    fs.utimesSync(dir, old, old);
  }
  const got = await claude.scan();
  assert.deepEqual(got.map((s) => s.id).sort(), want.sort());
  assert.ok(got.every((s) => s.size === 3 && s.cwdKey.startsWith('-p') && s.mtimeMs < Date.now() - 4 * 86400_000));
});

test('liveSessions: 세션 파일마다 살아 있나는 한 번만 묻는다(예전엔 두 번)', async () => {
  const dir = path.join(HOME, 'live-sessions');
  fs.mkdirSync(dir, { recursive: true });
  for (const pid of [101, 102, 103]) fs.writeFileSync(path.join(dir, `${pid}.json`), JSON.stringify({ pid, sessionId: `s${pid}`, status: 'idle', kind: 'interactive' }));
  const asked = [];
  const live = createLiveSessions({ dir, fallback: false, alive: (pid) => { asked.push(pid); return pid !== 102; } });
  const out = await live();
  assert.deepEqual(out.map((x) => x.pid).sort(), [101, 103]);
  assert.deepEqual(asked.sort(), [101, 102, 103]);
});
