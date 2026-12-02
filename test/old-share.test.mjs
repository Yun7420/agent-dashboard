// 실시간 공유를 뺀 뒤 한 번 쓰는 정리(lib/old-share.mjs): 예전 판이 남긴 share-tunnel-*.json 표식 · 「우리」 터널만 — 남의 프로세스는 건드리지 않는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanOldShare } from '../lib/old-share.mjs';

const tmpDir = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const mark = (d, owner, child) => path.join(d, `share-tunnel-${owner}-${child}.json`);

test('예전 표식 정리: 띄운 본체가 죽었고 그 PID 명령이 표식과 똑같을 때만 끈다 — 본체가 살아 있으면 표식째 그대로, 명령이 다르면 표식만 지움 · PID 1 · 깨진 표식 · 다른 파일', async () => {
  const d = tmpDir('ad-oldshare-');
  const write = (owner, m) => fs.writeFileSync(mark(d, owner, m.pid), JSON.stringify(m));
  write(111, { owner: 111, pid: 5001, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000' }); // 죽은 본체 · 같은 명령 → 끈다
  write(222, { owner: 222, pid: 5002, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5001' }); // 본체가 살아 있음 → 그대로
  write(333, { owner: 333, pid: 5003, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5002' }); // PID 가 다른 프로그램 → 안 끔
  write(444, { owner: 444, pid: 1, cmd: 'launchd' }); // 1 은 절대 안 끔
  fs.writeFileSync(path.join(d, 'share-tunnel-555-5005.json'), '{깨짐');
  fs.writeFileSync(mark(d, 666, 5006), JSON.stringify({ owner: 666, pid: 5001, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000' })); // 파일 이름의 자식 PID 와 다름 → 안 끔
  fs.writeFileSync(path.join(d, 'token'), 'x'); // 다른 파일은 건드리지 않음
  const ps = { 5001: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000', 5003: '/usr/bin/vim notes.txt', 1: 'launchd' };
  const killed = [];
  const n = await cleanOldShare({ dir: d, alive: (pid) => pid === 222, psCommand: async (pid) => ps[pid] ?? '', kill: (pid, sig) => killed.push([pid, sig]) });
  assert.equal(n, 1);
  assert.deepEqual(killed, [[5001, 'SIGTERM']]);
  assert.deepEqual(fs.readdirSync(d).sort(), ['share-tunnel-222-5002.json', 'token']);
  assert.equal(await cleanOldShare({ dir: path.join(d, 'none') }), 0); // 폴더가 없어도
});

test('예전 표식 정리(감시 자식 구조): 감시와 cloudflared 를 각각 명령 줄이 표식과 같을 때만 끈다', async () => {
  const d = tmpDir('ad-oldshare-');
  const w = '/usr/local/bin/node /x/lib/share-watchdog.mjs /opt/homebrew/bin/cloudflared tunnel --url http://127.0.0.1:5000';
  const c = '/opt/homebrew/bin/cloudflared tunnel --url http://127.0.0.1:5000';
  fs.writeFileSync(mark(d, 777, 7001), JSON.stringify({ owner: 777, pid: 7001, cmd: w, tunnel: { pid: 7002, cmd: c } }));
  fs.writeFileSync(mark(d, 778, 7011), JSON.stringify({ owner: 778, pid: 7011, cmd: w, tunnel: { pid: 7012, cmd: c } })); // 감시는 이미 없음, cloudflared 만 남음
  const ps = { 7001: w, 7002: c, 7012: c };
  const killed = [];
  assert.equal(await cleanOldShare({ dir: d, alive: () => false, psCommand: async (pid) => ps[pid] ?? '', kill: (pid) => killed.push(pid) }), 3);
  assert.deepEqual(killed.sort(), [7001, 7002, 7012]);
  assert.deepEqual(fs.readdirSync(d), []);
});

test('켤 때 순서: 예전 터널 정리는 서버를 열기(listen) 전에 한 번 — 옛 포트를 다른 프로그램이 잡기 전에', () => {
  const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const at = src.indexOf('cleanOldShare({');
  assert.ok(at > 0 && at < src.indexOf('server.listen(PORT'), '정리가 listen 앞에 있어야 해요');
  assert.equal(src.split('cleanOldShare({').length, 2);
});
