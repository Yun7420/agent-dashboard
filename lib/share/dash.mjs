// 대시보드 보기 공유(폰으로 내 대시보드 보기)의 목록 스냅샷 — 본체(lib/share-api.mjs)가 지금 목록을 넘기면 여기서 필요한 것만 골라 가린다.
// 원격 보기는 보기 전용: 이 판에는 조작에 쓰일 값이 없다. 세션은 공유마다 새로 만든 불투명 id 로만 가리키고(진짜 key · cwd 는 내보내지 않음),
// 폴더는 마지막 이름 하나(「~ (홈)」)만. 잠긴 세션은 줄로 보내지 않고 상태별 개수만(id · 이름 · 도구 · 순서 · CPU 없이 — hideTitle)
import { redact } from './redact.mjs';

const STATUSES = new Set(['working', 'waiting', 'idle', 'background']);
// 원격 목록 순서: 승인 필요 → 작업 중 → 백그라운드 → 대기, 같으면 최근 것부터(직접 정렬은 원격에 뜻이 없고 잠긴 세션의 자리를 드러내서)
const RANK = { waiting: 0, working: 1, background: 2, idle: 3 };
const short = (v, n) => { const t = String(v ?? ''); return t.length > n ? `${t.slice(0, n)}…` : t; };
// 마지막 이름 하나만 — cwd 가 없으면 본체의 project 가 기록 폴더 이름(-Users-<이름>-…)이나 전체 경로(Codex)일 수 있어서(보안 검토 1).
// cwd · 경로는 마지막 조각, 기록 폴더 이름은 마지막 「-」 조각(점 · 하이픈 구분이 사라져 정확히 못 풀면 그 조각만), 홈 바로 아래 · 모름은 「—」
const HOME_DIR_RE = /^\/(?:Users|home)\/[^/]+\/?$/;
function folderOf(s) {
  if (s.project === '~ (홈)') return s.project;
  const cwd = typeof s.cwd === 'string' && s.cwd ? s.cwd : '';
  const p = cwd || (typeof s.project === 'string' ? s.project : '');
  if (!p || p.startsWith('(') || HOME_DIR_RE.test(p)) return '—';
  if (p.includes('/')) return p.split('/').filter(Boolean).pop() ?? '—';
  if (p.startsWith('-')) return p.split('-').filter(Boolean).pop() ?? '—';
  return p;
}
const win = (w) => (w && Number.isFinite(w.percent) ? { percent: Math.max(0, Math.min(100, Math.round(w.percent))), resetsAt: typeof w.resetsAt === 'number' || typeof w.resetsAt === 'string' ? w.resetsAt : null } : null);

/**
 * sessions  지금 목록(lib/state.mjs) — 끝난 세션은 빼고 떠 있는 것만
 * usage     계정 사용 한도(lib/usage-bridge.mjs usageState) — 숫자 · 시각만 옮긴다
 * idOf(key) 그 세션의 불투명 id(본체가 공유마다 만든 짝) · dropId(key) 잠긴 세션의 짝을 지운다(풀리면 새 id — 보던 사람이 같은 세션을 따라가지 못하게)
 * isLocked  잠긴 세션인지(lib/session-lock.mjs)
 * names     더 가릴 낱말(이 Mac 사용자 · 호스트 이름)
 * links     세션 사이 메시지(lib/peer-links — { from, to, count, … }) — 방향별 개수만 옮긴다(시각 · 글 없음)
 * sys       컴퓨터 전체 CPU · 메모리(lib/sysload — 머리 칩) — 숫자와 압력 한 단어만
 */
export function buildDashSnapshot({ sessions, usage, links = [], sys = null, idOf, dropId = () => {}, isLocked = () => false, names = [] }) {
  const shown = new Map(); // 판에 줄이 있는 세션 key → id(화살표는 양쪽 다 여기 있을 때만)
  const out = [];
  const locked = {}; // 상태 → 개수
  for (const s of sessions ?? []) {
    if (s.status === 'ended') continue;
    const status = STATUSES.has(s.status) ? s.status : 'idle';
    if (isLocked(s)) { dropId(s.key); locked[status] = (locked[status] ?? 0) + 1; continue; }
    const id = idOf(s.key);
    shown.set(s.key, id);
    // 서브에이전트는 개수만(이름 · 종류 · 설명 없음) — 둘 다 0 이면 필드 없음
    const subs = Array.isArray(s.subagents) ? s.subagents : [];
    const done = subs.filter((a) => a?.done).length, running = subs.length - done;
    out.push({ id, status, ...(subs.length ? { subs: { running, done } } : {}), tool: s.tool === 'codex' ? 'codex' : 'claude', title: short(redact(s.title, names), 120), folder: short(redact(folderOf(s), names), 80), lastAt: typeof s.lastAt === 'string' ? s.lastAt : null, waiting: status === 'waiting', cpu: Number.isFinite(s.load?.cpu) ? Math.round(s.load.cpu) : null, mem: Number.isFinite(s.load?.mem) ? Math.round(s.load.mem) : null }); // cpu %(코어 하나 = 100) · mem 바이트 — 글자는 보기 페이지가
  }
  out.sort((a, b) => RANK[a.status] - RANK[b.status] || String(b.lastAt ?? '').localeCompare(String(a.lastAt ?? '')));
  // 잠긴 세션: 상태별 개수만, 늘 같은 순서의 열쇠로(원래 목록 순서가 드러나지 않게)
  const lockedOut = Object.fromEntries(Object.keys(RANK).filter((k) => locked[k]).map((k) => [k, locked[k]]));
  // 화살표: 양쪽 다 잠기지 않은 · 떠 있는 세션일 때만(한쪽이라도 잠겼거나 · 끝났으면 통째로 뺌), 개수는 99 까지. 「최근」 표시는 활동 시각 단서라 넣지 않는다
  // 보낸 이는 이름으로 정해져서(lib/peer-links) 잠긴 세션이 보낸 메시지가 지금 그 이름을 쓰는 보이는 세션 화살표로 셀 수 있다 — PID 로 본 실제 보낸 세션이 잠겼으면 뺀다
  const byKey = new Map((sessions ?? []).map((s) => [s.key, s]));
  const lockedKey = (k) => isLocked(byKey.get(k) ?? { key: k, title: '' });
  const linkOut = [];
  for (const l of links ?? []) {
    if (!shown.has(l?.from) || !shown.has(l?.to) || l.from === l.to || !Number.isFinite(l.count) || l.count < 1) continue;
    let n = l.count;
    if (l.senders instanceof Map) for (const [k, c] of l.senders) if (k !== l.from && lockedKey(k)) n -= c;
    if (n < 1) continue;
    linkOut.push({ from: shown.get(l.from), to: shown.get(l.to), n: Math.min(99, Math.round(n)) });
  }
  const num = (v) => (Number.isFinite(v) ? Math.round(v) : null);
  const sysOut = sys ? { cpu: num(sys.cpu), mem: num(sys.memUsed) != null && num(sys.memTotal) ? { used: num(sys.memUsed), total: num(sys.memTotal) } : null, pressure: sys.pressure === 'warn' || sys.pressure === 'critical' ? sys.pressure : null } : null;
  return { kind: 'dash', usage: { fiveHour: win(usage?.fiveHour), sevenDay: win(usage?.sevenDay) }, sessions: out, locked: lockedOut, links: linkOut, sys: sysOut };
}
