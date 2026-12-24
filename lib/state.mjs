// 화면에 보낼 상태 한 장(세션 목록 · 세션 사이 메시지 · 계정 한도)을 2초마다 조립한다.
// 예전엔 server.mjs 의 170줄 buildState 하나였다 → 하는 일마다 함수로 나눴다(아래 buildState 가 차례대로 부름):
//   기록 파일 + 떠 있는 프로세스 짝짓기(matchProcesses) → 세션 카드(sessionsFromRecords · orphanSessions)
//   → 화면 선택창 확인(dialogPass) → 세션 사이 메시지(buildLinks) → 상태줄 값 덮어쓰기(mergeStatusline)
// 틱 사이 기억이 있는 선택창 감시 · 세션 사이 메시지는 lib/dialog-watch.mjs · lib/peer-links.mjs 에 있다
import os from 'node:os';
import path from 'node:path';
import { HOME } from './paths.mjs';
import { createLru } from './lru.mjs';
import { hasDialog } from './dialog.mjs';
import { createDialogWatch } from './dialog-watch.mjs';
import { createPeerLinks } from './peer-links.mjs';
import { accountLabel, socketLabel } from './accounts.mjs';
import { createHeat } from './proc-load.mjs';
import { createSysload } from './sysload.mjs';
import { models, LATEST } from './models.mjs';
import { createTermSessions, TERM_TOOL } from './term-sessions.mjs';

const WORKING_GRACE_MS = 8000; // 기록이 막 바뀐 세션은 작업 중으로 본다
const STALE_MS = 15 * 60_000; // 15분 넘게 기록이 없으면 작업 중이 아니라 대기로 본다
const LIVE_LAG_MS = 60_000; // 공식 상태가 대기인데 기록은 턴이 열린 채 이만큼 안에 바뀌었으면 작업 중(아래)
const ENDED_HOURS = 24; // 종료된 세션은 최근 24시간만 목록에(예전엔 6시간~7일을 골랐다 — 간추리기 B1)

// 공식 목록의 PID 가 정말 그 세션의 프로세스인지: 세션 파일의 procStart(ps lstart 꼴 — UTC 로 적힘, 로컬로 적힌 것도 받아 줌)와 지금 그 PID 의
// 켜진 시각(ps)이 2분 넘게 다르면 세션은 끝났고 PID 만 다른 프로그램이 재사용한 것(호환성 검토 C11). 둘 중 하나라도 모르면 살아 있다고 본다
export function samePidStart(procStart, startMs) {
  if (!procStart || !startMs) return true;
  const near = (ms) => Number.isFinite(ms) && Math.abs(ms - startMs) < 120_000;
  return near(Date.parse(`${procStart} UTC`)) || near(Date.parse(procStart));
}

// 기록 파일(scanned)과 떠 있는 프로세스를 잇는다 → alive(세션 key → 프로세스), orphans(짝 없는 프로세스). byId = 도구별 어댑터(cwdKey).
// startOf = PID → 켜진 시각(lib/procs.mjs, 없으면 재사용 확인을 건너뜀)
export function matchProcesses(liveLists, procs, scanned, byId, startOf = new Map()) {
  // 도구가 공식 목록을 주면(claude agents --json) 그걸 정답으로 쓴다.
  const alive = new Map();
  const orphans = [];
  for (const [a, list] of liveLists) {
    if (!list) continue;
    for (const x of list) {
      if (!samePidStart(x.procStart, startOf.get(x.pid))) continue; // PID 재사용 — 끝난 세션
      const proc = procs.find((p) => p.pid === x.pid);
      if (proc) {
        proc.live = x;
        proc.resumeId = x.sessionId;
        proc.cwd ??= x.cwd ?? null;
      } else alive.set(`${a.id}:${x.sessionId}`, { pid: x.pid, tool: a.id, etime: null, ide: false, live: x, cwd: x.cwd ?? null });
    }
  }
  // 그 외: --resume ID 가 있으면 그것. 없으면 같은 작업 폴더에서, 프로세스가 켜진 뒤에 만들어진 세션 중
  // 가장 최근에 쓰인 것. 같은 폴더에 세션이 여러 개 떠 있을 수 있어 늦게 켜진 프로세스부터 고른다.
  for (const p of procs.filter((p) => p.resumeId)) alive.set(`${p.tool}:${p.resumeId}`, p);
  for (const p of procs.filter((p) => !p.resumeId).sort((a, b) => b.startMs - a.startMs)) {
    const key = p.cwd ? byId[p.tool].cwdKey(p.cwd) : null;
    const pick = scanned
      .filter((s) => s.tool === p.tool && key && s.cwdKey === key && !alive.has(s.key))
      .filter((s) => !s.birthtimeMs || s.birthtimeMs >= p.startMs - 120_000)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    if (pick) alive.set(pick.key, p);
    else orphans.push(p);
  }
  return { alive, orphans };
}

// 상태줄 다리가 준 정확한 대화 창 값이 있으면 기록에서 추정한 값을 덮어쓴다
export function mergeStatusline(sessions, status) {
  for (const s of sessions) {
    const cw = status.bySession.get(s.id)?.context_window;
    const size = cw?.context_window_size ?? cw?.size ?? null;
    // 막 다시 연 세션은 상태줄 값이 0 으로 올 수 있다 → 그땐 기록에서 읽은 값을 그대로 쓴다
    if (cw?.used_percentage != null && size && (cw.used_percentage > 0 || !s.context)) {
      const cu = cw.current_usage;
      const used = cu ? (cu.input_tokens ?? 0) + (cu.cache_read_input_tokens ?? 0) + (cu.cache_creation_input_tokens ?? 0) : Math.round((cw.used_percentage / 100) * size);
      s.context = { used, window: size, percent: Math.round(cw.used_percentage) };
    }
  }
}

/**
 * deps:
 *   demo, demoState()          데모면 가짜 상태
 *   adapters, tmux             어댑터 목록 · lib/tmux.mjs(findPane · capture)
 *   processes                  lib/procs.mjs(processes(sig) · panes(sig))
 *   spawned                    대시보드에서 연 세션 이름(기록 파일이 생기기 전 표시용) · 첫 프롬프트 상태(lib/spawn.mjs createSpawned)
 *   readDefaultModel()         대화 창 크기 추정(기본 모델이 1M 인지)
 *   readStatus(), usageState(status)   상태줄 다리 파일(세션별 대화 창 · 계정 한도)
 *   keepCaches(listed)         목록에서 빠진 세션의 다른 캐시(기록) 정리
 */
export function createStateBuilder(d) {
  const byId = Object.fromEntries(d.adapters.map((a) => [a.id, a]));
  const { dialogPass, dialogIssues } = createDialogWatch({ tmux: d.tmux }); // 선택창(lib/dialog-watch.mjs)
  const { buildLinks } = createPeerLinks({ adapters: d.adapters }); // 세션 사이 메시지(lib/peer-links.mjs)

  function projectName(cwd, s) {
    if (cwd) return cwd === HOME ? '~ (홈)' : path.basename(cwd);
    if (s?.cwdKey && s.cwdKey === byId[s.tool].cwdKey(HOME)) return '~ (홈)';
    return s?.cwdKey ?? '(알 수 없음)';
  }

  // 목록 세션마다 2초마다 쓰인다. 목록에서 빠진 세션은 5분 뒤 정리(buildState 끝에서), 상한은 넉넉히
  const describeCache = createLru({ max: 300 }); // file → { size, mtimeMs, value }
  async function describe(s) {
    const hit = describeCache.get(s.file);
    if (hit && hit.size === s.size && hit.mtimeMs === s.mtimeMs) return hit.value;
    const value = await byId[s.tool].describe(s);
    describeCache.set(s.file, { size: s.size, mtimeMs: s.mtimeMs, value });
    return value;
  }

  // 대화 창(컨텍스트) 사용량. 창 크기는 기록에 없어서 추정한다: 이미 20만을 넘었거나, 기본 모델이 1M 설정이고 같은 계열이면 1M, 아니면 20만.
  function contextInfo(x) {
    if (x.contextUsed == null) return null;
    let window = x.contextWindow ?? null;
    if (!window) {
      const def = d.readDefaultModel().value ?? '';
      const fam = models.alias(x.model);
      window = x.contextUsed > 200_000 || (def.includes('[1m]') && fam && models.alias(def) === fam) ? 1_000_000 : 200_000;
    }
    return { used: x.contextUsed, window, percent: Math.min(100, Math.round((x.contextUsed / window) * 100)) };
  }

  // 기록 파일이 있는 세션의 카드
  async function sessionsFromRecords(chosen, alive, paneOf, now, sinceMs) {
    const sessions = [];
    for (const s of chosen) {
      const x = await describe(s).catch(() => null);
      if (!x) continue;
      const proc = alive.get(s.key) ?? null;
      let status = 'ended';
      // 파일 수정 시각은 메타데이터 갱신으로도 바뀌므로, 마지막 대화 기록 시각으로 판단한다.
      const activeMs = Date.parse(x.lastAt) || s.mtimeMs;
      // 공식 상태(~/.claude/sessions/<pid>.json)가 우선. 다만 그 파일이 「대기」인데 기록은 턴이 열린 채 막 쓰이는 중이면 작업 중 —
      // 실사용(0.1.29): 도구를 매초 부르는 세션이 목록 · 조직도에 「대기」로 남았다(공식 상태 파일이 늦거나 안 바뀌는 때가 있음)
      if (proc?.live) status = proc.live.status === 'idle' && x.turnState === 'working' && now - activeMs < LIVE_LAG_MS ? 'working' : proc.live.status;
      else if (proc) status = (x.turnState === 'working' && now - activeMs < STALE_MS) || now - activeMs < WORKING_GRACE_MS ? 'working' : 'idle';
      sessions.push({
        key: s.key,
        tool: s.tool,
        id: s.id,
        title: (x.named ? x.title : proc?.live?.name) || x.title,
        named: x.named || Boolean(proc?.live?.name),
        cwd: x.cwd,
        currentDir: x.currentDir ?? x.cwd,
        project: projectName(x.cwd, s),
        status,
        pid: proc?.pid ?? null,
        startedAt: proc?.startMs ? new Date(proc.startMs).toISOString() : null, // 켜진 시각 한 번만 — 경과 시간(etime)은 스캔마다 바뀌어 매번 전체를 다시 보냈다(점검 P1)
        ide: proc?.ide ?? false,
        tmux: status === 'ended' ? null : paneOf(proc?.pid),
        waitingFor: proc?.live?.waitingFor ?? null,
        background: proc?.live?.background ?? false,
        lastPrompt: x.lastPrompt,
        lastPromptAt: x.lastPromptAt,
        lastPromptFrom: x.lastPromptFrom ?? null,
        turnClipped: x.turnClipped ?? false, // 마지막 턴 시작이 기록 끝에서 8MB 넘게 앞이라 못 읽음
        lastTool: x.lastTool,
        model: x.model ?? null,
        context: contextInfo(x),
        lastAt: x.lastAt ?? new Date(s.mtimeMs).toISOString(),
        sizeMB: Math.round((s.size / 1048576) * 10) / 10,
        subagents: (x.subagents ?? []).filter((a) => a.mtimeMs >= sinceMs),
        ...(s.configDir ? { configDir: s.configDir, account: accountLabel(s.configDir) } : {}), // 기본이 아닌 계정(DASHBOARD_CLAUDE_DIRS)만 — 카드 꼬리표 · 다시 열기
      });
    }
    return sessions;
  }

  // 떠 있는데 아직 기록 파일이 없는 세션(막 띄워서 폴더 신뢰 확인 중이거나 첫 프롬프트 전)의 카드
  async function orphanSessions(orphans, paneOf, now) {
    const out = [];
    for (const p of orphans) {
      const pane = paneOf(p.pid);
      // 화면에 확인 창이 떠 있는지는 tmux 화면을 직접 봐야 안다
      let waiting = false;
      if (pane) {
        const screen = await d.tmux.capture(pane.target, 30).catch(() => '');
        waiting = hasDialog(screen);
      }
      out.push({
        key: p.key ?? `${p.tool}:pid-${p.pid}`,
        tool: p.tool,
        id: p.key ? p.key.split(':')[1] : `pid-${p.pid}`,
        title: d.spawned.names.get(p.key) ?? (p.cwd ? `${path.basename(p.cwd)} (기록 없음)` : `PID ${p.pid}`),
        named: d.spawned.names.has(p.key),
        cwd: p.cwd,
        project: projectName(p.cwd),
        status: waiting ? 'waiting' : 'idle',
        // 첫 프롬프트를 들고 기다리는 중이면 「확인 뒤 보낸다」고 알려 준다 — 사용자가 다시 치지 않게
        waitingFor: waiting ? (d.spawned.isPending(p.key) ? '신뢰 확인을 기다리는 중 — 첫 메시지는 확인 뒤 보내요' : '시작 확인') : null,
        pid: p.pid,
        startedAt: p.startMs ? new Date(p.startMs).toISOString() : null,
        ide: p.ide,
        tmux: pane,
        lastAt: new Date(now).toISOString(),
        subagents: [],
        orphan: true,
      });
    }
    return out;
  }

  // 창을 모르는 세션(unplaced): 부모 중에 tmux 가 있는데 창 목록에 없거나(목록 읽기 실패) ps 에 아직 없는 새 세션 — 잠긴 터미널에서 막 켠 것일 수
  // 있어 알 때까지 잠긴 쪽으로 둔다(lib/session-lock.mjs). 한 번이라도 자리를 안 세션은 이 표시를 달지 않는다
  let placed = new Map(); // key → pid
  let lastProcs = null, procsAt = 0; // 프로세스 목록을 새로 읽은 틱의 시각
  function markUnplaced(sessions, { parentOf, usage }) {
    const next = new Map();
    for (const s of sessions) {
      if (!s.pid) continue;
      let cur = s.pid, unknown = !parentOf.has(s.pid);
      for (let i = 0; !s.tmux && !unknown && cur > 1 && i < 20; i += 1) { cur = parentOf.get(cur); unknown = /^tmux/.test(usage?.get(cur)?.exe ?? ''); }
      if (!s.tmux && unknown && placed.get(s.key) !== s.pid) s.unplaced = true;
      else next.set(s.key, s.pid);
    }
    placed = next;
  }

  const attachTerms = createTermSessions(); // 대시보드에서 연 터미널(lib/term-sessions.mjs)

  // CPU · 메모리(다음 계획 6): 세션별은 procs 의 ps 결과로(lib/proc-load.mjs), 꼬리표는 두 번 연속 규칙(createHeat), 전체는 10초마다(lib/sysload.mjs)
  const heat = createHeat();
  const sysload = d.sysload ?? createSysload();
  function attachLoad(sessions, { loadOf, loadSeq }) {
    for (const s of sessions) {
      const l = s.pid && s.status !== 'ended' ? loadOf?.(s.pid) : null;
      if (l) s.load = { ...l, hot: heat(s.key, l, loadSeq) };
    }
  }

  // 모델: 고를 수 있는 별칭 목록(claude --help 에서 읽은 것 ∪ 기본, lib/models.mjs) · modelIds 는 「새 작업」 셀렉트의 「Opus 5.6」 판 번호 — 데모 · 실제 같은 규칙
  const withModels = (st) => ({ ...st, models: models.list(), modelIds: LATEST });

  async function buildState() {
    if (d.demo) return withModels(d.demoState());
    const now = Date.now();
    const sinceMs = now - ENDED_HOURS * 3600_000;
    const adapters = d.adapters;
    // 떠 있는 세션 목록(빠름)을 먼저 읽고, 그 구성이 그대로면 프로세스·tmux 목록은 6초 동안 재사용한다
    const liveLists = await Promise.all(adapters.filter((a) => a.liveSessions).map(async (a) => [a, await a.liveSessions()]));
    const liveSig = liveLists.map(([a, l]) => `${a.id}:${(l ?? []).map((x) => x.pid).sort().join(',')}`).join('|');
    const scanned = (await Promise.all(adapters.map(async (a) => (await a.scan()).map((s) => ({ ...s, tool: a.id, key: `${a.id}:${s.id}` }))))).flat();
    // 떠 있는 줄 몰랐던 기록이 막 쓰였으면 다시 읽는다 — 공식 목록이 없는 도구(codex)가 6초 묵은 목록 때문에 「끝난 세션」(창 모름)으로 먼저 나가지 않게
    if (scanned.some((s) => s.mtimeMs > procsAt && !placed.has(s.key))) d.processes.invalidate?.();
    const [cachedProcs, panes] = await Promise.all([d.processes.processes(liveSig), d.processes.panes(liveSig)]);
    if (cachedProcs !== lastProcs) { lastProcs = cachedProcs; procsAt = now; }
    // 캐시를 그대로 고치지 않도록 복사해서 쓴다
    const procs = cachedProcs.procs.map((p) => ({ ...p }));
    const { parentOf, startOf } = cachedProcs;

    // 작업 폴더 열쇠를 스캔 단계에서 못 얻는 도구(codex)는 최근 세션만 미리 읽어 채운다.
    await Promise.all(
      scanned.filter((s) => !s.cwdKey && s.mtimeMs >= sinceMs).map(async (s) => (s.cwdKey = (await describe(s).catch(() => null))?.cwdKey ?? null)),
    );

    const { alive, orphans } = matchProcesses(liveLists, procs, scanned, byId, startOf);
    const paneOf = (pid) => {
      const pane = pid ? d.tmux.findPane(pid, panes, parentOf) : null;
      return pane ? { target: pane.target, session: pane.session, ...(pane.socket ? { socket: socketLabel(pane.socket) } : {}) } : null; // 기본이 아닌 tmux 서버면 소켓 이름(카드 꼬리표)
    };

    const chosen = scanned.filter((s) => s.mtimeMs >= sinceMs || alive.has(s.key));
    const sessions = await sessionsFromRecords(chosen, alive, paneOf, now, sinceMs);
    const known = new Set(sessions.map((s) => s.key));
    for (const [key, p] of alive) if (!known.has(key) && p.pid) orphans.push({ ...p, key });
    sessions.push(...(await orphanSessions(orphans, paneOf, now)));

    markUnplaced(sessions, cachedProcs);
    await dialogPass(sessions);
    const byRecent = (a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt);
    sessions.sort(byRecent);
    // 목록에서 빠진(종료 기간이 지난) 세션의 캐시는 5분 안 쓰면 정리 — 오늘 한 일 · 전체 검색에서 막 연 세션은 잠깐 남긴다
    const listed = new Set(chosen.map((s) => s.file));
    describeCache.keep(listed, 5 * 60_000);
    d.keepCaches(listed);
    const links = await buildLinks(chosen, sessions, alive, sinceMs);
    const status = d.readStatus();
    mergeStatusline(sessions, status);
    sessions.push(...attachTerms(sessions, panes, { now, projectName })); // 터미널은 맨 뒤에 — 선택창 · 메시지 잇기는 에이전트만
    attachLoad(sessions, cachedProcs);
    sessions.sort(byRecent);
    return withModels({ links, firstPrompts: d.spawned.failedList(), usage: d.usageState(status), sysload: sysload(), generatedAt: new Date(now).toISOString(), host: os.hostname(), home: HOME, tools: [...adapters.map((a) => ({ id: a.id, label: a.label, mark: a.mark ?? a.label[0] })), TERM_TOOL], sessions });
  }

  return { buildState, projectName, dialogIssues };
}
