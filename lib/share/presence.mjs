// 대시보드 보기 공유의 「함께 보기」 — 보는 위치 표시: 각 사람이 지금 연(대화 패널을 띄운) 세션 하나만 공유 서버 메모리의 작은 표에 둔다.
// 표시 전용(명령 · tmux · Claude 로 가는 길 없음) · 세션은 불투명 id 로만 · 잠긴 · 끝난 · 짝 없는 세션을 보는 사람은 아무도 모르게(그 사람은 목록에서 빠짐).
// 이름표는 서버가 붙인다(PIN 닉네임 · 익명 번호 — 이메일은 쓰지 않는다). 보는 사람끼리도 서로의 위치가 보인다(표시라 장난 여지가 낮아서)
// (0.1.20 의 마우스 커서는 「상자 근처에서만 맞고 빈 곳은 숨겨져 버그처럼 느껴진다」는 실사용 판단으로 걷어 냈다 — 위치 표시 + 채팅으로, 2026-12-02)
const ID_RE = /^[A-Za-z0-9_-]{16}$/;
// staleMs: 알림이 이만큼 없으면 빠짐(보내는 쪽은 바뀔 때 + 10초마다) · active: 본문을 기다리는 동시 요청 · perViewerSec · windowMax: presence 만의 요청 셈
export const PRESENCE_LIMITS = { body: 256, bodyMs: 1_000, staleMs: 15_000, viewers: 10, active: 10, rows: 50, perViewerSec: 3, windowMs: 10_000, windowMax: 400 };

// 본문 꼴: { s: 불투명 id | null } — 그 밖은 null(버림)
export function parseView(text) {
  let b;
  try { b = JSON.parse(text); } catch { return null; }
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).length !== 1 || !Object.hasOwn(b, 's')) return null;
  if (b.s === null) return { s: null };
  return typeof b.s === 'string' && ID_RE.test(b.s) ? { s: b.s } : null;
}

/**
 * known(id)  지금 짝 표에 있는(잠기지 않은 · 떠 있는) 세션 id 인지 — 아니면 그 사람은 「보는 곳 없음」
 * 돌려줌 { on(), set(on), allow(key), viewer(key, label, s), owner(s), views(meKey), anonOf(key), drop(key), clear(), size() }
 *   views(meKey) → [{ who: 'owner' | { name } | { anon }, s, me? }] — 새것 · 짝이 아직 있는 것만
 */
export function createPresence({ known = () => false, now = Date.now, limits = PRESENCE_LIMITS }) {
  let isOn = false, anonN = 0;
  const own = { s: null, at: 0 };
  const rows = new Map(); // 보는 사람 key → { label, s, at }
  const anon = new Map(); // 이름표가 없는 보는 사람(이메일 초대) → 익명 번호(이메일은 쓰지 않는다)
  const fresh = (at) => now() - at <= limits.staleMs;

  // 오래(15초) 조용한 줄과 그 익명 번호는 지우고, 표는 50줄 · 익명 번호는 50개까지(가장 오래된 것부터)
  function prune() {
    for (const [k, r] of rows) if (!fresh(r.at)) { rows.delete(k); anon.delete(k); }
    while (rows.size > limits.rows) rows.delete(rows.keys().next().value);
    while (anon.size > limits.rows) anon.delete(anon.keys().next().value);
  }
  // 이름표 없는 사람(이메일 초대)의 익명 번호 — 위치 · 채팅이 같은 번호를 쓴다
  const anonOf = (key) => { if (!anon.has(key)) anon.set(key, ++anonN); return { anon: anon.get(key) }; };
  function viewer(key, label, s) {
    prune();
    rows.set(key, { label: label ?? anonOf(key), s: s && known(s) ? s : null, at: now() }); // 잠긴 · 짝 없는 세션이면 「보는 곳 없음」
    prune();
  }
  const owner = (s) => Object.assign(own, { s: s && known(s) ? s : null, at: now() });
  // 지금 보는 위치들: 받을 때도, 내줄 때도 짝을 본다(그 사이 잠겼으면 빠짐)
  function views(meKey = null) {
    if (!isOn) return [];
    prune();
    const out = [];
    if (own.s && fresh(own.at) && known(own.s)) out.push({ who: 'owner', s: own.s, ...(meKey === 'owner' ? { me: true } : {}) });
    for (const [k, r] of rows) if (r.s && known(r.s)) out.push({ who: r.label, s: r.s, ...(k === meKey ? { me: true } : {}) });
    return out;
  }
  // presence 만의 요청 셈(공유 서버가 본문을 읽기 전에 부른다): 보는 사람마다 1초 perViewerSec 번 · 전체 windowMs 에 windowMax 번
  const win = { at: 0, n: 0 }, perSec = new Map();
  function allow(key) {
    const t = now();
    if (t - win.at > limits.windowMs) Object.assign(win, { at: t, n: 0 });
    const c = perSec.get(key);
    const n = c && t - c.at < 1000 ? c.n + 1 : 1;
    perSec.set(key, n === 1 ? { at: t, n } : { at: c.at, n });
    if (perSec.size > 500) perSec.delete(perSec.keys().next().value);
    return ++win.n <= limits.windowMax && n <= limits.perViewerSec;
  }
  const clear = () => { rows.clear(); anon.clear(); perSec.clear(); Object.assign(own, { s: null, at: 0 }); };
  return { on: () => isOn, set: (v) => { isOn = Boolean(v); if (!isOn) clear(); }, allow, viewer, owner, views, anonOf, drop: (key) => { rows.delete(key); }, clear, size: () => rows.size + anon.size }; // size: 시험용(표가 줄어드는지)
}
