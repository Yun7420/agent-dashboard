// 세션끼리 보낸 메시지: 카드 위 통로를 지나는 둥근 직각 점선. 한 쌍에 선 하나 — 서로 주고받으면 숫자가 「→ 9 · ← 12」(03-graph.js 가 부른다)
const LANE_1 = 46, LANE_H = 26; // 첫 통로는 카드 위 46, 겹치는 쌍마다 26 씩 위로(숫자 알약 높이 20)
const cxOf = (n) => n.x + n.w / 2;
// 보이는 세션끼리의 쌍(왼쪽 a · 오른쪽 b)과 통로 층. 짧은 쌍부터 가장 낮은 빈 층에 — 자리(순서)만 보므로 칸 배치 전에 층 수를 안다
function linkPairs(tree) {
  const order = [], pairs = new Map();
  (function walk(n) { if (n.kind === 'session') order.push(n); n.children.forEach(walk); })(tree);
  const at = new Map(order.map((n, i) => [n.key, i]));
  for (const l of state.links || []) {
    const i = at.get(l.from), j = at.get(l.to);
    if (i == null || j == null || i === j) continue;
    const lo = Math.min(i, j), hi = Math.max(i, j), k = `${lo}-${hi}`;
    if (!pairs.has(k)) pairs.set(k, { lo, hi, a: order[lo], b: order[hi] });
    pairs.get(k)[i < j ? 'right' : 'left'] = l;
  }
  const list = [...pairs.values()].sort((p, q) => (p.hi - p.lo) - (q.hi - q.lo) || p.lo - q.lo);
  list.forEach((p, i) => { p.lane = 0; while (list.slice(0, i).some((q) => q.lane === p.lane && q.lo < p.hi && p.lo < q.hi)) p.lane++; });
  return Object.assign(list, { order, lanes: list.reduce((m, p) => Math.max(m, p.lane + 1), 0) });
}
// 카드에 닿는 자리: 「기억」 알약 바깥 8 부터 카드 모서리 앞(가운데에서 68)까지, 한 카드에 여럿이면 높은 통로가 안쪽 — 선끼리 가로지르지 않게
function linkEnds(pairs) {
  const from = MEM_W / 2 + 8;
  for (const n of pairs.order) for (const [me, x, s] of [['a', 'x1', 1], ['b', 'x2', -1]]) {
    const mine = pairs.filter((p) => p[me] === n).sort((p, q) => q.lane - p.lane), step = Math.min(14, (68 - from) / Math.max(1, mine.length - 1));
    mine.forEach((p, i) => { p[x] = cxOf(n) + s * (from + i * step); });
  }
}
// 숫자 알약 자리: 선 가운데에서 가장 가까우면서 세로선(나무 선 · 더 높은 통로로 가는 선)에 닿지 않는 곳. 없으면 가장 덜 닿는 곳
function pillX(p, pairs, w) {
  const walls = [...pairs.order.map(cxOf), ...pairs.filter((q) => q.lane > p.lane).flatMap((q) => [q.x1, q.x2])];
  const mid = (p.x1 + p.x2) / 2, span = Math.max(0, (p.x2 - p.x1 - w) / 2 - 12);
  let best = mid, room = -1;
  for (let d = 0; d <= span; d += 2) for (const x of [mid - d, mid + d]) {
    const r = Math.min(...walls.map((v) => Math.abs(v - x)));
    if (r >= w / 2 + 5) return x;
    if (r > room) { room = r; best = x; }
  }
  return best;
}
function drawLinks(pairs) {
  const names = new Map(state.sessions.map((s) => [s.key, s.title])), many = (l) => (l.count > 99 ? '99+' : l.count);
  linkEnds(pairs);
  return pairs.map((p) => {
    const y = p.a.y, lane = y - LANE_1 - p.lane * LANE_H, ways = [p.right, p.left].filter(Boolean);
    const d = elbow(p.x1, y - 2, p.x2, y - 2, lane), back = elbow(p.x2, y - 2, p.x1, y - 2, lane);
    const tip = ways.map((l) => `${names.get(l.from) ?? '?'} → ${names.get(l.to) ?? '?'} · ${t('{n} times', { n: l.count })}\n${t('Last')} (${new Date(l.lastAt).toLocaleString(LOCALE)}): ${l.lastText}`).join('\n\n');
    const label = [p.right && `→ ${many(p.right)}`, p.left && `← ${many(p.left)}`].filter(Boolean).join(' · '), w = Math.ceil(textW(label, 11) + 20);
    // 방향마다 보낸 쪽에서 시작하는 투명한 선 하나 — 마우스를 받고, 새 메시지 점(07-center.js 의 msgDot)이 이 선을 따라간다
    return `<g><title>${esc(tip)}</title><path class="link" d="${d}"${p.right ? ' marker-end="url(#arrow)"' : ''}${p.left ? ' marker-start="url(#arrow)"' : ''}/>
      ${ways.map((l) => `<path class="link-hit" data-link="${esc(`${l.from}>${l.to}`)}" data-n="${l.count}" d="${l === p.right ? d : back}"/>`).join('')}
      <g class="link-label" transform="translate(${pillX(p, pairs, w)},${lane})"><rect x="${-w / 2}" y="-10" width="${w}" height="20" rx="10"/><text text-anchor="middle" y="4">${label}</text></g></g>`;
  }).join('');
}
