// 시험용으로 켜기(DASHBOARD_TRY=1): 쓰던 대시보드(~/.agent-dashboard · ~/.claude/settings.json)를 그대로 둔 채 나란히 뜨는지.
// 켤 때의 자동 정리가 손댈 만한 것(넓은 권한 · 옛 첨부 · 옛 공유 표식 · 옛 상태줄 등록)을 「쓰던 쪽」에 일부러 깔아 두고, 켜고 쓰고 끈 뒤 앞뒤를 견준다
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startServer } from './_helpers/server.mjs';
import { createLiveHome } from './_helpers/live-home.mjs';
import { loginHeaders, request, firstEvent } from './_helpers/http.mjs';
import { until } from './_helpers/until.mjs';
import { withPort, openWhere, markIndex } from '../lib/launch.mjs';

const PORT = 4687;
const ID = crypto.randomUUID(), OLD = crypto.randomUUID(), PW = 'trial-pass-1';
const old = Date.now() - 40 * 86400_000;
const home = createLiveHome({
  port: PORT,
  sessions: ({ CWD }) => [{ id: ID, pid: process.pid, status: 'idle', pane: '%1', tmuxSession: 'sess-a', cwd: CWD }],
  recent: ({ CWD }) => [{ id: OLD, title: '옛 세션', named: false, cwd: CWD, tmuxSession: 'old-a', model: null, lastSeen: Date.now() - 3600_000, closedAt: null }],
  restore: ({ CWD }) => [{ id: OLD, title: '옛 세션', cwd: CWD, tmuxSession: 'old-a' }],
  settings: `${JSON.stringify({ model: 'opus', statusLine: { type: 'command', command: '"/usr/bin/node" "/old/agent-dashboard/bin/statusline.mjs"' } }, null, 2)}\n`,
});
const MAIN = path.join(home.HOME, '.agent-dashboard'), TRY = path.join(home.HOME, '.agent-dashboard-try');
const SETTINGS = path.join(home.HOME, '.claude', 'settings.json');

function put(rel, text, mode = 0o600) {
  const f = path.join(MAIN, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  fs.chmodSync(f, mode);
  fs.utimesSync(f, old / 1000, old / 1000);
}
// 파일 · 폴더마다 권한 · 바뀐 시각 · 내용. 잠금 파일만 뺀다(시험용도 같은 잠금을 쓴다) — 폴더의 시각은 그 파일이 생기면 바뀌니 파일만 본다
function snap() {
  const out = { [SETTINGS]: [fs.statSync(SETTINGS).mtimeMs, fs.readFileSync(SETTINGS, 'utf8')] };
  for (const rel of ['', ...fs.readdirSync(MAIN, { recursive: true })]) {
    if (rel === 'lock.json') continue;
    const f = path.join(MAIN, rel), st = fs.lstatSync(f);
    out[rel] = st.isFile() ? [st.mode, st.mtimeMs, fs.readFileSync(f, 'utf8')] : [st.mode];
  }
  return out;
}

const env = home.env({ DASHBOARD_TRY: '1', DASHBOARD_FAKE_MAC: '1' });
delete env.DASHBOARD_TOKEN_FILE; // 토큰도 평소 자리 규칙대로 만들게
const start = (e) => startServer({ env: e, name: '시험용 서버', ready: (s) => /login\?t=/.test(s.log()) });
const MAIN_TOKEN = crypto.randomBytes(24).toString('hex');
let srv, H, was;

before(async () => {
  put('token', MAIN_TOKEN);
  put('notify.json', JSON.stringify({ mac: true, sound: 'Glass' }), 0o644);
  put('uploads/2026-01-01/a.png', 'x', 0o644);
  put('limits/2020-01-01.jsonl', '{}\n');
  put(`status/${OLD}.json`, JSON.stringify({ session_id: OLD, savedAt: old }));
  put(`status/${ID}.json`, JSON.stringify({ session_id: ID, savedAt: Date.now(), rate_limits: { five_hour: { used_percentage: 37 } } }));
  put('share-tunnel-999999-999998.json', JSON.stringify({ pid: 999998, cmd: 'x' }));
  for (let i = 1; i <= 7; i++) put(`settings.backup.${i}.json`, '{}');
  const log = path.join(home.HOME, '.claude', 'projects', '-old', `${OLD}.jsonl`); // 오래된 세션 목록은 기록이 남은 것만
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, `${JSON.stringify({ type: 'user', sessionId: OLD, message: { role: 'user', content: 'x' } })}\n`);
  fs.chmodSync(MAIN, 0o755);
  was = snap();
  srv = await start(env);
  H = { ...await loginHeaders(PORT, fs.readFileSync(path.join(TRY, 'token'), 'utf8').trim()), 'content-type': 'application/json' };
  await until(async () => (await firstEvent(PORT, H)).sessions?.some((s) => s.tmux), 15000, 100);
});
after(() => srv?.stop());
const post = (p, body) => request(PORT, p, { method: 'POST', headers: H, body: JSON.stringify(body) });

test('자기 파일은 ~/.agent-dashboard-try(700)에, 토큰은 새로 만든 600 — 쓰던 토큰과 다르고 섞이지 않는다', async () => {
  assert.equal(fs.statSync(TRY).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(TRY, 'token')).mode & 0o777, 0o600);
  assert.notEqual(fs.readFileSync(path.join(TRY, 'token'), 'utf8').trim(), MAIN_TOKEN);
  await assert.rejects(loginHeaders(PORT, MAIN_TOKEN), /403/); // 쓰던 쪽 토큰의 로그인 링크는 안 통한다
  assert.match(H.cookie, new RegExp(`^ad_session_${PORT}=`)); // 쿠키 이름에 포트 — 같은 localhost 라도 4545 것과 겹치지 않는다
});

test('보안 검사는 그대로: 로그인 · Host · Origin · 요청 머리글이 없으면 403', async () => {
  const body = '{}';
  assert.equal((await request(PORT, '/api/perf')).status, 403);
  assert.equal((await request(PORT, '/', { headers: { host: `evil.example:${PORT}` } })).status, 403);
  assert.equal((await request(PORT, '/api/notify', { method: 'POST', headers: { ...H, origin: 'http://evil.example' }, body })).status, 403);
  assert.equal((await request(PORT, '/api/notify', { method: 'POST', headers: { cookie: H.cookie }, body })).status, 403);
  assert.equal((await request(PORT, '/api/perf', { headers: H })).status, 200);
});

test('쓰는 동안: 한도는 읽기만 · 상태줄 켜기/끄기는 409 · macOS 알림 없음 · 복구 목록 없음 · 잠금은 쓰던 lock.json', async () => {
  const st = await firstEvent(PORT, H);
  assert.equal(st.usage.fiveHour.percent, 37);
  assert.deepEqual(st.restore, []);
  for (const c of ['usage-on', 'usage-off']) assert.equal((await post(`/api/cmd/${c}`, {})).status, 409, c);
  assert.equal(JSON.parse((await post('/api/notify', { mac: true })).text).supported, false);
  assert.equal(JSON.parse((await post('/api/notify/test', {})).text).sent, false);
  assert.ok(!home.fakeLog().some((x) => x.cmd === 'osascript'));
  assert.equal((await post('/api/lock/add', { key: `claude:${ID}`, password: PW, confirm: PW })).status, 200);
  assert.ok(fs.existsSync(path.join(MAIN, 'lock.json')) && !fs.existsSync(path.join(TRY, 'lock.json')));
  const html = (await request(PORT, '/', { headers: H })).text;
  assert.match(html, /^<html lang="ko" data-try data-login="ok" data-open-cmd="PORT=4687 DASHBOARD_TRY=1 node /m);
});

test('오래된 세션: 쓰던 쪽 목록이 이어져 보이고, 다시 쓰는 곳은 시험용 폴더', async () => {
  const list = JSON.parse((await request(PORT, '/api/recent/list', { headers: H })).text);
  assert.deepEqual(list.map((e) => [e.id, e.title]), [[OLD, '옛 세션']]);
  await until(() => fs.existsSync(path.join(TRY, 'recent.json')), 8000, 100);
});

test('켜고 쓰고 끈 뒤: 쓰던 폴더(잠금 파일 빼고) · ~/.claude/settings.json 이 권한 · 시각 · 내용까지 그대로', async () => {
  await srv.stop();
  assert.deepEqual(snap(), was);
  // 이 비교가 정말 잡는지: 같은 홈에서 평소처럼 켜면 달라진다(권한 정리 · 옛 첨부 · 공유 표식 · 상태줄 등록)
  const plain = { ...env };
  delete plain.DASHBOARD_TRY;
  const s = await start(plain);
  await until(() => !fs.existsSync(path.join(MAIN, 'share-tunnel-999999-999998.json')) && !fs.existsSync(path.join(MAIN, 'uploads/2026-01-01')), 5000, 50);
  await s.stop();
  const now = snap();
  for (const k of ['', 'notify.json', 'uploads/2026-01-01/a.png', 'share-tunnel-999999-999998.json', 'settings.backup.1.json', SETTINGS]) assert.notDeepEqual(now[k], was[k], k || MAIN);
});

test('로그인 명령에 변수가 붙고(없으면 쓰던 쪽 토큰을 읽는다), 안내 · 화면 표시는 시험용일 때만', () => {
  const cmd = withPort('node bin/agent-dashboard.mjs open', 4747, true);
  assert.equal(cmd, 'PORT=4747 DASHBOARD_TRY=1 node bin/agent-dashboard.mjs open');
  assert.equal(openWhere(cmd), openWhere('node bin/agent-dashboard.mjs open'));
  assert.doesNotMatch(markIndex('<html lang="ko">', { loggedIn: true, openCmd: cmd }), /data-try/);
});
