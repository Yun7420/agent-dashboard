// 대시보드 보기 공유(폰으로 내 대시보드 보기)의 목록 스냅샷 — 본체(lib/share-api.mjs)가 지금 목록을 넘기면 여기서 필요한 것만 골라 가린다.
// 원격 보기는 보기 전용: 이 판에는 조작에 쓰일 값이 없다. 세션은 공유마다 새로 만든 불투명 id 로만 가리키고(진짜 key · cwd 는 내보내지 않음),
// 폴더는 본체의 프로젝트 표시 이름(마지막 이름 · 「~ (홈)」)만. 잠긴 세션은 이름 · 폴더 · CPU 까지 가려 상태 점만 남긴다(hideTitle)
import { redact } from './redact.mjs';

const STATUSES = new Set(['working', 'waiting', 'idle', 'background']);
// 원격 목록 순서: 승인 필요 → 작업 중 → 백그라운드 → 대기, 같으면 최근 것부터, 잠긴 세션은 맨 뒤(직접 정렬은 원격에 뜻이 없고 잠긴 세션의 자리를 드러내서)
const RANK = { waiting: 0, working: 1, background: 2, idle: 3 };
const short = (v, n) => { const t = String(v ?? ''); return t.length > n ? `${t.slice(0, n)}…` : t; };
const win = (w) => (w && Number.isFinite(w.percent) ? { percent: Math.max(0, Math.min(100, Math.round(w.percent))), resetsAt: typeof w.resetsAt === 'number' || typeof w.resetsAt === 'string' ? w.resetsAt : null } : null);

/**
 * sessions  지금 목록(lib/state.mjs) — 끝난 세션은 빼고 떠 있는 것만
 * usage     계정 사용 한도(lib/usage-bridge.mjs usageState) — 숫자 · 시각만 옮긴다
 * idOf(key) 그 세션의 불투명 id(본체가 공유마다 만든 짝)
 * isLocked  잠긴 세션인지(lib/session-lock.mjs)
 * names     더 가릴 낱말(이 Mac 사용자 · 호스트 이름)
 */
export function buildDashSnapshot({ sessions, usage, idOf, isLocked = () => false, names = [] }) {
  const out = [];
  for (const s of sessions ?? []) {
    if (s.status === 'ended') continue;
    const status = STATUSES.has(s.status) ? s.status : 'idle';
    const base = { id: idOf(s.key), status, tool: s.tool === 'codex' ? 'codex' : 'claude' };
    if (isLocked(s)) { out.push({ ...base, locked: true }); continue; } // 이름 · 폴더 · 시각 · CPU(활동 모양)도 없이
    out.push({ ...base, title: short(redact(s.title, names), 120), folder: short(redact(s.project ?? '', names), 80), lastAt: typeof s.lastAt === 'string' ? s.lastAt : null, waiting: status === 'waiting', cpu: Number.isFinite(s.load?.cpu) ? Math.round(s.load.cpu) : null, mem: Number.isFinite(s.load?.mem) ? Math.round(s.load.mem) : null }); // cpu %(코어 하나 = 100) · mem 바이트 — 글자는 보기 페이지가
  }
  out.sort((a, b) => (a.locked ? 1 : 0) - (b.locked ? 1 : 0) || RANK[a.status] - RANK[b.status] || String(b.lastAt ?? '').localeCompare(String(a.lastAt ?? '')));
  return { kind: 'dash', usage: { fiveHour: win(usage?.fiveHour), sevenDay: win(usage?.sevenDay) }, sessions: out };
}
