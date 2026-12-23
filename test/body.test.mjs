import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { readBody, saveUpload, drainRest, jsonBody, bodyFail } from '../lib/body.mjs';
import { createLock } from '../lib/lock.mjs';
import { createRecent } from '../lib/recent.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const fakeReq = () => new PassThrough();
const tick = () => new Promise((r) => setImmediate(r));
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()) : []);

test('readBody: 한글 한 글자가 두 조각에 걸려 와도 깨지지 않는다', async () => {
  const r = fakeReq(), p = readBody(r), b = Buffer.from('{"a":"가나"}');
  r.write(b.subarray(0, 7)); // 「가」(3바이트)의 중간
  await tick();
  r.end(b.subarray(7));
  assert.deepEqual(await p, { a: '가나' });
  // 상한은 글자 수 그대로 — 한글이라고 1/3 로 줄지 않는다
  const k = fakeReq(), q = readBody(k, 1000);
  k.end(JSON.stringify({ a: '가'.repeat(900) }));
  assert.equal((await q).a.length, 900);
});

test('readBody: 정상 JSON · 형식 오류 400 · 상한을 넘으면 413 한 번(그 뒤 본문은 쌓지 않음)', async () => {
  let r = fakeReq();
  let p = readBody(r);
  r.end('{"a":1}');
  assert.deepEqual(await p, { a: 1 });
  r = fakeReq();
  p = readBody(r);
  r.end('{"a":');
  await assert.rejects(p, (e) => e.status === 400);
  r = fakeReq();
  p = readBody(r, 1000);
  r.write('x'.repeat(600));
  r.write('x'.repeat(600)); // 여기서 넘침
  r.write('x'.repeat(600));
  r.end();
  await assert.rejects(p, (e) => e.status === 413 && /너무 커요/.test(e.message));
});

test('readBody: 본문 중간에 끊기면(aborted · close · error) 바로 거절 — Promise 가 남지 않는다', async () => {
  for (const cut of [(r) => r.emit('aborted'), (r) => r.destroy(), (r) => r.destroy(new Error('ECONNRESET'))]) {
    const r = fakeReq();
    const p = readBody(r);
    r.write('{"a":');
    cut(r);
    const settled = await Promise.race([p.then(() => 'ok', (e) => e.status), new Promise((res) => setTimeout(() => res('남음'), 500))]);
    assert.equal(settled, 499);
  }
});

test('saveUpload: 정상이면 600 파일 하나(.part 없음), 끊기거나 넘치면 아무것도 남지 않음', async () => {
  const dir = tmpDir('ad-up-');
  let r = fakeReq();
  let p = saveUpload(r, '../보고서 v1.png', { dir, max: 1000 });
  r.end(Buffer.alloc(300, 1));
  const saved = await p;
  assert.equal(saved.size, 300);
  assert.match(path.basename(saved.path), /^[0-9a-f]{6}-보고서_v1\.png$/);
  assert.equal(fs.statSync(saved.path).mode & 0o777, 0o600);
  assert.deepEqual(files(dir).length, 1);

  r = fakeReq();
  p = saveUpload(r, 'cut.bin', { dir, max: 1000 });
  r.write(Buffer.alloc(200, 1));
  await tick();
  r.emit('aborted');
  await assert.rejects(p, (e) => e.status === 499);
  r = fakeReq();
  p = saveUpload(r, 'big.bin', { dir, max: 1000 });
  r.write(Buffer.alloc(800, 1));
  r.write(Buffer.alloc(800, 1));
  await assert.rejects(p, (e) => e.status === 413);
  await tick();
  assert.deepEqual(files(dir).length, 1); // 처음 것 하나만 — .part 도 없음
});

test('saveUpload: 디스크 오류는 413 이 아니라 500', async () => {
  const notDir = path.join(tmpDir('ad-up-'), 'file');
  fs.writeFileSync(notDir, 'x'); // 폴더 자리에 파일 → 날짜 폴더를 못 만듦
  const r = fakeReq();
  await assert.rejects(saveUpload(r, 'a.png', { dir: notDir, max: 1000 }), (e) => e.status === 500);
});

test('복구 잠금: 동시에 두 번이면 하나는 busy, 끝나거나 실패하면 풀림', async () => {
  const lock = createLock();
  let release;
  const first = lock.run(() => new Promise((r) => (release = r)));
  assert.equal(lock.busy, true);
  assert.deepEqual(await lock.run(async () => 'second'), { busy: true });
  release('done');
  assert.deepEqual(await first, { busy: false, value: 'done' });
  await assert.rejects(lock.run(async () => { throw new Error('x'); }));
  assert.equal(lock.busy, false);
  assert.deepEqual(await lock.run(async () => 3), { busy: false, value: 3 });
});

test('재시동 배너 복구도 방금 띄운 ID 는 뺀다(launchedIds)', () => {
  const r = createRecent({ file: path.join(tmpDir('ad-rc-'), 'r.json') });
  r.noteLaunched('00000000-0000-4000-8000-000000000001', { title: 'a', tmuxSession: 't' });
  assert.deepEqual([...r.launchedIds()], ['00000000-0000-4000-8000-000000000001']);
});

test('saveUpload: 파일이 열리기도 전에 끊겨도 .part 가 남지 않는다(여러 번)', async () => {
  const dir = tmpDir('ad-up-');
  for (let i = 0; i < 30; i++) {
    const r = fakeReq();
    const p = saveUpload(r, `early-${i}.bin`, { dir, max: 1000 });
    r.emit('aborted'); // 바로 끊김 — 쓰기 파일은 아직 여는 중
    await assert.rejects(p, (e) => e.status === 499);
  }
  assert.deepEqual(files(dir), []);
});

// drainRest: 413 뒤 남은 본문을 읽어 버리고 다 오면 소켓을 정상 종료, 상한(크기 · 시간)을 넘으면 그때 끊는다
function drainReq() {
  const r = new EventEmitter();
  r.calls = [];
  r.resume = () => r.calls.push('resume');
  r.destroy = () => r.calls.push('destroy');
  r.socket = { end: () => r.calls.push('end') };
  return r;
}
test('drainRest: 다 받으면 end(끊지 않음), 크기 상한을 넘으면 destroy, 시간 상한도', async () => {
  const a = drainReq();
  drainRest(a, { maxBytes: 100, ms: 1000 });
  a.emit('data', Buffer.alloc(60));
  a.emit('end');
  assert.deepEqual(a.calls, ['resume', 'end']);
  const b = drainReq();
  drainRest(b, { maxBytes: 100, ms: 1000 });
  b.emit('data', Buffer.alloc(60));
  b.emit('data', Buffer.alloc(60));
  assert.deepEqual(b.calls, ['resume', 'destroy']);
  const c = drainReq();
  drainRest(c, { maxBytes: 100, ms: 30 });
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(c.calls, ['resume', 'destroy']);
  const d = drainReq();
  d.complete = true; // 이미 다 받은 요청은 바로 정상 종료
  drainRest(d);
  assert.deepEqual(d.calls, ['end']);
});

test('jsonBody · bodyFail: 정상은 값, 형식 오류 400 · 너무 큼 413 은 그 문장, 끊김(499)은 응답 없이 소켓만, 낯선 오류는 500 고정 문장', async () => {
  const fakeRes = () => {
    const r = { code: null, body: null, destroyed: false, headersSent: false };
    r.writeHead = (c) => { r.code = c; r.headersSent = true; return r; };
    r.end = (b, cb) => { r.body = b; cb?.(); return r; };
    r.destroy = () => (r.destroyed = true);
    return r;
  };
  const reqOf = (raw) => { const q = new PassThrough(); q.end(raw); return q; };
  const ok = fakeRes();
  assert.deepEqual(await jsonBody(reqOf('{"a":1}'), ok), { a: 1 });
  assert.equal(ok.code, null);
  const bad = fakeRes();
  assert.equal(await jsonBody(reqOf('{'), bad), undefined);
  assert.deepEqual([bad.code, bad.body], [400, '요청 형식이 잘못됐어요']);
  const big = fakeRes();
  assert.equal(await jsonBody(reqOf('x'.repeat(100_001)), big), undefined);
  assert.deepEqual([big.code, big.body], [413, '요청이 너무 커요']);
  const cut = fakeRes();
  bodyFail(new PassThrough(), cut, Object.assign(new Error('요청이 끊겼어요'), { status: 499 }));
  assert.deepEqual([cut.code, cut.destroyed], [null, true]);
  const disk = fakeRes();
  const err = console.error; console.error = () => {};
  try { bodyFail(new PassThrough(), disk, new Error('EIO: /Users/me/비밀 경로')); } finally { console.error = err; }
  assert.deepEqual([disk.code, disk.body], [500, '요청을 처리하지 못했어요']); // 시스템 오류 문구 · 경로는 보내지 않는다
});
