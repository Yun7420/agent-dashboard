// 실시간 공유를 뺀 뒤(2026-12-02) 한 번 쓰는 정리: 예전 판이 공유하던 중 본체 · 감시 자식이 함께 갑자기 죽었으면 ~/.agent-dashboard 에
// share-tunnel-<본체 PID>-<자식 PID>.json 표식과 「우리」가 띄운 cloudflared 가 남을 수 있다(옛 공유 서버 포트를 가리킨 채 — 그 포트를 다른 프로그램이 잡으면 밖에 열림).
// 켤 때 그 표식만 보고: 띄운 본체가 이미 없고 표식의 PID 가 지금도 표식과 똑같은 명령 줄일 때만 끈다. 띄운 본체가 살아 있으면(다른 포트의 예전 판이 공유 중)
// 표식째 그대로, 명령이 다르면(PID 재사용 · 사용자가 따로 띄운 cloudflared) 건드리지 않고 표식만 지운다. 몇 판 뒤 이 파일째 뺀다(ROADMAP)
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DATA_DIR } from './paths.mjs';

const exec = promisify(execFile);
const MARK_RE = /^share-tunnel-(\d+)-(\d+)\.json$/;

export async function cleanOldShare({ dir = DATA_DIR, psCommand = psCmd, alive = isAlive, kill = process.kill.bind(process), log = () => {} } = {}) {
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
      log(`예전 판의 공유 터널이 남아 있어 껐어요 [${x.pid}]`);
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
