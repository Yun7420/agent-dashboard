// 조직도의 방(12-17 사용자 결정 — 시안 B): 이 컴퓨터 → 방(작업 폴더) → 위 줄 → 아래 줄 → 서브에이전트. 도구 칸(Claude Code · Codex)은 없고 도구는 카드 왼쪽 위 표식.
// 줄은 이름 끝말로만(사실 · 짐작 없음): Builder · Reviewer 같은 끝말이면 아래 줄, 나머지(Manager · Lead · Planner · 규칙 밖 이름)는 위 줄.
// 아래 줄 카드는 그 카드에 메시지를 보낸 위 줄 카드 밑에(없으면 첫 위 줄 카드 밑) — 방 상자는 그 무리를 두른다(03-graph.js 가 자리를 잡고 그린다 — 이 파일은 03 보다 앞이라 03 의 값을 쓰지 않는다)
const LOW_ROLES = new Set(['builder', 'reviewer', 'developer', 'tester', 'worker', 'writer', 'qa']);
const lowRow = (title) => LOW_ROLES.has(String(title).trim().split(/\s+/).at(-1).toLowerCase());
// 내 차례 = 승인 필요 + 답이 끝났는데 아직 안 열어 본 세션(대기 · 마지막 기록이 마지막으로 연 시각 pref.opened 보다 뒤).
// 연 시각은 브라우저에 남아 나중에 · 휴대폰에서 새로 열어도 센다(12-17 사용자 결정 — 화면 기억만이면 그때 0)
const unseenDone = (s) => s.status === 'idle' && Date.parse(s.lastAt) > (pref.opened[s.key] ?? Infinity);
const myTurn = (s) => s.status === 'waiting' || unseenDone(s);
// 틱마다(17-live): 처음 본 세션은 지금 시각으로 채우고(처음 켰을 때 대기 세션이 전부 「안 열어 봄」이 되지 않게),
// 패널에 열어 둔 세션은 새 답이 와도 바로 본 것으로. 돌려줌: 바뀌었는지(저장할지)
function markOpened(sessions, now = Date.now()) {
  let changed = false;
  const open = selected && $('#drawer').classList.contains('open');
  for (const s of sessions) {
    const seenNow = s.key === selected && open && Date.parse(s.lastAt) > (pref.opened[s.key] ?? 0);
    if (pref.opened[s.key] == null || seenNow) { pref.opened[s.key] = now; changed = true; }
  }
  return changed;
}
const mins = (at) => Math.floor((Date.now() - Date.parse(at)) / 60_000);
// 카드 둘째 줄: 상태 · (승인 대기면 몇 분째 | 작업 중이면 지금 도구) · 이번 턴 실패한 명령 수 — 모두 서버가 준 사실(waitingSince · failed)
function cardSub(s) {
  const wait = s.status === 'waiting' && s.waitingSince && mins(s.waitingSince) >= 1 ? t('{n}m', { n: mins(s.waitingSince) }) : '';
  const tool = s.lastTool && s.status === 'working' && !s.failed ? s.lastTool : ''; // 실패가 있으면 도구 이름 대신(칸 폭 — 영어 21자)
  return [STATUS_KO[s.status], wait || tool, s.failed ? t('{n} failed', { n: s.failed }) : ''].filter(Boolean).join(' · ');
}
const groupStatus = (ss) => ['waiting', 'working', 'background', 'idle'].find((st) => ss.some((s) => s.status === st)) ?? 'ended';

// 서브에이전트: 진행 중은 전부, 끝난 건 「완료 N개」 한 칸으로 접는다(눌러서 펼치기 — 간추리기 B6, 예전 10분 · 5개 규칙 없앰)
pref.expandSubs ??= {};
function subNodes(s) {
  const all = s.subagents || [];
  const node = (a) => ({ kind: 'sub', label: a.type, sub: a.description, status: a.done ? 'idle' : s.status === 'ended' ? 'ended' : 'working', children: [] });
  if (pref.expandSubs[s.key]) {
    // 펼친 뒤엔 개수와 상관없이 항상 "접기" 칸을 둔다(5개 이하일 때 다시 접을 방법이 없던 문제)
    return [...all.map(node), { kind: 'sub', more: true, toggle: s.key, label: t('Fold'), sub: t('{n} subagents', { n: all.length }), status: 'ended', children: [] }];
  }
  const running = all.filter((a) => !a.done), done = all.length - running.length;
  return [...running.map(node), ...(done ? [{ kind: 'sub', more: true, toggle: s.key, label: t('{n} done', { n: done }), sub: t('Click to expand'), status: 'ended', children: [] }] : [])];
}

function buildTree() {
  const root = { kind: 'root', label: state.host.replace(/\.local$/, ''), children: [] };
  const rooms = new Map();
  for (const s of visible()) (rooms.get(s.project) ?? rooms.set(s.project, []).get(s.project)).push(s);
  for (const [project, ss] of rooms) {
    const turn = ss.filter(myTurn).length;
    const room = { kind: 'group', room: true, label: project, sub: turn ? t('Your turn {n}', { n: turn }) : '', dir: ss.find((s) => s.cwd)?.cwd ?? null, status: groupStatus(ss), children: [] };
    const card = (s) => ({
      kind: 'session', key: s.key, tool: s.tool, label: `${s.locked ? (s.unlockedView ? '🔓 ' : '🔒 ') : ''}${s.title}`, sub: cardSub(s), load: nodeLoad(s), /* CPU · 메모리는 셋째 · 넷째 줄(02-load) */ status: s.status, ctx: s.status === 'ended' ? null : s.context,
      children: subNodes(s),
    });
    const tops = ss.filter((s) => !lowRow(s.title)).map(card);
    room.children.push(...tops);
    for (const s of ss.filter((x) => lowRow(x.title))) {
      const c = card(s), sent = (x) => (state.links || []).some((l) => l.from === x.key && l.to === s.key);
      const boss = tops.find(sent) ?? tops[0];
      // 서브에이전트가 달린 카드 밑엔 두지 않는다(서브는 세로로 쌓는 자리) — 그땐 방 바로 밑, 줄 높이만 아래 줄로
      if (boss && !boss.children.some((x) => x.kind === 'sub')) boss.children.push(c); else { c.row = 3; room.children.push(c); }
    }
    root.children.push(room);
  }
  return root;
}

function bounds(n, b = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity }) {
  b.x1 = Math.min(b.x1, n.x); b.y1 = Math.min(b.y1, n.y); b.x2 = Math.max(b.x2, n.x + n.w); b.y2 = Math.max(b.y2, n.y + n.h);
  n.children.forEach((c) => bounds(c, b));
  return b;
}
// 방 상자: 방 머리부터 그 아래 카드 · 서브에이전트까지 두른 판(노드 뒤에 깔린다)
function roomBoxes(tree) {
  return tree.children.map((r) => { const b = bounds(r); return `<rect class="room-box" x="${b.x1 - 10}" y="${b.y1 - 10}" width="${b.x2 - b.x1 + 20}" height="${b.y2 - b.y1 + 20}" rx="14"/>`; }).join('');
}
// 좁은 화면(≤860): 방을 옆으로 늘어놓지 않고 위에서 아래로 쌓는다(왼쪽 맞춤 · 사이 40). 맥 → 방 줄기는 방을 꿰뚫어 그리지 않는다(stackedRooms)
const narrowGraph = matchMedia('(max-width: 860px)');
function stackRooms(tree) {
  const shift = (n, dx, dy) => { n.x += dx; n.y += dy; n.children.forEach((c) => shift(c, dx, dy)); };
  let y = tree.y + tree.h + 48, w = 0;
  for (const r of tree.children) { const b = bounds(r); shift(r, -b.x1, y - b.y1); y += b.y2 - b.y1 + 40; w = Math.max(w, b.x2 - b.x1); }
  tree.x = Math.max(0, w / 2 - tree.w / 2);
  tree.stackedRooms = true;
}
// 방 안 위 · 아래 줄(이은 두 카드) 사이 메시지: 위로 휘는 화살표는 카드를 가로지른다 → 이은 줄 가운데 「↓ n · ↑ n」 알약 하나.
// 돌려줌: 알약 SVG · 그렇게 그린 링크(drawLinks 가 화살표에서 뺀다) · 쌓인 방 사이 링크(좁은 화면에선 화살표가 방을 가로질러 뺀다)
function roomPills(tree, pos) {
  const up = new Map(), roomOf = new Map(), walk = (n, p, r) => { if (p) up.set(n, p); if (r) roomOf.set(n, r); n.children.forEach((c) => walk(c, n, r ?? (n.room ? n : null))); };
  walk(tree);
  const links = state.links || [], skip = new Set(), done = new Set();
  let out = '';
  for (const l of links) {
    const a = pos.get(l.from), b = pos.get(l.to);
    if (!a || !b) continue;
    if (tree.stackedRooms && roomOf.get(a) !== roomOf.get(b)) { skip.add(l); continue; }
    if (up.get(a) !== b && up.get(b) !== a) continue;
    skip.add(l);
    const [hi, lo] = up.get(b) === a ? [a, b] : [b, a];
    if (done.has(lo)) continue;
    done.add(lo);
    const n = (from, to) => links.find((x) => x.from === from.key && x.to === to.key)?.count ?? 0;
    const txt = [n(hi, lo) && `↓ ${n(hi, lo)}`, n(lo, hi) && `↑ ${n(lo, hi)}`].filter(Boolean).join(' · '), w = 16 + txt.length * 6.6;
    out += `<g class="link-label"><title>${esc(`${hi.label} ↔ ${lo.label}`)}</title><rect x="${lo.x + lo.w / 2 - w / 2}" y="${(hi.y + hi.h + lo.y) / 2 - 9}" width="${w}" height="18" rx="9"/><text text-anchor="middle" x="${lo.x + lo.w / 2}" y="${(hi.y + hi.h + lo.y) / 2 + 3.5}">${txt}</text></g>`;
  }
  return { out, skip };
}
