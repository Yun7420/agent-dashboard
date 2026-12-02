// lib/share-tunnel.mjs: cloudflared 를 셸 없이 인자 배열로 띄우고, 출력에서 주소를 읽고, 자기가 띄운 자식만 끈다.
// 진짜 cloudflared 대신 가짜 실행 파일(/bin/sh 스크립트 — 받은 인자를 적고 주소 줄을 찍은 뒤 기다림)로 시험한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WATCHDOG } from '../lib/share-watchdog.mjs';
import { spawn } from 'node:child_process';
import { startTunnel, demoTunnel, tunnelArgs, checkEmails, cleanOrphanTunnel, cloudflaredVersion, markFile, URL_RE, EMAIL_MAX } from '../lib/share-tunnel.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const dir = tmpDir('ad-tunnel-');
// 가짜 cloudflared: 인자를 한 줄에 하나씩 args 파일에 적고, (MODE 에 따라) 주소를 찍고 오래 기다린다
function fake(mode = 'url') {
  const f = path.join(dir, `cloudflared-${mode}`);
  const body = {
    url: 'echo "2026-12-02T00:00:00Z INF Requesting new quick Tunnel on trycloudflare.com..." >&2\necho "2026-12-02T00:00:01Z INF |  https://soft-lake-a1b2.trycloudflare.com  |" >&2\n',
    api: 'echo "ERR failed to request quick Tunnel: Post \\"https://api.trycloudflare.com/tunnel\\"" >&2\n',
    silent: '',
    exit: 'echo "ERR boom" >&2\nexit 3\n',
    usage: 'echo "Incorrect Usage. flag provided but not defined: -icmpv4-src" >&2\nfor i in 1 2 3 4 5 6 7 8; do echo "   --help line $i" >&2; done\nexit 0\n', // 0.1.18 사고 모양: 사용법을 길게 찍고 코드 0
    quiet0: 'exit 0\n',
  }[mode];
  fs.writeFileSync(f, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "$0.args"\n${body}exec sleep 30\n`, { mode: 0o700 });
  return f;
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const BASE = ['tunnel', '--no-autoupdate', '--management-diagnostics=false', '--config', '/dev/null', '--url'];
test('인자: 자동 업데이트 · 관리 진단 끔 · 설정 파일 안 읽음(--config /dev/null) · --url http://127.0.0.1:<포트> + 초대 이메일은 「--allowed-mail=<주소>」 한 덩어리씩', () => {
  assert.deepEqual(tunnelArgs(5000), [...BASE, 'http://127.0.0.1:5000']);
  assert.deepEqual(tunnelArgs(5000, ['a@x.com', 'b@y.org']), [...BASE, 'http://127.0.0.1:5000', '--allowed-mail=a@x.com', '--allowed-mail=b@y.org']);
  for (const p of [0, 70000, 1.5, '5000', NaN]) assert.throws(() => tunnelArgs(p), String(p));
});

test('이메일 검사: 엄격한 꼴만 — 옵션 · 공백 · 쉼표 · = · 와일드카드 · 셸 글자는 거절, 겹침 · 대소문자는 정리, 20개까지', () => {
  assert.deepEqual(checkEmails([' A@Example.com ', 'a@example.com', 'b.c+tag@sub.example.co.kr']), { emails: ['a@example.com', 'b.c+tag@sub.example.co.kr'] });
  for (const bad of ['--url=http://evil', '-a@x.com', 'a@x.com --hello-world', 'a@x.com,b@y.com', 'a=b@x.com', '*@x.com', 'a@*.com', 'a@x', 'a@-x.com', '$(id)@x.com', 'a@x.com\n--url', '`id`@x.com', 'a;b@x.com', 'a@x..com', 'a@.x.com', `${'a'.repeat(65)}@x.com`]) {
    assert.ok(checkEmails([bad]).error, bad);
  }
  assert.ok(checkEmails([]).error);
  assert.ok(checkEmails('a@x.com').error); // 목록이 아니면
  assert.ok(checkEmails(Array.from({ length: EMAIL_MAX + 1 }, (_, i) => `u${i}@x.com`)).error);
  assert.equal(checkEmails(Array.from({ length: EMAIL_MAX }, (_, i) => `u${i}@x.com`)).emails.length, EMAIL_MAX);
});

test('주소 읽기: 상자 안 https://<이름>.trycloudflare.com 만 — 오류 줄의 api.trycloudflare.com · 다른 주소는 아님', () => {
  assert.equal('|  https://soft-lake-a1b2.trycloudflare.com  |'.match(URL_RE)[1], 'soft-lake-a1b2.trycloudflare.com');
  for (const l of ['Post "https://api.trycloudflare.com/tunnel"', 'https://www.cloudflare.com/website-terms/', 'https://evil.com/?x=.trycloudflare.com']) assert.equal(l.match(URL_RE), null, l);
});

test('띄우기: 받은 인자 그대로(셸 없음) · 주소가 나오면 끝 · 표식 파일 · stop 은 그 자식만 끄고 표식을 지운다', async () => {
  const bin = fake('url');
  const md = tmpDir('ad-mark-');
  const t = await startTunnel({ bin, port: 4321, emails: ['a@x.com'], markDir: md });
  const mark = markFile(md, process.pid, t.pid);
  assert.equal(t.mark, mark);
  assert.equal(path.basename(mark), `share-tunnel-${process.pid}-${t.pid}.json`); // 자식마다 따로
  assert.equal(t.url, 'https://soft-lake-a1b2.trycloudflare.com');
  assert.equal(t.host, 'soft-lake-a1b2.trycloudflare.com');
  await new Promise((r) => setTimeout(r, 50)); // args 파일이 다 써질 때까지
  assert.deepEqual(fs.readFileSync(`${bin}.args`, 'utf8').trim().split('\n'), tunnelArgs(4321, ['a@x.com']));
  const m = JSON.parse(fs.readFileSync(mark, 'utf8'));
  // 표식: 감시 자식(PID · 명령 줄) + 감시가 fd 3 으로 알린 cloudflared(PID · 명령 줄)
  assert.deepEqual({ ...m, tunnel: { ...m.tunnel, pid: 0 } }, { owner: process.pid, pid: t.pid, cmd: [process.execPath, WATCHDOG, bin, ...tunnelArgs(4321, ['a@x.com'])].join(' '), tunnel: { pid: 0, cmd: [bin, ...tunnelArgs(4321, ['a@x.com'])].join(' ') } });
  const cf = m.tunnel.pid;
  assert.ok(alive(t.pid) && alive(cf) && cf !== t.pid);
  const stopping = t.stop();
  assert.equal(fs.existsSync(mark), false); // 표식은 끄는 즉시(동기) — 신호 훅에서 본체가 바로 끝나도 남지 않게
  await stopping;
  assert.equal(alive(t.pid), false);
  assert.equal(alive(cf), false); // 감시가 cloudflared 도 끄고 끝났다
  assert.equal(fs.existsSync(mark), false);
  assert.ok(alive(process.pid)); // 당연하지만: 자기 자신 · 다른 프로세스는 그대로
});

test('실패 정리: 주소가 시간 안에 안 나옴 · api 오류 줄만 · 먼저 끝남 · 없는 실행 파일 → 거절하고 자식은 남지 않는다', async () => {
  for (const mode of ['silent', 'api']) {
    const md = tmpDir('ad-mark-');
    await assert.rejects(startTunnel({ bin: fake(mode), port: 4321, timeoutMs: 400, markDir: md }), /0\.4초/);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(fs.readdirSync(md), [], mode); // 자식이 끝나 표식도 지워짐
  }
  await assert.rejects(startTunnel({ bin: fake('exit'), port: 4321, timeoutMs: 5000, markDir: tmpDir('ad-mark-') }), /코드 3/);
  await assert.rejects(startTunnel({ bin: path.join(dir, 'no-such-cloudflared'), port: 4321, markDir: tmpDir('ad-mark-') }), /ENOENT/);
});

test('환경 변수: 자식에는 PATH · HOME 만(TUNNEL_URL 같은 사용자 변수가 주소를 바꾸지 않게)', async () => {
  let seen = null;
  const spawnFn = (bin, args, opts) => { seen = { bin, args, opts }; throw new Error('stop here'); };
  assert.throws(() => startTunnel({ bin: '/x/cloudflared', port: 1234, spawnFn, markDir: tmpDir('ad-mark-') }), /stop here/);
  assert.deepEqual(Object.keys(seen.opts.env).sort(), ['HOME', 'PATH']);
  assert.equal(seen.opts.shell, undefined);
  assert.equal(seen.bin, process.execPath); // 본체는 감시 자식을 띄우고, 감시가 cloudflared 를 그대로의 인자로
  assert.deepEqual(seen.args, [WATCHDOG, '/x/cloudflared', ...tunnelArgs(1234)]);
  assert.deepEqual(seen.opts.stdio, ['pipe', 'pipe', 'pipe', 'pipe']); // stdin 파이프(본체가 죽으면 닫힘) · fd 3(cloudflared PID)
});

test('남은 터널 정리: 띄운 본체가 죽었고 그 PID 명령이 표식과 똑같을 때만 끈다 — 본체가 살아 있으면 표식째 그대로, 명령이 다르면 표식만 지움', async () => {
  const d = tmpDir('ad-orphan-');
  const write = (owner, m) => fs.writeFileSync(markFile(d, owner, m.pid), JSON.stringify(m));
  write(111, { owner: 111, pid: 5001, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000' }); // 죽은 본체 · 같은 명령 → 끈다
  write(222, { owner: 222, pid: 5002, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5001' }); // 본체가 살아 있음 → 그대로
  write(333, { owner: 333, pid: 5003, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5002' }); // PID 가 다른 프로그램 → 안 끔
  write(444, { owner: 444, pid: 1, cmd: 'launchd' }); // 1 은 절대 안 끔
  fs.writeFileSync(path.join(d, 'share-tunnel-555-5005.json'), '{깨짐');
  fs.writeFileSync(markFile(d, 666, 5006), JSON.stringify({ owner: 666, pid: 5001, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000' })); // 파일 이름의 자식 PID 와 다름 → 안 끔
  fs.writeFileSync(path.join(d, 'token'), 'x'); // 다른 파일은 건드리지 않음
  const ps = { 5001: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000', 5003: '/usr/bin/vim notes.txt', 1: 'launchd' };
  const killed = [];
  const n = await cleanOrphanTunnel({ dir: d, alive: (pid) => pid === 222, psCommand: async (pid) => ps[pid] ?? '', kill: (pid, sig) => killed.push([pid, sig]) });
  assert.equal(n, 1);
  assert.deepEqual(killed, [[5001, 'SIGTERM']]);
  assert.deepEqual(fs.readdirSync(d).sort(), ['share-tunnel-222-5002.json', 'token']);
  assert.equal(await cleanOrphanTunnel({ dir: path.join(d, 'none') }), 0); // 폴더가 없어도
});

test('버전: 「cloudflared version 2026.11.2 (built …)」 → 2026.11.2, 없으면 null', async () => {
  const f = path.join(dir, 'cf-version');
  fs.writeFileSync(f, '#!/bin/sh\necho "cloudflared version 2026.11.2 (built 2026-11-23T11:41:20Z)"\n', { mode: 0o700 });
  assert.equal(await cloudflaredVersion(f), '2026.11.2');
  assert.equal(await cloudflaredVersion(null), null);
  assert.equal(await cloudflaredVersion(path.join(dir, 'nope')), null);
});

test('바꿔 켜기: 같은 본체의 두 터널(끄는 중인 옛것 + 새것)은 표식이 따로 — 옛것을 꺼도 새것의 표식은 남는다', async () => {
  const md = tmpDir('ad-mark-');
  const a = await startTunnel({ bin: fake('url'), port: 4321, markDir: md });
  const b = await startTunnel({ bin: fake('url'), port: 4322, markDir: md });
  assert.notEqual(a.mark, b.mark);
  assert.equal(fs.readdirSync(md).length, 2);
  await a.stop();
  assert.deepEqual(fs.readdirSync(md), [path.basename(b.mark)]);
  await b.stop();
  assert.deepEqual(fs.readdirSync(md), []);
});

test('데모 기본 터널: 프로세스 없이 .invalid 주소만(바깥 연결 없음) · stop 하면 done 이 풀린다', async () => {
  const t = await demoTunnel({ port: 1 });
  assert.equal(t.pid, null);
  assert.match(t.url, /^https:\/\/[a-z-]+\.invalid$/);
  await t.stop();
  assert.deepEqual(await t.done, { code: 0 });
});

test('켤 때 순서: 남은 터널 정리는 서버를 열기(listen) 전에 — 옛 포트를 다른 프로그램이 잡기 전에 정리를 시작한다', () => {
  const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const clean = src.indexOf('cleanOrphanTunnel({');
  assert.ok(clean > 0 && clean < src.indexOf("server.listen(PORT"), '정리가 listen 앞에 있어야 해요');
  assert.equal(src.split('cleanOrphanTunnel({').length, 2); // 한 번만
});

// 본체 대신 띄우는 작은 node 프로세스: startTunnel 로 가짜 cloudflared 를 띄우고 표식 경로를 알린 뒤 기다린다 — 시험이 이 프로세스를 SIGKILL 한다
test('감시 자식: 본체를 SIGKILL 로 죽이면 4초 안에 cloudflared 도 사라진다(OS 가 stdin 파이프를 닫음) · 감시도 끝난다', { timeout: 20_000 }, async () => {
  const md = tmpDir('ad-mark-');
  const host = path.join(dir, 'host.mjs');
  fs.writeFileSync(host, `import { startTunnel } from ${JSON.stringify(new URL('../lib/share-tunnel.mjs', import.meta.url).href)};\nconst t = await startTunnel({ bin: process.argv[2], port: 4321, markDir: process.argv[3] });\nsetTimeout(() => console.log(JSON.stringify({ mark: t.mark })), 100);\nsetInterval(() => {}, 1000);\n`);
  const main = spawn(process.execPath, [host, fake('url'), md], { stdio: ['ignore', 'pipe', 'inherit'] });
  let mark = null;
  try {
    const line = await new Promise((resolve) => main.stdout.setEncoding('utf8').once('data', resolve));
    mark = JSON.parse(fs.readFileSync(JSON.parse(line).mark, 'utf8'));
    assert.ok(alive(mark.pid) && alive(mark.tunnel?.pid));
    main.kill('SIGKILL');
    const t0 = Date.now();
    while ((alive(mark.tunnel.pid) || alive(mark.pid)) && Date.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 50));
    assert.equal(alive(mark.tunnel.pid), false, '4초 안에 cloudflared 가 꺼져야 해요');
    assert.equal(alive(mark.pid), false);
  } finally {
    // 실패해도 이 시험이 띄운 것은 남기지 않는다(본체 대역 · 감시 · 가짜 cloudflared — 모두 이 시험이 띄운 PID)
    main.kill('SIGKILL');
    for (const pid of [mark?.pid, mark?.tunnel?.pid]) if (pid && alive(pid)) process.kill(pid, 'SIGKILL');
  }
});

test('감시 자식: 끝난 코드를 그대로 돌려주고, 절대 경로 · tunnel 인자가 아니면 실행하지 않는다', async () => {
  await assert.rejects(startTunnel({ bin: fake('exit'), port: 4321, timeoutMs: 5000, markDir: tmpDir('ad-mark-') }), /코드 3/);
  const run = (args) => new Promise((resolve) => { const c = spawn(process.execPath, [WATCHDOG, ...args], { stdio: ['pipe', 'ignore', 'pipe'] }); let e = ''; c.stderr.on('data', (d) => (e += d)); c.on('exit', (code) => resolve({ code, e })); });
  for (const args of [[], ['cloudflared', 'tunnel'], [fake('url'), '--hello-world'], ['/bin/sh', '-c', 'id']]) {
    const r = await run(args);
    assert.equal(r.code, 2, JSON.stringify(args));
    assert.match(r.e, /절대 경로와 tunnel/);
  }
});

test('남은 터널 정리(새 구조): 감시와 cloudflared 를 각각 명령 줄이 표식과 같을 때만 끈다', async () => {
  const d = tmpDir('ad-orphan-');
  const w = '/usr/local/bin/node /x/lib/share-watchdog.mjs /opt/homebrew/bin/cloudflared tunnel --url http://127.0.0.1:5000';
  const c = '/opt/homebrew/bin/cloudflared tunnel --url http://127.0.0.1:5000';
  fs.writeFileSync(markFile(d, 777, 7001), JSON.stringify({ owner: 777, pid: 7001, cmd: w, tunnel: { pid: 7002, cmd: c } }));
  fs.writeFileSync(markFile(d, 778, 7011), JSON.stringify({ owner: 778, pid: 7011, cmd: w, tunnel: { pid: 7012, cmd: c } })); // 감시는 이미 없음, cloudflared 만 남음
  const ps = { 7001: w, 7002: c, 7012: c };
  const killed = [];
  const n = await cleanOrphanTunnel({ dir: d, alive: () => false, psCommand: async (pid) => ps[pid] ?? '', kill: (pid) => killed.push(pid) });
  assert.equal(n, 3);
  assert.deepEqual(killed.sort(), [7001, 7002, 7012]);
  assert.deepEqual(fs.readdirSync(d), []);
});

test('인자를 모르는 cloudflared(사용법 출력 · 코드 0) → 사용법 줄을 담아 실패 · 주소 없이 코드 0 으로 끝나도 실패 · 인자에 icmp 없음(0.1.18 사고)', async () => {
  assert.ok(!tunnelArgs(4321).some((a) => /icmp/.test(a)));
  await assert.rejects(startTunnel({ bin: fake('usage'), port: 4321, markDir: tmpDir('ad-mark-') }), /주소를 주지 않고 끝났어요\(코드 0\) Incorrect Usage\. flag provided but not defined: -icmpv4-src/);
  await assert.rejects(startTunnel({ bin: fake('quiet0'), port: 4321, markDir: tmpDir('ad-mark-') }), /주소를 주지 않고 끝났어요\(코드 0\)/);
});

// 설치본 검사: 이 Mac 에 cloudflared 가 있으면 우리 인자 그대로 --help 를 돌려 「Incorrect Usage」가 없는지(연결은 생기지 않는다). CI(설치본 없음)는 건너뜀
const INSTALLED = ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared'].find((f) => fs.existsSync(f));
test('설치본이 우리 인자를 안다(cloudflared <인자> --help 에 Incorrect Usage 없음)', { skip: !INSTALLED || process.env.CI ? '설치본 없음 · CI' : false }, async () => {
  const { execFileSync } = await import('node:child_process');
  for (const args of [tunnelArgs(4321), tunnelArgs(4321, ['a@x.com'])]) {
    const out = execFileSync(INSTALLED, [...args, '--help'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    assert.doesNotMatch(out, /Incorrect Usage|flag provided but not defined/, args.join(' '));
  }
});
