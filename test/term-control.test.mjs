// 터미널 창의 tmux 연결(lib/term-control.mjs · term-api.mjs): 글 읽기는 단위로, 나머지는 따로 띄운 진짜 tmux 서버(임시 소켓)의 셸로.
// 사용자의 tmux 서버에는 닿지 않는다. tmux 가 없거나 3.2 보다 낮으면 진짜 tmux 시험은 건너뛴다
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { tmpDir } from './_helpers/tmp.mjs';
import { until, wait } from './_helpers/until.mjs';

// ---------- 진짜 tmux ----------
let ver = 0;
try { ver = Number(execFileSync('tmux', ['-V']).toString().match(/(\d+\.\d+)/)[1]); } catch {}
const skip = ver >= 3.2 ? false : 'tmux 3.2 이상이 없음';
const env = { ...process.env, LANG: 'C', LC_ALL: 'C', TMUX: '/nope,1,0', TMUX_PANE: '%9' }; // launchd 처럼 LANG 없이, tmux 안에서 켠 서버처럼
const SOCK = path.join(tmpDir('adt-'), 's');
process.env.DASHBOARD_TMUX_SOCKETS = SOCK;
const clean = { ...process.env, SHELL: '/bin/sh' }; delete clean.TMUX; delete clean.TMUX_PANE; // sh: 내 셸 설정(zsh)을 읽느라 바쁠 때 창이 몇 초씩 늦게 뜬다
const T = (...a) => execFileSync('tmux', ['-S', SOCK, '-f', '/dev/null', ...a], { env: clean, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
const target = (pane) => `${SOCK}\t${pane}`;
let n = 0;
const session = (cmd, x = 90, y = 20) => T('new-session', '-d', '-P', '-F', '#{pane_id}', '-x', String(x), '-y', String(y), '-s', `t${n += 1}`, cmd);
const alive = (pane) => T('list-panes', '-a', '-F', '#{pane_id}').split('\n').includes(pane);
const sizeOf = (pane) => T('display-message', '-p', '-t', pane, '#{window_width}x#{window_height}');
const clients = () => T('list-clients', '-F', '#{client_pid} #{client_control_mode}').split('\n').filter((l) => l.endsWith(' 1')).map((l) => l.split(' ')[0]);
let keep = null; // 서버가 꺼지지 않게 세션 하나
if (!skip) keep = session('cat');
const servers = []; // 시험이 중간에 실패해도 닫는다 — 안 그러면 끝나지 않고 매달린다
// 시험 하나가 실패해도 그 연결이 남아 다음 시험의 개수까지 틀리지 않게, 매번 닫고 정리를 기다린다(그래도 남으면 끈다 — 이 임시 소켓에 붙은 것만)
afterEach(async () => { for (const v of servers.splice(0)) { v.closeAllConnections(); v.close(); } if (!skip && !await until(() => !clients().length, 2000)) for (const pid of clients()) process.kill(Number(pid)); });
after(() => { for (const v of servers) { v.closeAllConnections?.(); v.close(); } if (!skip) try { T('kill-server'); } catch {} }); // 이 파일이 띄운 임시 소켓의 서버만
// 볼 소켓은 불러올 때 한 번 정해진다(lib/accounts.mjs) — 서버를 띄운 뒤에 부른다
const { openControl, createParser, unescape, snapshot, dropNames } = await import('../lib/term-control.mjs');
const { inLine } = await import('../lib/tmux.mjs');
const { createTermApi, MAX_SESSIONS, MAX_TERMS, MAX_VIEWERS } = await import('../lib/term-api.mjs');

test('control mode 글 읽기: 8진수 풀기 · 조각난 줄 · 우리 답만 · 답 안의 가짜 %end 는 글', () => {
  assert.equal(unescape('a\\033[1m\\134\\015\\012').toString(), 'a\x1b[1m\\\r\n');
  assert.equal(unescape(Buffer.from('한').toString('latin1')).toString(), '한');
  const got = [];
  const parse = createParser({ output: (p, b) => got.push([p, b.toString()]), block: (l, bad) => got.push([l, bad]), event: (n, r) => got.push([n, ...r]) });
  const text = '%begin 1 2 0\nnot mine\n%end 1 2 0\n%output %3 a b\\015\n%begin 1 5 1\n%end 9 9 1\n%output %3 x\n%end 1 5 1\n%begin 1 6 1\nno\n%error 1 6 1\n%exit\n';
  for (const c of text) parse(Buffer.from(c));
  assert.deepEqual(got, [['%3', 'a b\r'], [['%end 9 9 1', '%output %3 x'], false], [['no'], true], ['%exit']]);
});

const info = (alt) => [`10 2 3 1 ${alt} 0 1 1 1 0 0 0 0 0 0 1 1`];
test('처음 화면: 배경색이 다음 줄로 번지지 않게 끄고 다시 켬 · 전체 화면 앱은 지난 줄 뒤에 다른 화면으로', () => {
  const a = snapshot([info(0), ['\x1b[41mred', 'still\x1b[0m', 'x'], ['\\033[']]);
  assert.deepEqual([a.cols, a.rows, a.alt], [10, 2, false]);
  const t = a.data.toString();
  assert.ok(t.includes('\x1b[41mred\x1b[0m\r\n\x1b[41mstill\x1b[0m\x1b[0m\r\nx'), JSON.stringify(t));
  assert.ok(t.includes('\x1b[2;4H') && t.includes('\x1b[?1003h') && t.includes('\x1b[?1006h') && t.endsWith('\x1b['));
  const b = snapshot([info(1), ['old', 'A', 'B'], ['']]).data.toString();
  assert.ok(b.indexOf('old') < b.indexOf('\x1b[?1049h') && b.indexOf('\x1b[?1049h') < b.indexOf('A\x1b[0m\r\nB'));
});

test('지난 줄의 색: 지금 켜진 것만 다음 줄로 잇는다 — 줄이 많아도 첫 화면이 불어나지 않는다', () => {
  const two = (codes) => snapshot([info(0), [codes, 'next'], ['']]).data.toString().match(/\r\n(.*?)next/s)[1];
  assert.equal(two('\x1b[1m\x1b[32ma\x1b[39m'), '\x1b[1m');
  assert.equal(two('\x1b[1;4;38;5;12m\x1b[48;2;1;2;3ma\x1b[31mb'), '\x1b[1;4;31;48;2;1;2;3m');
  assert.equal(two('\x1b[4:3m\x1b[58:5:9m\x1b[95m\x1b[101ma\x1b[59m'), '\x1b[4:3;95;101m');
  assert.equal(two('\x1b[1;2;3;4;5;7;8;9;53ma\x1b[22;23;24;25;27;28;29;55m'), '');
  assert.equal(two('\x1b[31;42ma\x1b[0;7mb'), '\x1b[7m');
  assert.equal(two('\x1b[31ma\x1b[m'), '');
  const big = snapshot([info(0), Array(2000).fill('\x1b[32mline\x1b[39m ---'), ['']]).data.length;
  assert.ok(big < 2000 * 40, `${big}`);
});

test('창 이름 바꾸기(ESC k 이름 ESC \\)만 걷어낸다: 어디서 잘려 와도 · 잇달아 와도 · 한글 이름도, 다른 신호와 한글은 그대로', () => {
  const run = (...parts) => { const f = dropNames(); return Buffer.concat(parts.map((p) => f(Buffer.from(p)))).toString(); };
  const name = (s) => `\x1bk${s}\x1b\\`;
  for (const [src, want] of [
    [`${name('cd')}DONE`, 'DONE'],
    [`가${name('ls')}${name('한글 이름')}나`, '가나'],
    [`\x1b]2;제목\x1b\\${name('')}\x1b[31mk빨강\x1b[0m\x1b(Bk`, '\x1b]2;제목\x1b\\\x1b[31mk빨강\x1b[0m\x1b(Bk'],
    ['\x1bkcd\x1b[1m굵게', '\x1b[1m굵게'], // 끝 표시 없이 다른 신호가 오면 그 신호부터 살린다
    ['\x1b\x1bkcd\x1b\\끝', '\x1b끝'],
    ['\x1bkcd\r\n다음 줄', '\r\n다음 줄'],
    ['\x1bkcd\x18다음', '다음'],
  ]) {
    const b = Buffer.from(src);
    assert.equal(run(b), want);
    for (let i = 0; i <= b.length; i += 1) assert.equal(run(b.subarray(0, i), b.subarray(i)), want, `${JSON.stringify(src)} 를 ${i} 에서 자름`);
    assert.equal(run(...[...b].map((x) => [x])), want, '한 바이트씩');
  }
  const long = run(`\x1bk${'가'.repeat(5000)}끝`); // 끝이 없으면 한도에서 그만둔다
  assert.ok(long.endsWith('가끝') && long.length > 4600 && !long.includes('\ufffd'));
});

const textOf = (msgs) => Buffer.concat(msgs.filter((m) => m.d).map((m) => Buffer.from(m.d, 'base64'))).toString();

test('붙는 순간 쏟아지는 출력: 처음 화면과 그 뒤 출력 사이에 빠진 줄도 겹친 줄도 없다', { skip }, async () => {
  for (let round = 0; round < 6; round += 1) {
    const pane = session('i=0; while [ $i -lt 6000 ]; do i=$((i+1)); echo N$i.; done; cat', 90, 20);
    await wait(round * 7); // 쏟아지는 중 서로 다른 때에 붙는다
    const msgs = [];
    const ctl = await openControl({ target: target(pane), env });
    ctl.add((m) => msgs.push(m));
    assert.ok(await until(() => textOf(msgs).includes('N6000.'), 20000));
    // 처음 화면이 줄 중간에서 끝나면 그 자리에 모드 제어 문자가 낀다(N10 … 27.) — 화면에는 이어져 보이니 빼고 센다
    const nums = [...textOf(msgs).replace(/\x1b(\[[\d;?]*[A-Za-z]|[>=]|\)0)/g, '').matchAll(/N(\d+)\./g)].map((m) => Number(m[1]));
    for (let i = 1; i < nums.length; i += 1) assert.equal(nums[i], nums[i - 1] + 1, `${round}: ${nums[i - 1]} 다음 ${nums[i]}`);
    await ctl.close();
    assert.ok(alive(pane));
  }
});

test('zsh 꾸밈의 창 이름이 화면에 찍히지 않는다 · 이름을 보내는 도중에 열어도', { skip }, async () => {
  const pane = session(`stty -echo; printf 'A\\033k이름'; read x; printf '중간\\033\\\\B\\033kcd\\033\\\\C'; exec cat`);
  await until(() => T('capture-pane', '-p', '-t', pane).startsWith('A'));
  const c = await openControl({ target: target(pane), env });
  const got = [];
  c.add((m) => got.push(m));
  await until(() => got.length);
  c.keys('\r');
  await until(() => textOf(got).includes('C'));
  assert.doesNotMatch(textOf(got), /이름|중간|cd|\x1bk/);
  assert.match(textOf(got), /A[^]*B[^]*C/);
  await c.close();
});

test('입력은 글자 그대로: 따옴표 · 세미콜론 · 줄바꿈 · 한글 · tmux 명령처럼 생긴 글 — 명령으로 새지 않는다', { skip }, async () => {
  const out = path.join(tmpDir('adt-'), 'typed');
  const pane = session(`stty raw -echo; echo ready; exec cat > ${out}`);
  await until(() => T('capture-pane', '-p', '-t', pane).includes('ready'));
  const ctl = await openControl({ target: target(pane), env });
  const evil = `a;b "c" 'd' \\ $HOME #{pid} ~\nkill-server\n; kill-session -t ${pane}\r\n한글 ✅ \x1b[A\x03\t`;
  ctl.keys(evil);
  const long = '가나다'.repeat(2000); // 여러 줄로 나뉘어도 글자가 안 깨진다
  ctl.keys(long);
  const want = evil + long;
  assert.ok(await until(() => fs.readFileSync(out, 'utf8').length >= want.length));
  assert.equal(fs.readFileSync(out, 'utf8'), want);
  assert.ok(alive(keep) && alive(pane));
  await ctl.close();
});

test('크기: 혼자면 창을 맞추고 모두에게 새 화면, 닫으면 열기 전 크기로 · 나뉜 창은 건드리지 않음 · 세션은 그대로', { skip }, async () => {
  const pane = session('cat', 111, 33);
  const msgs = [];
  const ctl = await openControl({ target: target(pane), env });
  ctl.add((m) => msgs.push(m));
  ctl.size(70, 15);
  assert.ok(await until(() => msgs.some((m) => m.t === 'snap' && m.cols === 70 && m.rows === 15)));
  await ctl.close();
  assert.equal(sizeOf(pane), '111x33');
  assert.ok(alive(pane) && !clients().length);
  T('split-window', '-t', pane, 'cat');
  const split = await openControl({ target: target(pane), env });
  split.size(70, 15);
  await split.settle();
  assert.equal(sizeOf(pane), '111x33');
  await split.close();
});

// 진짜 터미널: 시험 서버의 다른 세션 안에서 tmux 로 붙는다(pty 를 만드는 패키지 없이)
const sessionId = (pane) => T('display-message', '-p', '-t', pane, '#{session_id}');
const look = (pane, x = 100, y = 30) => session(`env -u TMUX tmux -S ${SOCK} attach -t '${sessionId(pane)}'`, x, y);
const flags = (pane) => T('list-clients', '-t', pane, '-F', '#{client_flags}').split('\n').filter((l) => l.includes('control-mode')).map((l) => l.includes('ignore-size'));
const sees = (pane, size) => until(() => sizeOf(pane) === size);

test('크기 · 진짜 터미널: 다른 세션에 붙어 있으면 청한 크기 그대로, 같은 세션이면 한순간도 줄지 않고 그쪽 크기 — 나가면 내 크기', { skip }, async () => {
  const one = session('cat', 111, 33), two = session('cat', 111, 33), msgs = [];
  const a = await openControl({ target: target(one), env }), b = await openControl({ target: target(two), env });
  await a.size(70, 15); a.add((m) => msgs.push(m));
  let real = look(one);
  assert.ok(await sees(one, '100x29')); // 한 줄은 그 터미널의 상태줄
  await b.size(80, 16);
  assert.equal(sizeOf(two), '80x16');
  T('resize-window', '-t', real, '-x', '104', '-y', '32');
  assert.ok(await sees(one, '104x31'));
  await a.size(60, 12); await b.size(82, 17);
  assert.deepEqual([sizeOf(one), sizeOf(two)], ['104x31', '82x17']);
  await wait(100);
  const cols = msgs.filter((m) => m.t === 'snap').map((m) => m.cols);
  assert.ok(cols.slice(1).every((v, i) => v >= cols[i]), `${cols}`);
  T('kill-pane', '-t', real);
  assert.ok(await sees(one, '60x12'));
  real = look(one);
  assert.ok(await sees(one, '100x29'));
  await a.close(); await b.close();
  assert.deepEqual([sizeOf(one), sizeOf(two)], ['100x29', '111x33']);
  T('kill-pane', '-t', real);
  assert.ok(alive(one) && alive(two));
});

test('크기 · 표시 없는 control 연결(iTerm2 의 tmux 연동)도 진짜 화면: 그 세션 · 묶인 세션은 줄이지 않는다', { skip }, async () => {
  const pane = session('cat', 111, 33), id = sessionId(pane);
  const twin = T('new-session', '-d', '-P', '-F', '#{session_id}', '-t', id);
  T('set-option', '-w', '-t', pane, 'window-size', 'smallest'); // 우리 크기를 세면 바로 줄어드는 설정
  for (const at of [id, twin]) {
    const ctl = await openControl({ target: target(pane), env }); // 먼저 붙어 있어도 뒤에 온 진짜 화면을 따른다
    await ctl.size(70, 15);
    assert.equal(sizeOf(pane), '70x15');
    const it = spawn('tmux', ['-S', SOCK, '-C', 'attach', '-t', at], { env: clean, stdio: ['pipe', 'ignore', 'ignore'] });
    it.stdin.write('refresh-client -C 120x40\n');
    assert.ok(await sees(pane, '120x40'));
    await ctl.size(60, 12);
    assert.equal(sizeOf(pane), '120x40');
    it.stdin.end();
    assert.ok(await sees(pane, '60x12'));
    await ctl.close();
  }
  T('kill-session', '-t', twin);
});

test('크기 · 대시보드 둘이 같은 세션을 같이 열면 먼저 붙은 하나만 정한다 — 소식이 와도 뒤집히지 않고, 나가면 다음 것이 넘겨받는다', { skip }, async () => {
  const pane = session('cat', 111, 33), other = session('cat'), msgs = [];
  const a = await openControl({ target: target(pane), env }), b = await openControl({ target: target(pane), env });
  await Promise.all([a.size(70, 15), b.size(90, 25)]);
  b.add((m) => msgs.push(m));
  for (let i = 0; i < 3; i += 1) {
    assert.deepEqual([flags(pane), sizeOf(pane)], [[false, true], '70x15']);
    const c = await openControl({ target: target(other), env });
    await c.close(); await wait(50);
  }
  await a.close();
  assert.ok(await sees(pane, '90x25'));
  assert.ok(await until(() => msgs.at(-1).cols === 90));
  assert.deepEqual(flags(pane), [false]);
  await b.close();
});

test('크기 · 누가 붙어 있는지 못 읽으면 ignore-size 를 둔다 · 소식이 몰려도 한 번만 묻는다', { skip }, async () => {
  const pane = session('cat', 111, 33), other = session('cat'), write = net.Socket.prototype.write;
  const ctl = await openControl({ target: target(pane), env });
  let asks = 0, broken = true;
  net.Socket.prototype.write = function (d, ...rest) {
    const ask = typeof d === 'string' && d.startsWith('list-clients');
    if (ask) asks += 1;
    return write.call(this, ask && broken ? 'list-clients -t nope\n' : d, ...rest);
  };
  try {
    await ctl.size(70, 15);
    assert.deepEqual(flags(pane), [true]);
    broken = false;
    await ctl.size(70, 15);
    assert.deepEqual(flags(pane), [false]);
    asks = 0;
    let go;
    const held = inLine(target(pane), () => new Promise((r) => { go = r; }));
    for (let i = 0; i < 5; i += 1) await (await openControl({ target: target(other), env })).close();
    await wait(100); // 마지막 소식까지 받은 뒤에
    go(); await held; await wait(200);
    assert.equal(asks, 1);
  } finally { net.Socket.prototype.write = write; }
  await ctl.close();
});

test('배치 소식: 다른 세션의 크기가 바뀔 때 온 것은 넘기고, 내 창이 정말 바뀐 것(나누기 · 크기)은 새 화면 — 나중에 붙은 탭이 먼저 보던 탭의 것을 가리지 않는다', { skip }, async () => {
  const one = session('cat', 111, 33), two = session('cat', 111, 33), msgs = [], late = [];
  const a = await openControl({ target: target(one), env }), b = await openControl({ target: target(two), env });
  const snaps = (v) => v.filter((m) => m.t === 'snap').map((m) => `${m.cols}x${m.rows}`);
  await a.size(70, 15); a.add((m) => msgs.push(m)); b.add(() => {});
  assert.ok(await until(() => snaps(msgs).length));
  for (const cols of [60, 61, 62, 62]) await b.size(cols, 12);
  await a.size(70, 15); // 초점이 돌아올 때 보내는 같은 크기
  await wait(200);
  assert.deepEqual(snaps(msgs), ['70x15']);
  // 크기는 바뀌었는데 그 소식은 아직인 틈에 새 탭이 붙는다 — 크기 명령 바로 뒤에
  const write = net.Socket.prototype.write;
  net.Socket.prototype.write = function (d, ...rest) {
    const sent = write.call(this, d, ...rest);
    if (String(d).includes('-C 80x16')) { net.Socket.prototype.write = write; a.add((m) => late.push(m)); }
    return sent;
  };
  try { await a.size(80, 16); } finally { net.Socket.prototype.write = write; }
  assert.ok(await until(() => snaps(msgs).at(-1) === '80x16' && snaps(late).at(-1) === '80x16'));
  const n = snaps(msgs).length;
  T('split-window', '-t', one, 'cat');
  assert.ok(await until(() => snaps(msgs).length > n && snaps(late).at(-1) !== '80x16'));
  await a.close(); await b.close();
  assert.ok(alive(one) && alive(two));
});

test('전체 화면 앱이 끝나면 그 아래 원래 화면을 다시 받는다 · 세션이 끝나면 onEnd', { skip }, async () => {
  const pane = session("echo UNDER; printf '\\033[?1049hFULL'; read x; printf '\\033[?1049l'; read y");
  await until(() => T('capture-pane', '-p', '-t', pane).includes('FULL'));
  const msgs = [];
  let ended = 0;
  const ctl = await openControl({ target: target(pane), env, onEnd: () => { ended += 1; } });
  ctl.add((m) => msgs.push(m));
  await until(() => msgs.length);
  assert.ok(textOf(msgs).includes('\x1b[?1049h') && !textOf(msgs).includes('UNDER'));
  ctl.keys('\r');
  assert.ok(await until(() => msgs.filter((m) => m.t === 'snap').length === 2));
  assert.ok(textOf(msgs.filter((m) => m.t === 'snap').slice(1)).includes('UNDER'));
  ctl.keys('\r');
  assert.ok(await until(() => ended === 1));
  await ctl.close();
  assert.equal(ended, 1);
});

test('아무도 안 붙으면 세션을 없애는 tmux 설정이면 붙지 않는다', { skip }, async () => {
  const pane = session('cat');
  T('set-option', '-t', pane, 'destroy-unattached', 'on');
  if (!alive(pane)) return; // 켜는 순간 사라지는 판도 있다
  await assert.rejects(openControl({ target: target(pane), env }), (e) => e.refuse === true);
});

// ---------- 입구: 진짜 http 로 ----------
async function serve(sessions, extra = {}) {
  const gate = { login: true, locked: false };
  const api = createTermApi({ findSession: (k) => sessions[k] ?? null, loggedIn: () => gate.login, loginOf: (q) => q.headers['x-login'], deniedFor: () => () => gate.locked, checkMs: 50, open: (o) => openControl({ ...o, env }), ...extra });
  const srv = http.createServer((q, r) => (q.url === '/events' ? (r.writeHead(200), api.link(q, r)) : api.route(q, r, new URL(q.url, 'http://x'))));
  servers.push(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  // 상태 연결 하나(브라우저의 탭 하나): 받은 번호 · 터미널 글
  const link = (login = 'A') => new Promise((resolve, reject) => {
    const q = http.get({ port, host: '127.0.0.1', path: '/events', headers: { 'x-login': login } }, (res) => {
      const v = { login, msgs: [], closed: false, res, cut: () => q.destroy() };
      let rest = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        const l = (rest + d).split('\n\n');
        rest = l.pop();
        for (const x of l) {
          const [, ev, data] = x.match(/^event: (\w+)\ndata: (.*)$/s);
          if (ev === 'hello') { v.id = JSON.parse(data).id; resolve(v); } else v.msgs.push(JSON.parse(data));
        }
      });
      res.on('close', () => { v.closed = true; });
      res.on('error', () => {});
    });
    q.on('error', reject);
  });
  const ask = (v, kind, key, body = {}, method = 'POST') => new Promise((resolve, reject) => {
    const q = http.request({ port, host: '127.0.0.1', method, path: `/api/term/${kind}?key=${key}`, headers: { 'x-login': v.login } }, (res) => { let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => resolve({ status: res.statusCode, text })); });
    q.on('error', reject);
    q.end(method === 'POST' ? JSON.stringify(Array.isArray(body) ? body : { id: v.id, ...body }) : undefined);
  });
  const post = async (...a) => (await ask(...a)).status;
  const open = async (key, login) => { const v = await link(login); v.status = await post(v, 'open', key); return v; };
  return { api, gate, port, link, ask, open, post, stop: () => { srv.closeAllConnections?.(); srv.close(); } };
}
const s = (pane) => ({ status: 'idle', tmux: { target: target(pane) } });

test('두 탭이 한 연결을 같이 본다 · 한 탭을 닫아도 다른 탭은 그대로 · 마지막 탭이 닫히면 연결만 정리 · 바로 다시 열어도 크기를 안다', { skip }, async () => {
  const pane = session('cat', 100, 30);
  const w = await serve({ a: s(pane) });
  const [x, y] = await Promise.all([w.open('a'), w.open('a')]);
  await until(() => x.msgs.length && y.msgs.length);
  assert.deepEqual([w.api.count(), clients().length], [1, 1]);
  assert.equal(await w.post(x, 'size', 'a', { cols: 60, rows: 12 }), 200);
  assert.ok(await until(() => [x, y].every((v) => v.msgs.some((m) => m.cols === 60))));
  x.cut();
  await wait(100);
  assert.equal(await w.post(y, 'input', 'a', { d: 'still\r' }), 200);
  assert.ok(await until(() => textOf(y.msgs).includes('still')));
  y.cut(); // 새로고침: 닫자마자 다시
  const z = await w.open('a');
  await until(() => z.msgs.length);
  z.cut();
  assert.ok(await until(() => clients().length === 0 && w.api.count() === 0));
  assert.equal(sizeOf(pane), '100x30');
  assert.ok(alive(pane));
  w.stop();
});

test('빨리 친 키와 붙여넣기의 차례가 섞이지 않는다 · 붙여넣기의 제어 문자는 뺀다', { skip }, async () => {
  const out = path.join(tmpDir('adt-'), 'typed');
  const pane = session(`stty raw -echo; echo ready; exec cat > ${out}`);
  await until(() => T('capture-pane', '-p', '-t', pane).includes('ready'));
  const w = await serve({ a: s(pane) });
  const v = await w.open('a');
  const body = Array.from({ length: 40 }, (_, i) => (i % 5 === 4 ? { d: `[P${i}\x1b\n둘]`, paste: true } : { d: `k${i}.` }));
  // 한 소켓에 이어 보낸다: 도착 차례는 정해져 있고, 서버는 앞 답을 하기 전에 다음 것을 받는다(요청마다 소켓을 열면 바쁠 때 도착 차례부터 섞인다)
  net.connect(w.port, '127.0.0.1').on('error', () => {}).end(body.map((b) => { const d = JSON.stringify({ id: v.id, ...b }); return `POST /api/term/input?key=a HTTP/1.1\r\nHost: x\r\nx-login: A\r\ncontent-length: ${Buffer.byteLength(d)}\r\n\r\n${d}`; }).join(''));
  const want = body.map((b) => (b.paste ? b.d.replace('\x1b', '').replace('\n', '\r') : b.d)).join('');
  assert.ok(await until(() => fs.readFileSync(out, 'utf8').length >= want.length));
  assert.equal(fs.readFileSync(out, 'utf8'), want);
  v.cut();
  await until(() => clients().length === 0);
  w.stop();
});

test('거절: 목록에 없음 · tmux 밖 404, 안 연 세션 409, 틀린 값 400, 너무 큼 413, 너무 많이 열면 429', { skip }, async () => {
  const panes = Array.from({ length: MAX_SESSIONS + 1 }, () => session('cat'));
  const w = await serve({ ...Object.fromEntries(panes.map((p, i) => [`k${i}`, s(p)])), plain: { status: 'idle' }, over: { ...s(panes[0]), status: 'ended' } });
  for (const k of ['none', 'plain', 'over']) assert.equal((await w.open(k)).status, 404, k);
  const v = await w.link();
  assert.equal(await w.post(v, 'input', 'k0', { d: 'x' }), 409);
  const vs = [];
  for (let i = 0; i < MAX_SESSIONS; i += 1) vs.push(await w.open(`k${i}`));
  assert.equal((await w.open(`k${MAX_SESSIONS}`)).status, 429);
  for (let i = 1; i < MAX_VIEWERS; i += 1) vs.push(await w.open('k0'));
  assert.equal((await w.open('k0')).status, 429);
  assert.ok(vs.every((v) => v.status === 200));
  for (const b of [{}, { d: 5 }, { d: '' }]) assert.equal(await w.post(vs[0], 'input', 'k0', b), 400);
  for (const b of [{ cols: 80 }, { cols: '80', rows: 20 }, { cols: 5, rows: 20 }, { cols: 80, rows: 9999 }, { cols: 80.5, rows: 20 }]) assert.equal(await w.post(vs[0], 'size', 'k0', b), 400);
  assert.equal(await w.post(vs[0], 'input', 'k0', { d: '가'.repeat(30000) }), 413);
  assert.equal(await w.post(vs[0], 'input', 'k0', { d: 'x'.repeat(200000) }), 413);
  for (const x of [v, ...vs]) x.cut();
  assert.ok(await until(() => clients().length === 0));
  w.stop();
});

test('보는 도중 잠기거나 로그인이 끝나거나 세션이 끝나면 이유를 보내고 그 터미널만 끝낸다 · 상태 연결과 세션은 그대로', { skip }, async () => {
  const pane = session('cat'), short = session('read x');
  const w = await serve({ a: s(pane), b: s(short) });
  const why = async (v) => { assert.ok(await until(() => v.msgs.at(-1)?.t === 'end')); assert.equal(v.closed, false); const { key, ...end } = v.msgs.at(-1); return end; }; // 상태 연결은 그대로
  let v = await w.open('a');
  w.gate.locked = true;
  assert.deepEqual(await why(v), { t: 'end', why: 'locked' });
  w.gate.locked = false;
  v = await w.open('a');
  w.gate.login = false;
  assert.deepEqual(await why(v), { t: 'end', why: 'login' });
  w.gate.login = true;
  v = await w.open('b');
  await w.post(v, 'input', 'b', { d: '\r' });
  assert.deepEqual(await why(v), { t: 'end', why: 'gone' });
  assert.ok(await until(() => clients().length === 0));
  assert.ok(alive(pane));
  w.stop();
});

test('서버가 갑자기 죽어도(SIGKILL) tmux 연결은 스스로 끝나고 세션은 산다 · 끄기(closeAll)는 크기까지 되돌린다', { skip }, async () => {
  const pane = session('cat', 100, 30);
  const code = `import { openControl } from ${JSON.stringify(new URL('../lib/term-control.mjs', import.meta.url).href)};
    const c = await openControl({ target: ${JSON.stringify(target(pane))} }); c.add(() => {}); c.size(60, 12); await c.settle(); console.log('up'); setInterval(() => {}, 1000);`;
  const kid = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...env, DASHBOARD_TMUX_SOCKETS: SOCK }, stdio: ['ignore', 'pipe', 'inherit'] });
  try { // 확인이 실패해도 자식을 끈다 — 살아 있으면 이 파일이 끝나지 않고 매달린다
    await new Promise((r) => { kid.stdout.once('data', r); kid.once('exit', r); });
    assert.ok(await until(() => clients().length === 1)); // 앞 시험의 연결이 아직 정리되는 중일 수 있다
  } finally { kid.kill('SIGKILL'); }
  assert.ok(await until(() => clients().length === 0));
  assert.ok(alive(pane));
  assert.equal(sizeOf(pane), '60x12'); // 되돌릴 틈이 없다 — 다음에 터미널로 붙으면 그 크기로 돌아온다
  const w = await serve({ a: s(pane) });
  const v = await w.open('a');
  await w.post(v, 'size', 'a', { cols: 50, rows: 10 });
  await until(() => v.msgs.some((m) => m.cols === 50));
  await w.api.closeAll();
  assert.equal(sizeOf(pane), '60x12');
  assert.ok(!v.msgs.some((m) => m.t === 'end')); // 「끝남」이 아니다 — 화면은 서버가 다시 켜지면 다시 붙는다
  assert.equal(clients().length, 0);
  w.stop();
});

test('서버 문구: 영어 판이 있고 실제로 쓰는 글이다', async () => {
  const { EN_TERM } = await import('../lib/i18n-en-term.mjs');
  const src = fs.readFileSync('lib/term-api.mjs', 'utf8');
  for (const k of Object.keys(EN_TERM)) assert.ok(src.includes(`'${k}'`), k);
});

test('첫 화면이 밀림 한도(1MB)보다 커도 보낸다 — 끊으면 다시 붙어도 또 끊긴다', async () => {
  const d = 'x'.repeat(3 * 1024 * 1024);
  const w = await serve({ a: { status: 'idle', tmux: { target: 'x' } } }, { open: async () => ({ add: (send) => { send({ t: 'snap', cols: 1, rows: 1, d }); send({ t: 'out', d: 'y' }); return () => {}; }, close: async () => {} }) });
  const a = await w.open('a');
  assert.ok(await until(() => a.msgs.length === 2, 5000));
  assert.equal(a.msgs[0].d.length, d.length);
  w.stop();
});

// ---------- 상태 연결에 싣기 ----------
const fake = () => { const f = { sends: new Set(), closed: 0, adds: 0 }; f.open = async () => ({ add: (send) => { f.adds += 1; f.sends.add(send); send({ t: 'snap', cols: 1, rows: 1, d: '' }); return () => f.sends.delete(send); }, keys() {}, size() {}, close: async () => { f.closed += 1; } }); return f; };
const S = { status: 'idle', tmux: { target: 'x' } };

test('연결 하나에 터미널 5개 · 서버 전체 10개까지(탭 둘이 서로 다른 세션을 5개씩): 넘친 것만 429, 이미 열린 칸은 그대로 받고 친다', async () => {
  const f = fake(), w = await serve(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, S])), { open: f.open });
  const one = await w.link(), two = await w.link('B'), three = await w.link();
  const heard = async (v, n) => { const from = v.msgs.length; for (const send of f.sends) send({ t: 'out', d: 'eA==' }); await until(() => v.msgs.length === from + n); return v.msgs.slice(from).map((m) => m.key); };
  assert.deepEqual([MAX_TERMS, MAX_SESSIONS], [5, 10]);
  for (let i = 0; i < MAX_TERMS; i += 1) assert.equal(await w.post(one, 'open', `k${i}`), 200);
  assert.equal(await w.post(one, 'open', 'k5'), 429); // 여섯째
  assert.deepEqual(await heard(one, 5), ['k0', 'k1', 'k2', 'k3', 'k4']);
  for (let i = MAX_TERMS; i < MAX_SESSIONS; i += 1) assert.equal(await w.post(two, 'open', `k${i}`), 200);
  assert.equal(await w.post(three, 'open', 'k10'), 429); // 열한째
  assert.deepEqual([await heard(one, 5), await heard(two, 5), w.api.count(), one.closed, two.closed], [['k0', 'k1', 'k2', 'k3', 'k4'], ['k5', 'k6', 'k7', 'k8', 'k9'], 10, false, false]);
  for (const [v, k] of [[one, 'k0'], [one, 'k4'], [two, 'k5'], [two, 'k9']]) assert.equal(await w.post(v, 'input', k, { d: 'x' }), 200);
  assert.equal(await w.post(one, 'close', 'k3'), 200); // 하나 닫으면 그 자리에 연다
  assert.equal(await w.post(one, 'open', 'k10'), 200);
  w.stop();
});

test('5칸이 찬 두 페이지를 기다리지 않고 오가도 429 가 없다 — 닫기가 먼저 나가면 자리가 바로 난다(다른 탭도 5개를 보는 중)', async () => {
  const f = fake(), w = await serve(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`k${i}`, S])), { open: f.open });
  const one = await w.link(), two = await w.link('B'), page = (n) => Array.from({ length: MAX_TERMS }, (_, i) => `k${n * MAX_TERMS + i}`);
  for (const [v, n] of [[one, 0], [two, 2]]) for (const k of page(n)) assert.equal(await w.post(v, 'open', k), 200);
  const sent = [];
  for (let from = 0, n = 0; n < 6; n += 1, from = 1 - from) {
    for (const k of page(from)) sent.push(await w.post(one, 'close', k));
    sent.push(...await Promise.all(page(1 - from).map((k) => w.post(one, 'open', k))));
  }
  assert.deepEqual([sent.length, sent.filter((c) => c !== 200), w.api.count()], [60, [], MAX_SESSIONS]);
  w.stop();
});

test('열 때 크기를 같이 받으면 화면보다 먼저 맞춘다 · 범위 밖이면 400 이고 열지 않는다', async () => {
  const did = [], ctl = { add: (send) => { did.push('add'); send({ t: 'snap', cols: 1, rows: 1, d: '' }); return () => {}; }, size: (...a) => did.push(a), close: async () => {} };
  const w = await serve({ a: S }, { open: async () => ctl }), v = await w.link();
  for (const bad of [{ cols: 5, rows: 20 }, { cols: 80 }, { cols: 80, rows: 201 }, { cols: '80', rows: 20 }]) assert.equal(await w.post(v, 'open', 'a', bad), 400);
  assert.deepEqual([did, w.api.count()], [[], 0]);
  assert.equal(await w.post(v, 'open', 'a', { cols: 80, rows: 20 }), 200);
  assert.deepEqual(did, [[80, 20], 'add']);
  w.stop();
});

test('자리가 모자라면 가려진 탭 것만 모자란 만큼 비운다 — 보이는 탭은 그대로, 비울 것이 없으면 429 · 돌아온 탭은 비워지지 않는다', async () => {
  const f = fake(), w = await serve(Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`k${i}`, S])), { open: f.open });
  const [seen, away, late] = [await w.link(), await w.link('B'), await w.link()], ends = (v) => v.msgs.filter((m) => m.t === 'end').map((m) => [m.key, m.why]);
  for (let i = 0; i < 5; i += 1) { assert.equal(await w.post(seen, 'open', `k${i}`), 200); assert.equal(await w.post(away, 'open', `k${i + 5}`), 200); }
  assert.equal(await w.post(late, 'open', 'k10'), 429);
  assert.equal(await w.post(late, 'away', '', { id: away.id, away: true }), 410); // 남의 번호로는 못 비운다
  assert.equal(await w.post(late, 'open', 'k10'), 429);
  assert.equal(await w.post(away, 'away', '', { away: true }), 200);
  for (const k of ['k10', 'k11']) assert.equal(await w.post(late, 'open', k), 200);
  await until(() => ends(away).length === 2);
  assert.deepEqual([ends(away), ends(seen), w.api.count()], [[['k5', 'away'], ['k6', 'away']], [], 10]);
  assert.equal(await w.post(away, 'away', '', { away: false }), 200);
  assert.equal(await w.post(late, 'open', 'k12'), 429);
  assert.deepEqual([ends(away).length, ends(seen)], [2, []]);
  w.stop();
});

test('한 세션을 보는 탭 4개가 찼을 때도: 가려진 탭의 그 세션만 비운다', async () => {
  const f = fake(), w = await serve({ a: S, b: S }, { open: f.open }), tabs = [];
  for (let i = 0; i < 4; i += 1) { tabs.push(await w.link()); if (i === 1) await w.post(tabs[1], 'open', 'b'); await w.post(tabs[i], 'open', 'a'); }
  await w.post(tabs[1], 'away', '', { away: true });
  assert.equal((await w.open('a')).status, 200);
  await until(() => tabs[1].msgs.some((m) => m.t === 'end'));
  assert.deepEqual(tabs.map((v) => v.msgs.filter((m) => m.t === 'end').map((m) => m.key)), [[], ['a'], [], []]);
  assert.equal((await w.open('a')).status, 429);
  w.stop();
});

test('가려진 탭도 로그인 · 잠금 · 끝을 1초마다 본다', async () => {
  for (const [why, cut] of [['login', (w) => { w.gate.login = false; }], ['locked', (w) => { w.gate.locked = true; }], ['gone', (w, all) => { delete all.a; }]]) {
    const f = fake(), all = { a: S }, w = await serve(all, { open: f.open }), v = await w.open('a');
    await w.post(v, 'away', '', { away: true }); cut(w, all);
    assert.ok(await until(() => v.msgs.at(-1).t === 'end'));
    assert.equal(v.msgs.at(-1).why, why);
    w.stop();
  }
});

test('연결 번호: 다른 로그인 · 끊긴 번호 · 없는 번호는 똑같은 답으로 거절 · 옛 stream 은 없다', async () => {
  const f = fake(), w = await serve({ a: S }, { open: f.open });
  const mine = await w.open('a'), dead = await w.link();
  dead.cut();
  await wait(100);
  const bad = [{ login: 'B', id: mine.id }, { login: 'A', id: dead.id }, { login: 'A', id: 'f'.repeat(32) }, { login: 'A' }, { login: 'A', id: { a: 1 } }];
  const got = [];
  for (const v of bad) for (const [kind, body] of [['open', {}], ['close', {}], ['input', { d: 'x' }], ['size', { cols: 80, rows: 24 }], ['away', { away: true }]]) got.push(await w.ask(v, kind, 'a', body));
  got.push(await w.ask(mine, 'input', 'a', []));
  assert.equal(got[0].status, 410);
  for (const g of got) assert.deepEqual(g, got[0]);
  assert.equal(await w.post(mine, 'input', 'a', { d: 'x' }), 200); // 거절된 close 가 남의 터미널을 닫지 못했다
  assert.match(mine.id, /^[0-9a-f]{32}$/);
  assert.equal((await w.ask(mine, 'stream', 'a', {}, 'GET')).status, 404);
  w.stop();
});

test('터미널 글은 연 연결에만: 다른 탭 · 다른 로그인에는 오지 않고, 다른 탭은 입력도 못 한다', async () => {
  const f = fake(), w = await serve({ a: S, b: S }, { open: f.open });
  const mine = await w.open('a'), tab = await w.link(), other = await w.open('b', 'B');
  for (const send of f.sends) send({ t: 'out', d: 'c2VjcmV0' });
  await until(() => mine.msgs.length === 2 && other.msgs.length === 2);
  await wait(50);
  assert.deepEqual([mine.msgs.map((m) => m.key), tab.msgs, other.msgs.map((m) => m.key)], [['a', 'a'], [], ['b', 'b']]);
  assert.equal(await w.post(tab, 'input', 'a', { d: 'x' }), 409);
  w.stop();
});

test('한 연결에 터미널 여럿 · 하나만 닫기 · 연결이 끊기면 그 연결의 tmux 연결을 모두 정리', async () => {
  const f = fake(), w = await serve({ a: S, b: S, c: S }, { open: f.open });
  const v = await w.link();
  for (const k of ['a', 'b', 'c']) assert.equal(await w.post(v, 'open', k), 200);
  assert.equal(w.api.count(), 3);
  assert.equal(await w.post(v, 'close', 'b'), 200);
  assert.deepEqual([w.api.count(), v.closed], [2, false]);
  v.cut();
  assert.ok(await until(() => w.api.count() === 0 && f.closed === 3));
  assert.equal(f.sends.size, 0);
  w.stop();
});

test('붙는 도중에 연결이 끊겨도 tmux 연결이 남지 않는다', async () => {
  const f = fake();
  let go;
  const w = await serve({ a: S }, { open: async () => { await new Promise((r) => { go = r; }); return f.open(); } });
  const v = await w.link();
  const asked = w.post(v, 'open', 'a');
  await until(() => go);
  v.cut();
  await until(() => w.api.count() === 0);
  go();
  assert.equal(await asked, 409);
  assert.ok(await until(() => f.closed === 1));
  assert.equal(f.adds, 0);
  w.stop();
});

// tmux 3.6 까지는 붙는 도중에 다른 연결이 떨어지거나 창 크기가 바뀌면 서버가 통째로 죽는다(lib/tmux.mjs inLine)
test('붙기 · 끊기 · 크기 바꾸기는 한 번에 하나씩: 다섯을 바꿔 열거나 새로고침해도 겹치지 않는다', async () => {
  let now = 0, most = 0;
  const did = [], step = async (what) => { did.push(what); now += 1; most = Math.max(most, now); await wait(5); now -= 1; };
  const list = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`k${i}`, { status: 'idle', tmux: { target: `%${i}` } }]));
  const w = await serve(list, { open: async ({ target }) => { await step(`+${target}`); return { add: () => () => {}, size: () => step(`=${target}`), close: () => step(`-${target}`) }; } });
  const v = await w.link(), all = (kind, from, body) => Promise.all([0, 1, 2, 3, 4].map((i) => w.post(v, kind, `k${from + i}`, body)));
  assert.deepEqual(await all('open', 0), Array(5).fill(200));
  const sized = all('size', 0, { cols: 80, rows: 24 }), shut = all('close', 0), next = all('open', 5);
  await Promise.all([sized, shut, next]);
  v.cut();
  const again = await w.link();
  await Promise.all([5, 6, 7, 8, 9].map((i) => w.post(again, 'open', `k${i}`)));
  again.cut();
  assert.ok(await until(() => did.filter((x) => x[0] === '-').length === did.filter((x) => x[0] === '+').length));
  assert.equal(most, 1);
  assert.ok(did.some((x) => x[0] === '='));
  w.stop();
});

test('줄 서기: 기다리는 사이 연결이 끊기면 붙지 않는다 · 답 없는 일은 줄을 막지 않는다 · 다른 tmux 서버끼리는 기다리지 않는다', async () => {
  let free;
  const held = inLine('%1', () => new Promise((r) => { free = r; }));
  const f = fake(), w = await serve({ a: S }, { open: async () => { f.opened = true; return f.open(); } });
  const v = await w.link(), asked = w.post(v, 'open', 'a');
  await until(() => w.api.count() === 1);
  v.cut();
  await until(() => w.api.count() === 0);
  assert.equal(await inLine('/다른/소켓\t%1', () => 'other'), 'other');
  free();
  await held;
  assert.equal(await asked, 409);
  assert.equal(f.opened, undefined);
  w.stop();
  inLine('%1', () => new Promise(() => {}), 30);
  await assert.rejects(inLine('%2', () => { throw new Error('실패'); }), /실패/);
  assert.equal(await inLine('%3', () => 'next'), 'next');
});

test('붙었다는 답이 없으면 그 프로세스만 끄고 오류로 끝난다', { skip }, async () => {
  const dir = tmpDir('adt-'), pidFile = path.join(dir, 'pid');
  fs.writeFileSync(path.join(dir, 'tmux'), `#!/bin/sh\necho $$ > ${pidFile}\nexec /bin/sleep 60\n`, { mode: 0o755 });
  const pane = session('cat');
  await assert.rejects(openControl({ target: target(pane), env: { ...env, PATH: dir } }), /붙지 못했/);
  assert.throws(() => process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 0));
  assert.ok(alive(pane));
});

test('탭이 못 따라오면 그 터미널만 쉬고 밀린 것이 빠지면 새 화면부터 — 상태 연결은 끊지 않는다', async () => {
  const f = fake(), w = await serve({ a: S }, { open: f.open });
  const v = await w.open('a');
  await until(() => v.msgs.length === 1);
  v.res.pause();
  const d = 'x'.repeat(256 * 1024);
  let sent = 0;
  assert.ok(await until(() => { for (const send of f.sends) { send({ t: 'out', d }); sent += 1; } return f.sends.size === 0; }));
  assert.ok(sent < 200, `${sent}`);
  v.res.resume();
  assert.ok(await until(() => v.msgs.length === sent + 2));
  assert.deepEqual([v.msgs.at(-1).t, v.closed, f.adds, f.sends.size], ['snap', false, 2, 1]);
  w.stop();
});

// 잠긴 claude 를 풀어 보던 중에 끝나 그 자리가 터미널(term:<번호>)로 바뀌면: 보던 화면은 끊긴다(이어 보지 않는다) · 바뀐 열쇠로 열면 새로 검사받는다
test('터미널 안의 claude 가 끝나 열쇠가 바뀌면 보던 화면이 끝나고, 옛 열쇠로는 입력도 안 된다 · 다시 켜도 잠금은 그 열쇠로 본다', async () => {
  const f = fake(), list = { 'claude:c1': { ...S, term: { id: 't' } } };
  const locked = new Set();
  const w = await serve(list, { open: f.open, deniedFor: () => (x) => locked.has(x.key) });
  const a = await w.open('claude:c1');
  assert.equal(a.status, 200);
  delete list['claude:c1'];
  list['term:t'] = { ...S, key: 'term:t', tool: 'term', term: { id: 't' } };
  locked.add('term:t');
  assert.ok(await until(() => a.msgs.some((m) => m.t === 'end' && m.why === 'gone')));
  assert.equal(await w.post(a, 'input', 'claude:c1', { d: 'x' }), 409);
  locked.clear();
  assert.equal(await w.post(a, 'open', 'term:t'), 200);
  locked.add('term:t');
  assert.ok(await until(() => a.msgs.some((m) => m.key === 'term:t' && m.t === 'end' && m.why === 'locked')));
  w.stop();
});
