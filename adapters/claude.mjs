// Claude Code — 세션 기록: ~/.claude/projects/<작업폴더를 - 로 바꾼 이름>/<세션ID>.jsonl
// 서브에이전트: <세션ID>/subagents/agent-*.jsonl (+ .meta.json), 이름(/rename): <세션ID>/custom-title.json

import fsp from 'node:fs/promises';
import path from 'node:path';
import { clip, findHeadLine, mapLimit, parse, readJsonOrNull, readTailLines, statOrNull } from '../lib/util.mjs';
import { createLru } from '../lib/lru.mjs';
import { CLAUDE_DIR } from '../lib/paths.mjs';
import { ACCOUNTS } from '../lib/accounts.mjs';
import { createIncremental, findTurnStart, newTurns, addTurnEvent } from '../lib/history-core.mjs';
import { usageOf, contextOf, DROP } from '../lib/usage.mjs';
// 이 어댑터의 조각들(adapters/claude/). 밖(서버 · lib)은 이 파일만 부른다
import { peerBody, turnStart } from './claude/prompts.mjs';
import { historyEvents } from './claude/turns.mjs';
import { collectChange, attachResult, trackPending } from './claude/changes.mjs';
import { createLiveSessions } from './claude/live.mjs';
import { daySummary } from './claude/day.mjs';
import { newRecordCount, watchRecordLine, formatIssues } from './claude/format.mjs';
import { readRules } from './claude/rules.mjs';
export { unknownStatuses } from './claude/live.mjs'; // 환경 점검 「세션 상태 값」 줄(server.mjs → lib/env.mjs)

// 기본 계정 + 설정한 다른 계정 폴더(DASHBOARD_CLAUDE_DIRS, lib/accounts.mjs). 세션 ID 는 UUID 라 계정이 달라도 열쇠(claude:<ID>)가 겹치지 않는다
const DIRS = ACCOUNTS.claudeDirs;
const encodeCwd = (cwd) => cwd.replace(/[^a-zA-Z0-9]/g, '-');

// 세션끼리 주고받은 메시지(SendMessage). 받는 쪽 기록에
//   <cross-session-message from="uds:/tmp/cc-socks/<보낸 PID>.sock" from-name="<보낸 세션 이름>">본문</cross-session-message>
// 로 남는다. 큰 파일을 매번 다 읽지 않게, 읽은 위치(offset)부터 새로 붙은 부분만 읽는다.
const PEER_RE = /<cross-session-message from="([^"]*)" from-name="([^"]*)"[^>]*>([\s\S]*?)<\/cross-session-message>/g;
const subagentCache = createLru({ max: 2000, ttlMs: 30 * 60_000 }); // 서브에이전트 파일 → { mtimeMs, size, meta, endTurn }
export const subagentStats = { reads: 0 }; // 테스트용: 메타 · 끝을 몇 번 읽었는지
const startCwd = createLru({ max: 500, ttlMs: 24 * 3600_000 }); // file → 세션을 시작한 폴더(짧은 글자라 넉넉히)

function peerTexts(d) {
  const a = d.attachment;
  if (a?.type === 'queued_command' && typeof a.prompt === 'string') return [a.prompt];
  if (d.type === 'user' && !d.isCompactSummary) { // 요약이 옮겨 적은 메시지는 새 메시지가 아니다
    const c = d.message?.content;
    if (typeof c === 'string') return [c];
    if (Array.isArray(c)) return c.filter((x) => x.type === 'text').map((x) => x.text);
  }
  return [];
}

// 떠 있는 세션 공식 목록: 계정 폴더마다(다른 계정은 claude agents 로 가지 않음). 기본이 null(옛 버전)이면 추정 방식 그대로
const lives = DIRS.map((dir) => (dir === CLAUDE_DIR ? createLiveSessions() : createLiveSessions({ dir: path.join(dir, 'sessions'), fallback: false })));
async function liveSessions() {
  const [main, ...extra] = await Promise.all(lives.map((f) => f()));
  return main === null ? null : [...main, ...extra.flat()];
}

// ---------- 세션 상태(describe): 마지막 턴부터, 새로 붙은 줄만 ----------
// 예전엔 끝 256KB 만 읽어서, 마지막 요청 뒤에 큰 출력(스크린샷 · 긴 로그)이 쌓이면 요청 · 이번 턴 변경 목록을 잃었다.
// 처음 한 번은 뒤에서부터 256KB → 512KB → … 넓혀 가며 마지막 턴 시작 줄을 찾고(상한 8MB), 그 뒤로는 파일별 상태에 새 줄만 더한다.
export const describeStats = { reads: 0, scans: 0 }; // 테스트용: 파일을 몇 번 읽었는지 · 마지막 턴 시작을 몇 번 찾았는지
const isTurnStartLine = (line) => line.includes('"type":"user"') && Boolean(turnStart(parse(line) ?? {}));

const newDescribeState = () => ({
  currentDir: null, aiTitle: null, titlePrompt: null, lastPrompt: null, lastPromptAt: null, lastPromptFrom: null,
  lastText: null, lastTool: null, turnState: 'idle', lastAt: null, model: null, contextUsed: null,
  changes: { edits: [], commands: [] }, pending: new Map(),
});
// 로컬 명령(/compact · /model …)의 결과 줄 — 모델이 답하지 않는 명령이라 이 줄이 그 턴의 끝이다.
// 예전엔 명령 줄이 턴을 열고 닫는 줄이 없어 작업 중으로 남아, 공식 상태가 대기여도 1분 보정(lib/state.mjs LIVE_LAG_MS)이 작업 중으로 덮었다(실사용 0.1.33 /compact)
// 돌려줌: 결과 글(아니면 null)
const localOut = (d) => {
  if (d.type !== 'user' || d.isSidechain) return null;
  const c = d.message?.content, text = typeof c === 'string' ? c : Array.isArray(c) ? (c.find((x) => x.type === 'text')?.text ?? '') : '';
  return text.trimStart().startsWith('<local-command-stdout>') ? text : null;
};
function applyLine(st, d) {
  // 압축 경계: 그 앞 도구 호출은 끝났거나 버려진 것 — 승인 카드 · 작업 중 도구로 넘어오지 않게
  if (d.type === 'system' && d.subtype === 'compact_boundary') st.pending.clear();
  trackPending(d, st.pending);
  if (d.cwd) st.currentDir = d.cwd;
  if (d.type === 'ai-title') st.aiTitle = d.aiTitle;
  if (d.timestamp) st.lastAt = d.timestamp;
  const t = turnStart(d);
  const out = localOut(d), named = out?.match(/Set model to `([^`\n]{1,60})`/)?.[1];
  if (named) st.model = named; // /model 결과의 표시 이름(「Fable 5.1」) — 다음 답 전에도 바뀐 모델이 보이게. 못 읽는 꼴이면 그대로(다음 답의 model 이 우선)
  // 중단(Esc) 줄은 요청이 아니라 턴 끝 — 작업 중으로 남으면 공식 상태(대기)와 엇갈렸다(lib/state.mjs). 마지막 요청은 그대로
  if (t?.prompt.startsWith('[Request interrupted') || out) st.turnState = 'idle';
  else if (t) {
    st.lastPrompt = t.prompt;
    st.lastPromptAt = d.timestamp;
    st.lastPromptFrom = t.from; // 다른 세션이 보낸 메시지로 시작한 턴이면 { kind: 'peer', name }
    if (!t.from && !t.prompt.startsWith('/')) st.titlePrompt = t.prompt; // 제목은 사람이 친 요청으로만
    st.turnState = 'working';
    st.changes = { edits: [], commands: [] }; // 새 요청이 오면 이번 턴 변경 목록을 새로 시작
  } else if (d.type === 'user' && Array.isArray(d.message?.content) && !d.isSidechain) {
    st.turnState = 'working'; // 도구 결과가 막 돌아옴 → 다음 응답 생성 중
    attachResult(d, st.changes);
  } else if (d.type === 'assistant' && !d.isSidechain) {
    if (d.message?.model && !d.message.model.startsWith('<')) st.model = d.message.model;
    // 이번 답변을 만들 때 읽은 토큰 = 지금 대화 창에 들어 있는 양
    // 합성 응답(model <synthetic> · 중단 · API 오류)은 usage 가 모두 0 이라 건너뛴다 — 대화 창이 0% 로 보이지 않게(usageOf 가 null)
    const u = usageOf(d);
    if (u) st.contextUsed = contextOf(u);
    for (const c of d.message?.content ?? []) {
      if (c.type === 'tool_use') {
        st.lastTool = c.name;
        collectChange(c, d.timestamp, st.changes);
      }
      if (c.type === 'text' && c.text?.trim()) st.lastText = c.text.trim();
    }
    st.turnState = d.message?.stop_reason === 'end_turn' ? 'idle' : 'working';
  }
  // 아주 긴 턴에서도 기억이 끝없이 늘지 않게(화면에는 마지막 40 · 20개만 보낸다)
  if (st.changes.edits.length > 200) st.changes.edits = st.changes.edits.slice(-80);
  if (st.changes.commands.length > 100) st.changes.commands = st.changes.commands.slice(-40);
}

// 이번 턴 상태: 마지막 턴 시작(사람 요청 · 다른 세션 메시지)부터 읽고, 그 뒤로는 새로 붙은 줄만 더한다(lib/history-core.mjs)
const describeReader = createIncremental({
  name: 'describe',
  max: 300,
  async start(file, size) {
    describeStats.scans += 1;
    return findTurnStart(file, size, isTurnStartLine);
  },
  init: (found) => ({ clipped: found.clipped, st: newDescribeState(), fmt: newRecordCount() }),
  onLine(c, line) {
    const d = parse(line);
    if (!d) return;
    watchRecordLine(c.fmt, d); // 형식이 바뀌었나(이미 읽는 줄로만, adapters/claude/format.mjs)
    applyLine(c.st, d);
  },
  onBatch: () => (describeStats.reads += 1),
});

// 세션 사이 메시지: 새로 붙은 줄만(서버가 오래 켜져 있어도 쌓이지 않게 200개 · 30분, 떠 있는 세션은 2초마다 쓰여 만료되지 않는다)
const peerReader = createIncremental({
  name: 'peers',
  max: 200,
  init: () => ({ msgs: [], names: new Set() }),
  onLine(c, line) {
    if (line.includes('"agent-name"')) {
      const d = parse(line);
      if (d?.agentName) c.names.add(d.agentName);
      return;
    }
    if (!line.includes('cross-session-message')) return;
    const d = parse(line);
    if (!d) return;
    for (const text of peerTexts(d)) {
      for (const m of text.matchAll(PEER_RE)) {
        c.msgs.push({ at: d.timestamp, fromAddr: m[1], fromName: m[2], fromPid: Number(m[1].match(/(\d+)\.sock$/)?.[1]) || null, text: clip(peerBody(m[3]), 300) });
      }
    }
    if (c.msgs.length > 300) c.msgs.splice(0, c.msgs.length - 300);
  },
});

// 기록 전체(요청 · 답변): 가장 큰 세션(375MB 파일, 요청 301개)도 응답 0.5MB 정도 → 최근 30개면 15MB 안쪽.
// 목록 세션 수(보통 10~30개)보다 작으면 전체 검색 때마다 처음부터 다시 읽게 되므로 30. 비워진 뒤엔 처음부터 다시 읽는다
const SEEN_MAX = 1000, SEEN_KEEP = 200; // 응답 id 기억(중복 줄 거르기용)
const historyReader = createIncremental({
  name: 'history',
  max: 30,
  // 기록을 읽는 김에 응답마다의 대화 창 토큰을 앞 응답과 견줘, 절반 넘게 줄어든 마지막 시각(자동 요약 = compactAt)만 기억한다
  // (같은 응답이 여러 줄이면 한 번만). 패널 머리 대화 창 줄의 마우스 설명이 쓴다
  init: () => ({ ...newTurns(), last: 0, compactAt: null, seen: new Set() }),
  onLine(h, line) {
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"')) return;
    const d = parse(line);
    if (!d) return;
    const u = d.isSidechain ? null : usageOf(d);
    if (u && (!u.id || !h.seen.has(u.id)) && Date.parse(d.timestamp)) {
      if (u.id) h.seen.add(u.id);
      // 같은 응답의 줄들은 붙어서 나오니 최근 id 만 기억하면 된다(긴 세션에서 끝없이 늘지 않게)
      if (h.seen.size > SEEN_MAX) h.seen = new Set([...h.seen].slice(-SEEN_KEEP));
      const v = contextOf(u);
      if (v < h.last * DROP) h.compactAt = Date.parse(d.timestamp);
      h.last = v;
    }
    for (const ev of historyEvents(d)) addTurnEvent(h, ev);
  },
});

export default {
  id: 'claude',
  label: 'Claude Code',
  mark: 'C', // 화면 범례 · 노드 · 카드의 종류 표식(머리글자 — 색만으로 가르지 않게)

  matchProcess(exeBase, command = '') {
    // 네이티브 설치는 실행 파일 이름이 claude. npm 으로 깐 옛 버전은 「node …/bin/claude」 · 「node …/claude-code/cli.js」 꼴이라 명령줄로도 본다(호환성 검토 C4).
    // `claude agents`, `claude --version` 같은 잠깐 실행되는 명령은 세션이 아니라서 뺀다
    const mine = exeBase === 'claude' || /\/bin\/claude(\s|$)/.test(command) || /claude-code\/cli\.js(\s|$)/.test(command);
    return mine && !/(?:\bclaude|cli\.js)\s+(agents|--version|-v|doctor|mcp|update|upgrade|auth|config|logs|attach|stop|kill|rm)\b/.test(command);
  },

  // configDir: 기본이 아닌 계정의 세션만(카드 꼬리표 · 다시 열 때 CLAUDE_CONFIG_DIR)
  // 폴더 읽기 · 파일 stat 은 동시에(상한 32 — 기록 3천 개에서 차례로 32ms 였다, 점검 2026-12-04). 오래된 폴더를 건너뛰지는 않는다 —
  // 폴더 mtime 은 안의 파일에 줄이 붙어도 그대로라 오래된 폴더의 떠 있는 세션을 놓칠 수 있다
  async scan() {
    const dirs = (await Promise.all(DIRS.map(async (account) => {
      const root = path.join(account, 'projects');
      return (await fsp.readdir(root).catch(() => [])).map((dir) => ({ account, root, dir }));
    }))).flat();
    const files = (await mapLimit(dirs, 32, async (d) => (await fsp.readdir(path.join(d.root, d.dir)).catch(() => [])).filter((f) => f.endsWith('.jsonl')).map((f) => ({ ...d, f })))).flat();
    const stats = await mapLimit(files, 32, (x) => statOrNull(path.join(x.root, x.dir, x.f)));
    return files.flatMap(({ account, root, dir, f }, i) => {
      const st = stats[i];
      return st ? [{ id: f.slice(0, -6), file: path.join(root, dir, f), mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs, size: st.size, ino: st.ino, cwdKey: dir, ...(account === CLAUDE_DIR ? {} : { configDir: account }) }] : [];
    });
  },

  // 공식 목록: 떠 있는 세션의 PID · 세션 ID · 상태(busy/idle/waiting)를 정확히 준다(createLiveSessions 위).
  // 이게 되면 ps · lsof 추정 대신 이걸 쓴다. 실패하면 null → 서버가 추정 방식으로 돌아간다.
  liveSessions: () => liveSessions(),

  // 프로세스(작업 폴더)와 세션 파일을 잇는 열쇠
  cwdKey: encodeCwd,

  async describe(s) {
    const c = await describeReader.read(s);
    const { currentDir, aiTitle, titlePrompt, lastPrompt, lastPromptAt, lastPromptFrom, lastText, lastTool, turnState, lastAt, model, contextUsed, changes, pending } = c.st;
    // 프로젝트는 세션을 시작한 폴더로 묶는다(중간에 cd 해도 흔들리지 않게). 바뀌지 않는 값이라 파일당 한 번만 읽는다.
    // 첫 cwd 가 나올 때까지 앞에서부터 이어 읽는다(맨 앞 스냅숏 한 줄이 수백 KB). 8MB 안에 없으면 '' 로 캐시해 매번 다시 읽지 않고 최근 폴더로 대신한다
    let cwd = startCwd.get(s.file);
    if (cwd === undefined) {
      const r = await findHeadLine(s.file, (l) => (l.includes('"cwd"') ? parse(l)?.cwd || null : null));
      cwd = r.value ?? (r.capped ? '' : undefined);
      if (cwd !== undefined) startCwd.set(s.file, cwd);
    }
    const sessionDir = path.join(path.dirname(s.file), s.id);
    const custom = (await readJsonOrNull(path.join(sessionDir, 'custom-title.json')))?.customTitle;
    cwd ||= currentDir;
    return {
      cwd,
      currentDir,
      title: custom || aiTitle || clip(titlePrompt, 40) || s.id.slice(0, 8),
      named: Boolean(custom),
      lastPrompt: clip(lastPrompt, 300),
      lastPromptAt,
      lastPromptFrom,
      lastText: clip(lastText, 8000),
      lastTool,
      pendingTool: [...pending.values()].at(-1) ?? null,
      turnState,
      lastAt,
      model,
      contextUsed,
      changes: { edits: changes.edits.slice(-40), commands: changes.commands.slice(-20) },
      turnClipped: c.clipped && !lastPromptAt, // 마지막 턴 시작이 끝에서 8MB 넘게 앞이라 못 찾음
      subagents: await this.subagents(sessionDir),
    };
  },

  async subagents(sessionDir) {
    const dir = path.join(sessionDir, 'subagents');
    const files = (await fsp.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.jsonl'));
    const out = [];
    for (const f of files) {
      const file = path.join(dir, f);
      const st = await statOrNull(file);
      if (!st) continue;
      // 메타 · 끝 32KB 읽기는 파일이 바뀌었을 때만(상태 조립이 2초마다 부른다)
      let hit = subagentCache.get(file);
      if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
        const meta = (await readJsonOrNull(file.replace(/\.jsonl$/, '.meta.json'))) ?? {};
        let endTurn = false;
        for (const l of await readTailLines(file, 32 * 1024).catch(() => [])) {
          const d = parse(l);
          if (d?.type === 'assistant') endTurn = d.message?.stop_reason === 'end_turn';
        }
        hit = { mtimeMs: st.mtimeMs, size: st.size, meta, endTurn };
        subagentStats.reads += 1;
        subagentCache.set(file, hit);
      }
      const { meta } = hit;
      let done = hit.endTurn;
      // 마지막이 도구 결과로 끝나 end_turn 이 안 남는 경우가 있어, 2분 넘게 기록이 없으면 끝난 것으로 본다
      if (Date.now() - st.mtimeMs > 120_000) done = true;
      out.push({ id: f.replace(/^agent-|\.jsonl$/g, ''), type: meta.agentType ?? 'subagent', description: meta.description ?? '', mtimeMs: st.mtimeMs, done });
    }
    return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 50); // 너무 오래 쌓인 경우만 자른다
  },

  async peers(s) {
    const c = await peerReader.read(s);
    return { msgs: c.msgs, names: [...c.names] };
  },

  async history(s) {
    return (await historyReader.read(s)).items;
  },

  // 마지막 자동 요약 시각(ms, 없으면 null) — history 와 같은 캐시 · 증분 읽기
  async lastCompact(s) {
    await this.history(s);
    return historyReader.peek(s.file)?.compactAt ?? null;
  },

  // 하루 동안 한 일(adapters/claude/day.mjs)
  daySummary,
  rules: readRules, // 「읽는 규칙」 — 기록에 남은 instructions · nested_memory(adapters/claude/rules.mjs)
  formatIssues, // 환경 점검 「기록 형식」 · 「세션 파일 형식」 줄(adapters/claude/format.mjs)
};
