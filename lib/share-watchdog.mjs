// 실시간 공유 터널의 감시 자식: 본체(server.mjs)가 이 스크립트를 stdin 파이프로 띄우고, 이 스크립트가 cloudflared 를 띄운다.
// macOS 에는 「부모가 죽으면 자식도 끝내기」(Linux PDEATHSIG)가 없어서, 본체가 어떻게 죽든(SIGKILL 포함) OS 가 닫는 stdin 파이프로 안다 —
// stdin 이 끝나면(end · close) cloudflared 를 SIGTERM → 3초 뒤에도 남으면 SIGKILL 하고 자기도 끝난다(폴링 없음).
// 받는 것은 본체 코드(lib/share-tunnel.mjs)가 만든 인자뿐: argv = [cloudflared 절대 경로, 'tunnel', …]. 셸 없음, 환경은 본체가 넘긴 PATH · HOME 그대로.
// cloudflared 의 출력은 이 프로세스의 stdout · stderr 를 그대로 물려받아 본체가 주소를 읽고, 끝난 코드는 그대로 돌려준다.
// cloudflared PID 는 fd 3 으로 본체에 한 줄 알린다(본체가 표식 파일에 적어 둠 — 고아 정리용)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const WATCHDOG = fileURLToPath(import.meta.url);

// 직접 실행될 때만 돈다(불러오기만 해서는 아무 일도 하지 않게)
function runWatchdog() {
  const [bin, ...args] = process.argv.slice(2);
  if (!bin || !path.isAbsolute(bin) || args[0] !== 'tunnel') {
    process.stderr.write('share-watchdog: cloudflared 절대 경로와 tunnel 인자가 필요해요\n');
    process.exit(2);
  }
  const child = spawn(bin, args, { stdio: ['ignore', 'inherit', 'inherit'], env: process.env });
  try { fs.writeSync(3, `${JSON.stringify({ pid: child.pid ?? null })}\n`); } catch { /* fd 3 이 없음(직접 실행) — 표식만 못 적음 */ }

  let killTimer = null;
  const stopChild = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    killTimer ??= setTimeout(() => child.kill('SIGKILL'), 3000);
  };
  // 본체가 사라짐(파이프 닫힘) · 본체의 끄기(SIGTERM) · 터미널 Ctrl-C — 모두 cloudflared 를 끄고 그 끝을 기다린다
  process.stdin.on('end', stopChild).on('close', stopChild).on('error', stopChild).resume();
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, stopChild);
  child.on('error', (e) => { process.stderr.write(`share-watchdog: ${e.code ?? e.message}\n`); process.exit(127); }); // 실행 파일 없음(ENOENT) 등
  child.on('exit', (code, signal) => {
    clearTimeout(killTimer);
    process.exit(code ?? 128 + (os.constants.signals[signal] ?? 0));
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === WATCHDOG) runWatchdog();
