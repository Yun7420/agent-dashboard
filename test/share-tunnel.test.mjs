// lib/share-tunnel.mjs: cloudflared 를 셸 없이 인자 배열로 띄우고, 출력에서 주소를 읽고, 자기가 띄운 자식만 끈다.
// 진짜 cloudflared 대신 가짜 실행 파일(/bin/sh 스크립트 — 받은 인자를 적고 주소 줄을 찍은 뒤 기다림)로 시험한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTunnel, tunnelArgs, checkEmails, cleanOrphanTunnel, cloudflaredVersion, markFile, URL_RE, EMAIL_MAX } from '../lib/share-tunnel.mjs';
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
  }[mode];
  fs.writeFileSync(f, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "$0.args"\n${body}exec sleep 30\n`, { mode: 0o700 });
  return f;
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('인자: tunnel --no-autoupdate --url http://127.0.0.1:<포트> + 초대 이메일은 「--allowed-mail=<주소>」 한 덩어리씩', () => {
  assert.deepEqual(tunnelArgs(5000), ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:5000']);
  assert.deepEqual(tunnelArgs(5000, ['a@x.com', 'b@y.org']), ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:5000', '--allowed-mail=a@x.com', '--allowed-mail=b@y.org']);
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
  const mark = path.join(dir, 'mark-1.json');
  const t = await startTunnel({ bin, port: 4321, emails: ['a@x.com'], mark });
  assert.equal(t.url, 'https://soft-lake-a1b2.trycloudflare.com');
  assert.equal(t.host, 'soft-lake-a1b2.trycloudflare.com');
  await new Promise((r) => setTimeout(r, 50)); // args 파일이 다 써질 때까지
  assert.deepEqual(fs.readFileSync(`${bin}.args`, 'utf8').trim().split('\n'), tunnelArgs(4321, ['a@x.com']));
  const m = JSON.parse(fs.readFileSync(mark, 'utf8'));
  assert.deepEqual(m, { owner: process.pid, pid: t.pid, cmd: [bin, ...tunnelArgs(4321, ['a@x.com'])].join(' ') });
  assert.ok(alive(t.pid));
  const stopping = t.stop();
  assert.equal(fs.existsSync(mark), false); // 표식은 끄는 즉시(동기) — 신호 훅에서 본체가 바로 끝나도 남지 않게
  await stopping;
  assert.equal(alive(t.pid), false);
  assert.equal(fs.existsSync(mark), false);
  assert.ok(alive(process.pid)); // 당연하지만: 자기 자신 · 다른 프로세스는 그대로
});

test('실패 정리: 주소가 시간 안에 안 나옴 · api 오류 줄만 · 먼저 끝남 · 없는 실행 파일 → 거절하고 자식은 남지 않는다', async () => {
  for (const mode of ['silent', 'api']) {
    const mark = path.join(dir, `mark-${mode}.json`);
    await assert.rejects(startTunnel({ bin: fake(mode), port: 4321, timeoutMs: 400, mark }), /0\.4초/);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(fs.existsSync(mark), false, mode); // 자식이 끝나 표식도 지워짐
  }
  await assert.rejects(startTunnel({ bin: fake('exit'), port: 4321, timeoutMs: 5000, mark: path.join(dir, 'mark-exit.json') }), /코드 3/);
  await assert.rejects(startTunnel({ bin: path.join(dir, 'no-such-cloudflared'), port: 4321, mark: path.join(dir, 'mark-none.json') }), /ENOENT/);
});

test('환경 변수: 자식에는 PATH · HOME 만(TUNNEL_URL 같은 사용자 변수가 주소를 바꾸지 않게)', async () => {
  let seen = null;
  const spawnFn = (bin, args, opts) => { seen = { bin, args, opts }; throw new Error('stop here'); };
  assert.throws(() => startTunnel({ bin: '/x/cloudflared', port: 1234, spawnFn, mark: path.join(dir, 'm.json') }), /stop here/);
  assert.deepEqual(Object.keys(seen.opts.env).sort(), ['HOME', 'PATH']);
  assert.equal(seen.opts.shell, undefined);
  assert.deepEqual(seen.args, tunnelArgs(1234));
});

test('남은 터널 정리: 띄운 본체가 죽었고 그 PID 명령이 표식과 똑같을 때만 끈다 — 본체가 살아 있으면 표식째 그대로, 명령이 다르면 표식만 지움', async () => {
  const d = tmpDir('ad-orphan-');
  const write = (owner, m) => fs.writeFileSync(markFile(d, owner), JSON.stringify(m));
  write(111, { owner: 111, pid: 5001, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000' }); // 죽은 본체 · 같은 명령 → 끈다
  write(222, { owner: 222, pid: 5002, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5001' }); // 본체가 살아 있음 → 그대로
  write(333, { owner: 333, pid: 5003, cmd: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5002' }); // PID 가 다른 프로그램 → 안 끔
  write(444, { owner: 444, pid: 1, cmd: 'launchd' }); // 1 은 절대 안 끔
  fs.writeFileSync(path.join(d, 'share-tunnel-555.json'), '{깨짐');
  fs.writeFileSync(path.join(d, 'token'), 'x'); // 다른 파일은 건드리지 않음
  const ps = { 5001: '/opt/homebrew/bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5000', 5003: '/usr/bin/vim notes.txt', 1: 'launchd' };
  const killed = [];
  const n = await cleanOrphanTunnel({ dir: d, alive: (pid) => pid === 222, psCommand: async (pid) => ps[pid] ?? '', kill: (pid, sig) => killed.push([pid, sig]) });
  assert.equal(n, 1);
  assert.deepEqual(killed, [[5001, 'SIGTERM']]);
  assert.deepEqual(fs.readdirSync(d).sort(), ['share-tunnel-222.json', 'token']);
  assert.equal(await cleanOrphanTunnel({ dir: path.join(d, 'none') }), 0); // 폴더가 없어도
});

test('버전: 「cloudflared version 2026.11.2 (built …)」 → 2026.11.2, 없으면 null', async () => {
  const f = path.join(dir, 'cf-version');
  fs.writeFileSync(f, '#!/bin/sh\necho "cloudflared version 2026.11.2 (built 2026-11-23T11:41:20Z)"\n', { mode: 0o700 });
  assert.equal(await cloudflaredVersion(f), '2026.11.2');
  assert.equal(await cloudflaredVersion(null), null);
  assert.equal(await cloudflaredVersion(path.join(dir, 'nope')), null);
});
