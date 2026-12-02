// 대시보드 보기 공유의 「서로의 커서」(1단계): 표시 전용 — 공유 서버 메모리의 작은 표에만 두고, 본체는 읽기만 한다(명령 · tmux · Claude 로 가는 길 없음).
// 커서는 조직도 세션 노드 기준 상대 좌표 { id(불투명), fx, fy } — 본체와 보기 페이지의 나무 모양 · 확대가 달라도 같은 노드 둘레를 가리키게.
// 주인 ↔ 보는 사람만 서로 본다(보는 사람끼리는 안 보임). 이름표는 서버가 붙이고(PIN 닉네임 · 익명 번호), 이메일은 쓰지 않는다
const ID_RE = /^[A-Za-z0-9_-]{16}$/;
export const PRESENCE_LIMITS = { body: 256, bodyMs: 5_000, everyMs: 500, staleMs: 8_000, viewers: 10, fastMax: 20 };
const clamp = (v) => Math.max(-1.5, Math.min(2.5, Math.round(v * 1000) / 1000)); // 상자 둘레 조금 밖까지

// 본문 꼴: { c: [id, fx, fy] } 또는 { c: null }(조직도 밖) — 그 밖은 모두 null(버림)
export function parseCursor(text) {
  let b;
  try { b = JSON.parse(text); } catch { return null; }
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).length !== 1 || !Object.hasOwn(b, 'c')) return null;
  if (b.c === null) return { c: null };
  const c = b.c;
  if (!Array.isArray(c) || c.length !== 3 || typeof c[0] !== 'string' || !ID_RE.test(c[0]) || !Number.isFinite(c[1]) || !Number.isFinite(c[2])) return null;
  return { c: { id: c[0], fx: clamp(c[1]), fy: clamp(c[2]) } };
}

/**
 * known(id)  지금 짝 표에 있는(잠기지 않은 · 떠 있는) 세션 id 인지 — 아니면 커서를 버린다
 * 돌려줌 { on(), set(on), viewer(key, label, c) → 'ok'|'fast'|'busy', owner(c), forViewer(), forOwner(), drop(key), clear() }
 */
export function createPresence({ known = () => false, now = Date.now, limits = PRESENCE_LIMITS }) {
  let isOn = false, ownerAt = 0, own = null, anonN = 0;
  const rows = new Map(); // 보는 사람 key → { label, c, at, sent, fast }
  const anon = new Map(); // 이름표가 없는 보는 사람(이메일 초대) → 익명 번호(이메일은 쓰지 않는다)
  const fresh = (at) => now() - at <= limits.staleMs;

  function viewer(key, label, c) {
    const r = rows.get(key) ?? { label: null, c: null, at: 0, sent: 0, fast: 0 };
    const t = now();
    if (t - r.sent < limits.everyMs) { r.fast += 1; rows.set(key, r); return r.fast > limits.fastMax ? 'busy' : 'fast'; } // 너무 잦음 — 버림, 계속이면 429
    r.fast = Math.max(0, r.fast - 1);
    r.sent = t;
    if (!label) { if (!anon.has(key)) anon.set(key, ++anonN); label = { anon: anon.get(key) }; }
    r.label = label;
    r.c = c && known(c.id) ? c : null; // 잠긴 · 짝 없는 세션 기준이면 버림
    r.at = t;
    rows.set(key, r);
    return 'ok';
  }
  const owner = (c) => { own = c && known(c.id) ? c : null; ownerAt = now(); }; // 잠긴 쪽이면 원격에는 숨김
  // 보는 사람이 받는 것: 주인 커서 하나(새것 · 짝이 아직 있을 때만)
  const forViewer = () => (isOn && own && fresh(ownerAt) && known(own.id) ? [{ who: 'owner', id: own.id, fx: own.fx, fy: own.fy }] : []);
  // 주인이 받는 것: 보는 사람 커서들(8초 안 · 짝이 아직 있을 때만)
  const forOwner = () => (isOn ? [...rows.values()].filter((r) => r.c && fresh(r.at) && known(r.c.id)).map((r) => ({ ...r.label, id: r.c.id, fx: r.c.fx, fy: r.c.fy })) : []);
  const clear = () => { rows.clear(); own = null; };
  return { on: () => isOn, set: (v) => { isOn = Boolean(v); if (!isOn) clear(); }, viewer, owner, forViewer, forOwner, drop: (key) => rows.delete(key), clear };
}
