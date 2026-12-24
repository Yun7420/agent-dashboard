// 대시보드에서 연 일반 터미널(로그인 셸)을 세션으로 다룬다. 어댑터가 아니다 — 기록 파일이 없고, 아는 것은 tmux 창 하나뿐이라서.
// 무엇이 우리 터미널인지는 그 tmux 창에 단 표식(@ad_term 번호 · @ad_info 이름과 폴더)으로만 안다 → 서버를 다시 켜도 그대로 보이고,
// 사용자가 따로 띄운 셸은 표식이 없어 목록에 나오지 않는다. 그 안에서 claude · codex 를 켜면 터미널 카드는 접고 에이전트 카드 하나만 보인다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, isInside } from './paths.mjs';
import { sessionName } from './validate.mjs';
import { TERM_PREFIX } from './session-lock.mjs';

export const TERM_TOOL = { id: 'term', label: 'Terminal', mark: '>' };
const ID_RE = /^[0-9a-f]{12}$/;

// 이름 · 폴더는 base64url 로 적는다: tmux 가 읽는 형식 문자(#{…} · #(명령))나 구분자가 값에 섞여도 글자 그대로 돌아온다
export const packInfo = (info) => Buffer.from(JSON.stringify(info)).toString('base64url');
export function readMark(pane) {
  if (pane.socket || !ID_RE.test(pane.termId ?? '')) return null; // 우리는 기본 tmux 서버에만 연다
  try {
    const { name, cwd, sh, at } = JSON.parse(Buffer.from(pane.termInfo, 'base64url').toString('utf8'));
    if (sessionName(name) !== name || typeof cwd !== 'string' || !path.isAbsolute(cwd) || !isInside(HOME, cwd) || typeof sh !== 'string' || !Number.isFinite(at)) return null;
    return { id: pane.termId, name, cwd, sh, at };
  } catch { return null; }
}

// 로그인 셸. 절대 경로이고 실행할 수 있을 때만 쓰고, 아니면 /bin/zsh. -l(로그인 셸로 켜기)은 받는 것이 확인된 셸에만 붙인다
const LOGIN_FLAG = new Set(['zsh', 'bash', 'fish', 'ksh', 'tcsh', 'csh', 'sh', 'dash']);
export function loginShell(shell = os.userInfo().shell) {
  let bin = '/bin/zsh';
  try { if (path.isAbsolute(shell ?? '') && fs.statSync(shell).isFile()) { fs.accessSync(shell, fs.constants.X_OK); bin = shell; } } catch { /* 없거나 실행할 수 없음 */ }
  return { command: LOGIN_FLAG.has(path.basename(bin)) ? [bin, '-l'] : [bin], sh: path.basename(bin) };
}

// 새 터미널의 번호 · 이름(폴더 이름, 이미 있으면 「이름 2」) · 명령
export function newTerm({ cwd, panes, now = Date.now(), shell = loginShell() }) {
  const used = new Set(panes.map(readMark).filter(Boolean).map((m) => m.name));
  const base = sessionName([...path.basename(cwd)].slice(0, 50).join('')) ?? 'terminal';
  let name = base;
  for (let n = 2; used.has(name); n += 1) name = `${base} ${n}`;
  return { id: crypto.randomBytes(6).toString('hex'), info: { name, cwd, sh: shell.sh, at: now }, command: shell.command };
}

// 셸이 앞에 있으면 대기, 다른 명령이 앞에서 돌면 작업 중(tmux 가 주는 이름만 — 화면 글은 보지 않는다). sh 는 실제 이름(bash · dash)으로 나온다
const atPrompt = (cmd, sh) => { const c = String(cmd ?? '').replace(/^-/, ''); return !c || c === sh || (sh === 'sh' && (c === 'bash' || c === 'dash')); };

export function createTermSessions() {
  let changed = new Map(); // 번호 → { status, at } — 마지막으로 상태가 바뀐 때(서버를 다시 켜면 연 때부터)
  // 에이전트 카드(agents)에는 도는 창의 터미널(term)을 붙이고, 에이전트가 없는 터미널의 카드를 돌려준다
  return function attach(agents, panes, { now, projectName }) {
    const marks = new Map();
    for (const p of panes) { const m = readMark(p); if (m) marks.set(p.target, { ...m, pane: p }); }
    const busy = new Set();
    for (const s of agents) {
      const m = s.tmux && marks.get(s.tmux.target);
      if (m) { s.term = { id: m.id, name: m.name }; busy.add(m.id); }
    }
    const next = new Map(), out = [];
    for (const { id, name, cwd, sh, at, pane } of marks.values()) {
      const status = !busy.has(id) && atPrompt(pane.command, sh) ? 'idle' : 'working';
      const prev = changed.get(id);
      const since = prev?.status === status ? prev.at : prev ? now : at;
      next.set(id, { status, at: since });
      if (busy.has(id)) continue;
      out.push({
        key: `${TERM_PREFIX}${id}`, tool: TERM_TOOL.id, id, title: name, named: true, cwd, currentDir: cwd, project: projectName(cwd), status,
        pid: pane.pid, startedAt: new Date(at).toISOString(), tmux: { target: pane.target, session: pane.session }, term: { id, name },
        lastAt: new Date(since).toISOString(), subagents: [],
      });
    }
    changed = next;
    return out;
  };
}
