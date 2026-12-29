// tmux 로 띄운 에이전트 세션에 "사람이 타이핑하듯" 입력을 넣는다.
// 터미널에 떠 있는 대화형 세션에는 외부 입력 통로가 없어서, tmux 창(pane)을 거치는 것이 유일하게 안정적인 방법이다.

import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { ACCOUNTS, socketProblem } from './accounts.mjs';
import { createSerial } from './serial.mjs';

const exec = promisify(execFile);

// 기본이 아닌 tmux 서버(DASHBOARD_TMUX_SOCKETS, lib/accounts.mjs)의 창은 target 을 「소켓 경로 \t %N」으로 가진다 — %N 은 서버마다 따로라서.
// 명령은 이 target 에서 소켓을 꺼내 -S 로 보낸다. target 은 서버가 만든 세션 정보에서만 온다(화면이 보낸 경로는 쓰지 않음).
// 그래도 보내기 직전에 켤 때 받은 목록에 있는지 · 아직 내 소켓인지(lstat) 다시 본다
const SEP = '\t';
export function splitTarget(target, sockets = ACCOUNTS.sockets) {
  const t = String(target);
  const i = t.lastIndexOf(SEP);
  if (i < 0) return { pre: [], pane: t };
  const sock = t.slice(0, i);
  if (!sockets.includes(sock) || socketProblem(sock)) throw new Error('모르는 tmux 소켓이에요');
  return { pre: ['-S', sock], pane: t.slice(i + 1) };
}
export const tm = (target, args) => { const { pre, pane } = splitTarget(target); return exec('tmux', [...pre, ...args(pane)]); };

// tmux 3.2~3.6 은 `tmux -C` 가 붙는 도중에 다른 알림(떨어짐 · 크기 바뀜 · 세션 생김 · 붙여넣기 버퍼)이 나가면 서버가 통째로 죽는다 — 세션도 모두(tmux 이슈 4980, 3.7 에서 고침).
// 그래서 붙기와, 알림을 만드는 우리 명령은 tmux 서버마다 한 번에 하나씩. 답이 없는 일이 줄을 막지 않게 LINE_MS 뒤엔 다음 일을 한다. 줄 안에서 또 줄을 서면 안 된다
const LINE_MS = 5000;
const line = createSerial();
export const inLine = (target, work, ms = LINE_MS) => new Promise((resolve, reject) => {
  const t = String(target ?? '');
  line(t.slice(0, Math.max(0, t.lastIndexOf(SEP))), async () => {
    const job = (async () => work())();
    job.then(resolve, reject);
    let timer;
    await Promise.race([job, new Promise((r) => { timer = setTimeout(r, ms); })]).finally(() => clearTimeout(timer));
  }).catch(() => {}); // 실패는 위에서 부른 쪽에 갔다
});

// 모든 tmux 창과 그 창의 최상위 프로세스 PID — 기본 서버 + 설정한 소켓마다. 꺼진 서버(남은 소켓)는 빈 목록,
// 다른 이유로 못 읽으면 그 서버의 앞 목록을 그대로 쓴다 — 창을 잃으면 「잠긴 터미널 안에서 돈다」는 것도 잃어서(lib/session-lock.mjs).
// -u: LANG 이 없으면(launchd) tmux 가 구분자 탭과 한글을 _ 로 바꿔 창을 하나도 못 읽는다. @ad_* 는 우리가 연 터미널의 표식(lib/term-sessions.mjs)
const PANE_FIELDS = ['pane_id', 'pane_pid', 'session_name', 'pane_current_command', '@ad_term', '@ad_info'].map((f) => `#{${f}}`).join('\t');
const lastPanes = new Map(); // 소켓('' = 기본) → 마지막으로 읽은 목록
const serverDown = (e) => e.code === 'ENOENT' || /no server running|error connecting|server exited|no sessions/.test(e.stderr ?? '');
export async function listPanes(sockets = ACCOUNTS.sockets) {
  const one = async (sock) => {
    try {
      const { stdout } = await exec('tmux', ['-u', ...(sock ? ['-S', sock] : []), 'list-panes', '-a', '-F', PANE_FIELDS]);
      const list = stdout
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          const [pane, pid, session, command, termId, termInfo] = l.split('\t');
          const at = sock ? { target: `${sock}${SEP}${pane}`, pid: Number(pid), session, socket: sock } : { target: pane, pid: Number(pid), session };
          return termId ? { ...at, command, termId, termInfo } : at; // 나머지는 우리 터미널에만 쓴다
        });
      lastPanes.set(sock ?? '', list);
      return list;
    } catch (e) {
      if (serverDown(e)) lastPanes.delete(sock ?? ''); // tmux 서버가 없으면(창이 하나도 없으면) 실패한다
      return lastPanes.get(sock ?? '') ?? [];
    }
  };
  return (await Promise.all([null, ...sockets.filter((x) => !socketProblem(x))].map(one))).flat();
}

// 에이전트 프로세스의 부모를 거슬러 올라가 tmux 창을 찾는다 (창 → 셸 → claude 처럼 중간에 셸이 낄 수 있다).
export function findPane(pid, panes, parentOf) {
  const byPid = new Map(panes.map((p) => [p.pid, p]));
  for (let cur = pid, depth = 0; cur && cur > 1 && depth < 8; cur = parentOf.get(cur), depth += 1) {
    if (byPid.has(cur)) return byPid.get(cur);
  }
  return null;
}

// 창 화면의 마지막 n 줄 (선택창 · 입력 칸이 떴는지 볼 때)
export async function capture(target, lines = 40) {
  const { stdout } = await tm(target, (t) => ['capture-pane', '-p', '-J', '-t', t, '-S', `-${lines}`]);
  return stdout.replace(/\s+$/, '');
}

// 한 줄짜리 슬래시 명령(/compact 등)은 붙여넣기로 넣으면 Claude Code 가 「붙여 넣은 글」로 받아 명령으로 처리하지 않는다.
// 명령 이름은 첫 낱말에 / 가 더 없는 꼴만(/compact · /mcp:list · /review-pr) — 「/Users/me/a.ts 고쳐줘」 같은 경로 문장은 글로 붙여 넣는다.
export const isSlashLine = (text) => /^\/[a-z][\w:-]*(\s|$)/i.test(text) && !/[\r\n]/.test(text);
// tmux 는 인자 끝의 ; 를 명령 구분자로 읽어 글자가 빠진다 → 끝의 하나만 \; 로(tmux 설명서의 방법 — 앞의 ; 와 \ 는 글자 그대로라 바꾸지 않는다)
const literal = (text) => text.replace(/;$/, '\\;');

// 여러 줄도 한 번에 들어가도록 붙여넣기(bracketed paste)로 넣고 Enter 로 보낸다. 슬래시 명령 한 줄은 글자로 쳐 넣는다
// (-l: 「Enter」 같은 키 이름으로 읽지 않음, --: 글이 옵션으로 읽히지 않음).
// 버퍼 이름은 보낼 때마다 새로: 예전엔 이름 하나(agent-deck)를 같이 써서 두 세션에 거의 동시에 보내면
// 한쪽 글이 다른 세션에 붙었다(2026-11-17 점검 C4). 붙이면서 지우고(-d), 붙이기가 실패해도 지워 글이 tmux 에 남지 않게
// 보내는 글에서 줄바꿈(\n) · 탭을 뺀 C0 제어 문자와 DEL 을 지운다 — ESC 로 시작하는 키 신호나 붙여넣기 끝 신호(ESC[201~)가 섞이면
// 붙여넣기 밖으로 빠져나가 키 입력으로 읽힐 수 있다(보안 검토 2026-11-18). \r 도 지운다(\r\n → \n).
export const cleanText = (text) => String(text).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');

// 글을 붙여넣기로 넣기만(Enter 없음) — 새 작업의 첫 프롬프트와 터미널 창의 붙여넣기(lib/term-api.mjs)가 같이 쓴다. text 는 cleanText 를 거친 것
export const pasteText = (target, text) => inLine(target, () => pasteNow(target, text));
async function pasteNow(target, text) {
  const { pre } = splitTarget(target); // 버퍼도 그 서버에(버퍼는 서버마다 따로)
  const name = `agent-deck-${crypto.randomUUID()}`;
  await new Promise((resolve, reject) => {
    const p = spawn('tmux', [...pre, 'load-buffer', '-b', name, '-']);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`tmux load-buffer ${code}`))));
    p.stdin.end(text);
  });
  try {
    await tm(target, (t) => ['paste-buffer', '-p', '-d', '-b', name, '-t', t]);
  } catch (e) {
    await exec('tmux', [...pre, 'delete-buffer', '-b', name]).catch(() => {});
    throw e;
  }
}

export async function sendText(target, text) {
  text = cleanText(text);
  if (isSlashLine(text)) {
    await tm(target, (t) => ['send-keys', '-l', '-t', t, '--', literal(text)]);
    await new Promise((r) => setTimeout(r, 150)); // 자동완성 목록이 뜬 뒤 Enter
    await tm(target, (t) => ['send-keys', '-t', t, 'Enter']);
    return;
  }
  await pasteText(target, text);
  await new Promise((r) => setTimeout(r, 150)); // 붙여넣기가 입력창에 반영된 뒤 Enter
  await tm(target, (t) => ['send-keys', '-t', t, 'Enter']);
}

export async function sendKey(target, key) {
  await tm(target, (t) => ['send-keys', '-t', t, key]);
}

// 새 세션은 기본 서버에만. 돌려줌: 새 창 번호(%N) — 첫 프롬프트를 넣을 대상. 세션 이름보다 정확하다(이름이 같은 세션이 생겨도 섞이지 않게)
// 새 창은 tmux 서버의 전역 환경을 받는다 — 서버를 Claude Code 세션(또는 그 세션이 띄운 터미널) 안에서 처음 켰으면 그 세션 고유의 표시가 새 claude 로 물려 가
// 기록을 남기지 않거나(CLAUDE_CODE_CHILD_SESSION → 「Transcript saving is off」) 다른 세션의 통로 · 토큰 · IDE 포트를 쥔다(실측: -L 시험 서버, 2026-11-20).
// 세션마다 다른 값만 지운다(아래 목록) — CLAUDE_CONFIG_DIR(다른 계정) · 사용자가 일부러 둔 설정(CLAUDE_CODE_USE_BEDROCK 등)은 그대로
export const SESSION_ENV = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_SSE_PORT', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_EXECPATH', 'CLAUDE_PID'];
const withoutSessionEnv = (command) => ['/usr/bin/env', ...SESSION_ENV.flatMap((k) => ['-u', k]), ...command];
// mark: 우리가 여는 터미널의 표식 { id, info } — 같은 명령 묶음에서 달아 「표식 없는 채로 떠 있는」 틈이 없다
export async function newSession({ name, cwd, command, mark }) {
  const { stdout } = await inLine('', () => exec('tmux', ['new-session', '-d', '-P', '-F', '#{pane_id}', '-s', name, '-c', literal(cwd), '-x', '200', '-y', '50', '--', ...withoutSessionEnv(command).map(literal), ...(mark ? [';', 'set-option', '-p', '@ad_term', mark.id, ';', 'set-option', '-p', '@ad_info', mark.info] : [])]));
  return stdout.trim();
}

// 우리 터미널 하나를 끝내기 · 이름 바꾸기. 표식이 그대로인지를 tmux 안에서 같이 확인한다 — 우리가 보고 나서 명령이 닿기 전에
// 창이 닫히고 다른 창이 그 자리에 있어도 건드리지 않게. 돌려줌: 했으면 true, 그 터미널이 없으면 false
async function ifMarked(target, id, command) {
  try {
    const { stdout } = await tm(target, (t) => ['if-shell', '-F', '-t', t, `#{==:#{@ad_term},${id}}`, command(t), 'display-message -p gone']);
    return stdout.trim() !== 'gone';
  } catch (e) {
    if (/can't find/.test(e.stderr ?? '') || serverDown(e)) return false;
    throw e;
  }
}
export const closeTerm = (target, id) => inLine(target, () => ifMarked(target, id, (t) => `kill-pane -t ${t}`));
export const renameTerm = (target, id, info) => ifMarked(target, id, (t) => `set-option -p -t ${t} @ad_info ${info}`);
