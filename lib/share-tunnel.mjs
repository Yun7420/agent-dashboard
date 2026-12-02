// 실시간 공유의 터널: cloudflared 를 자식 프로세스로 띄워 「Cloudflare → 이 Mac 의 공유 서버(127.0.0.1:<포트>)」 길을 연다.
// 들어오는 포트를 열지 않고 Mac → Cloudflare 로 나가는 연결만 건다. 셸 없이 인자 배열로만 띄우고(spawn),
// 끌 때는 자기가 띄운 자식 PID 만 끈다(CLAUDE.md 「프로세스 끄기 사고」 — pkill · 이름으로 찾기 없음).
// 본체가 어떻게 죽든 cloudflared 가 남지 않게 감시 자식(lib/share-watchdog.mjs)을 사이에 둔다(본체 → 감시 → cloudflared, stdin 파이프가 닫히면 감시가 끈다).
// 감시마저 함께 죽은 경우의 안전망: 띄울 때 적어 둔 표식 파일(띄운 본체 PID · 감시 · cloudflared PID · 정확한 명령 줄)을 보고, 띄운 본체가 이미 없고
// 그 PID 의 명령이 표식과 똑같을 때만 다음 켤 때 끈다(데모 4646 처럼 다른 대시보드가 켜져도 공유 중인 남의 터널은 건드리지 않게)
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR } from './paths.mjs';
import { writeAtomic } from './atomic-write.mjs';
import { WATCHDOG } from './share-watchdog.mjs';

const exec = promisify(execFile);
export const TUNNEL_TIMEOUT_MS = 30_000; // 주소가 이 안에 안 나오면 실패로 정리(보통 3~8초)
// 표식은 자식마다 하나: share-tunnel-<본체 PID>-<자식 PID>.json — 공유를 바꿔 켤 때 옛 터널(끄는 중)과 새 터널이 같은 파일을 덮어쓰지 않게
const MARK_RE = /^share-tunnel-(\d+)-(\d+)\.json$/;
export const markFile = (dir = DATA_DIR, owner = process.pid, child = 0) => path.join(dir, `share-tunnel-${owner}-${child}.json`);
export const EMAIL_MAX = 20;
export const INSTALL_CMD = 'brew install cloudflared';
export const INSTALL_URL = 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/';

// 초대 모드 이메일: 엄격한 꼴만(첫 글자는 영문 · 숫자 — 「-」 로 시작해 옵션처럼 읽힐 수 없음, 공백 · 쉼표 · = 없음, 와일드카드 없음).
// 인자도 「--allowed-mail=<주소>」 한 덩어리로 넣어 다음 인자를 먹을 수 없다
export const EMAIL_RE = /^[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
export function checkEmails(list) {
  if (!Array.isArray(list)) return { error: '이메일 목록 형식이 잘못됐어요' };
  const emails = [...new Set(list.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) return { error: '초대할 이메일을 하나 이상 적어 주세요' };
  if (emails.length > EMAIL_MAX) return { error: `이메일은 ${EMAIL_MAX}개까지예요` };
  const bad = emails.find((e) => e.length > 254 || !EMAIL_RE.test(e));
  return bad ? { error: `이메일 꼴이 아니에요: ${bad.slice(0, 80)}` } : { emails };
}

// cloudflared 인자: 빠른 터널(계정 없음) · 자동 업데이트 끔 · 관리 진단 경로 끔 · 공유 서버 포트만. 초대 모드면 이메일 인증(protected quick tunnel).
// --config /dev/null: 사용자의 ~/.cloudflared/config.yml · /etc/cloudflared 를 읽지 않게(실측 2026-12-02 — 그냥 두면 HOME 의 설정 파일을 읽고,
// --config 를 빈 파일로 주면 찾지 않는다. 「Configuration file /dev/null was empty」 한 줄만 찍고 빠른 터널은 그대로 뜬다)
export function tunnelArgs(port, emails = []) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('포트가 잘못됐어요');
  // 인자를 바꿀 때는 반드시 실제 설치본에 `cloudflared <같은 인자> --help` 를 돌려 「Incorrect Usage」가 없는지 본다(연결은 생기지 않음).
  // test/share-tunnel.test.mjs 가 설치본이 있으면 같은 검사를 한다(CI 는 건너뜀). 0.1.18 사고: 바이너리 문자열만 보고 --icmpv4-src 를 넣었는데
  // `tunnel` 단계에는 없는 플래그라 cloudflared 가 사용법만 찍고 코드 0 으로 끝나 공유가 전혀 켜지지 않았다(0.1.19 에서 뺌)
  return ['tunnel', '--no-autoupdate', '--management-diagnostics=false', '--config', '/dev/null', '--url', `http://127.0.0.1:${port}`, ...emails.map((e) => `--allowed-mail=${e}`)];
}

// cloudflared 가 우리 인자를 모를 때 찍는 말(urfave/cli) — 다시 시도해도 같으니 바로 실패로
export const USAGE_RE = /Incorrect Usage|flag provided but not defined/i;

// 출력에서 주소: https://<이름>.trycloudflare.com (오류 줄의 api.trycloudflare.com 은 아님)
export const URL_RE = /https:\/\/(?!api\.)([a-z0-9-]+\.trycloudflare\.com)\b/;

// 「cloudflared version 2026.11.2 (built …)」 → '2026.11.2'. 없거나 실행이 안 되면 null
export async function cloudflaredVersion(bin) {
  if (!bin) return null;
  try {
    const { stdout, stderr } = await exec(bin, ['--version'], { timeout: 5000 });
    return (stdout || stderr).match(/\d{4}\.\d+\.\d+/)?.[0] ?? 'unknown';
  } catch { return null; }
}

/**
 * 감시 자식(lib/share-watchdog.mjs)을 거쳐 cloudflared 를 띄우고, 주소가 나오면 { url, host, pid, mark, stop, done } 으로 끝난다
 * (pid = 감시 자식, done = 감시 자식이 끝나면 풀리는 Promise — cloudflared 의 끝난 코드를 그대로 받는다).
 * 본체 → 감시(stdin 파이프) → cloudflared: 본체가 SIGKILL 로 죽어도 OS 가 파이프를 닫아 감시가 cloudflared 를 끈다.
 * 시간 안에 주소가 안 나오거나 먼저 끝나면 끄고 실패. 표식 파일은 띄운 직후 쓰고(cloudflared PID 는 감시가 fd 3 으로 알리면 더함), 끝나면 지운다
 */
export function startTunnel({ bin, port, emails = [], timeoutMs = TUNNEL_TIMEOUT_MS, markDir = DATA_DIR, spawnFn = spawn }) {
  const args = tunnelArgs(port, emails);
  // 사용자의 TUNNEL_* 환경 변수가 주소 · 동작을 바꾸지 않게 PATH · HOME 만 넘긴다(감시 자식이 그대로 cloudflared 에)
  const wargs = [WATCHDOG, bin, ...args];
  const child = spawnFn(process.execPath, wargs, { stdio: ['pipe', 'pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' } });
  child.stdin?.on('error', () => {}); // 감시가 먼저 끝나 파이프가 닫혀도 본체는 그대로
  const mark = markFile(markDir, process.pid, child.pid ?? 0);
  const info = { owner: process.pid, pid: child.pid, cmd: [process.execPath, ...wargs].join(' '), tunnel: null };
  const writeMark = () => { if (child.pid) try { writeAtomic(mark, JSON.stringify(info)); } catch { /* 표식을 못 써도 공유는 — 감시 · 종료 훅이 정리 */ } };
  writeMark();
  // 감시가 fd 3 으로 알린 cloudflared PID — 감시마저 갑자기 죽었을 때 고아 정리가 cloudflared 를 직접 찾게 표식에 더한다
  child.stdio?.[3]?.setEncoding('utf8').once('data', (d) => {
    const pid = Number(JSON.parse(String(d).split('\n')[0] || '{}').pid);
    if (Number.isInteger(pid) && pid > 1) { info.tunnel = { pid, cmd: [bin, ...args].join(' ') }; writeMark(); }
  });
  const dropMark = () => { try { if (JSON.parse(fs.readFileSync(mark, 'utf8')).pid === child.pid) fs.rmSync(mark, { force: true }); } catch { /* 이미 없음 */ } };
  const done = new Promise((resolve) => child.once('exit', (code, signal) => { dropMark(); resolve({ code, signal }); }));
  let killTimer = null;
  // 끄기는 동기로 시작한다(신호 · exit 훅에서 불려도 본체가 끝나기 전에 신호 · 표식 정리가 끝나게 — 자식 exit 를 기다릴 틈이 없다).
  // 감시에게 SIGTERM → 감시가 cloudflared 를 끄고(3초 뒤 SIGKILL) 끝난다. 감시가 5초 안에 안 끝나면 감시만 강제로
  const stop = () => {
    if (child.exitCode !== null || child.signalCode !== null) return done;
    child.kill('SIGTERM');
    dropMark(); // 우리가 끈 것이니 표식은 바로 지운다
    killTimer ??= setTimeout(() => child.kill('SIGKILL'), 5000);
    killTimer.unref?.();
    return done.finally(() => clearTimeout(killTimer));
  };
  const tail = []; // 실패 이유용 마지막 몇 줄(주소 · 토큰은 없다 — 우리 토큰은 cloudflared 가 모른다)
  let usage = ''; // 「Incorrect Usage」 · 「flag provided but not defined」 — 우리가 넘긴 인자를 이 cloudflared 가 모름(사용법을 길게 찍어 tail 에서 밀려나므로 따로)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { stop(); reject(new Error(`터널 주소가 ${timeoutMs / 1000}초 안에 나오지 않았어요`)); }, timeoutMs);
    let buf = '';
    const onData = (chunk) => {
      buf += chunk;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        tail.push(l.slice(0, 300)); if (tail.length > 5) tail.shift();
        if (!usage && USAGE_RE.test(l)) usage = l.slice(0, 200);
        const m = l.match(URL_RE);
        if (m) { clearTimeout(timer); resolve({ url: `https://${m[1]}`, host: m[1], pid: child.pid, mark, stop, done }); }
      }
      if (buf.length > 10_000) buf = '';
    };
    child.stdout?.setEncoding('utf8').on('data', onData);
    child.stderr?.setEncoding('utf8').on('data', onData);
    child.once('error', (e) => { clearTimeout(timer); reject(e); }); // ENOENT 등
    // 주소를 받기 전에 끝나면 코드가 0 이어도 실패(사용법 오류는 코드 0 으로 끝난다)
    done.then(({ code }) => { clearTimeout(timer); reject(new Error(`cloudflared 가 주소를 주지 않고 끝났어요(코드 ${code}) ${usage || (tail.at(-1) ?? '')}`.trim())); });
  });
}

// 데모 모드의 기본 터널: 바깥에 나가지 않는 가짜 — 주소 모양만 만든다(그 주소는 없다, .invalid). 공유 서버는 127.0.0.1 로만 볼 수 있다.
// 진짜 터널 시험은 데모에서 DASHBOARD_DEMO_REAL_TUNNEL=1 일 때만(server.mjs)
export async function demoTunnel() {
  let end;
  const done = new Promise((r) => (end = r));
  return { url: 'https://demo-link.invalid', host: 'demo-link.invalid', pid: null, mark: null, stop: () => { end({ code: 0 }); return done; }, done };
}

// 켤 때: 지난번에 남은 「우리」 감시 자식 · cloudflared 만 끈다(보통은 본체가 죽는 순간 감시가 이미 껐다 — 감시마저 함께 죽었을 때의 안전망).
// 띄운 본체가 이미 없고, 표식의 PID 가 지금도 표식과 똑같은 명령 줄일 때만.
// 띄운 본체가 살아 있으면(다른 포트의 대시보드가 공유 중) 표식째 그대로 둔다. 명령이 다르면(PID 가 다른 프로그램에 재사용됨 ·
// 사용자가 따로 띄운 cloudflared) 건드리지 않고 표식만 지운다
export async function cleanOrphanTunnel({ dir = DATA_DIR, psCommand = psCmd, alive = isAlive, kill = process.kill.bind(process), log = () => {} } = {}) {
  let killed = 0, names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  for (const f of names) {
    const m = f.match(MARK_RE);
    const owner = Number(m?.[1]);
    if (!owner || alive(owner)) continue;
    const file = path.join(dir, f);
    let mark = null;
    try { mark = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* 깨진 표식 */ }
    fs.rmSync(file, { force: true });
    if (!Number.isInteger(mark?.pid) || mark.pid !== Number(m[2])) continue; // 파일 이름의 자식 PID 와 같을 때만
    // 감시 자식과(있으면) 그 cloudflared — 각각 지금 명령 줄이 표식과 똑같을 때만 끈다
    for (const x of [mark, mark.tunnel]) {
      if (!Number.isInteger(x?.pid) || x.pid <= 1 || typeof x.cmd !== 'string') continue;
      if ((await psCommand(x.pid).catch(() => null)) !== x.cmd) continue;
      log(`지난번 공유 터널이 남아 있어 껐어요 [${x.pid}]`);
      kill(x.pid, 'SIGTERM');
      killed++;
    }
  }
  return killed;
}
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function psCmd(pid) {
  const { stdout } = await exec('ps', ['-o', 'command=', '-p', String(pid)], { timeout: 5000 });
  return stdout.trim();
}
