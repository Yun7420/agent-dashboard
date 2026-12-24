// 가운데 조직도. 트리: 이 컴퓨터 → 도구 → 프로젝트 → 세션 → 서브에이전트
function buildTree() {
  const root = { kind: 'root', label: state.host.replace(/\.local$/, ''), children: [] };
  for (const tool of state.tools) {
    const ss = visible().filter((s) => s.tool === tool.id);
    if (!ss.length) continue;
    const grp = { kind: 'group', tool: tool.id, label: tool.label, children: [], status: ss.some((s) => s.status === 'working') ? 'working' : ss.some((s) => s.status === 'background') ? 'background' : 'idle' };
    const byProject = new Map();
    for (const s of ss) {
      if (!byProject.has(s.project)) byProject.set(s.project, []);
      byProject.get(s.project).push(s);
    }
    for (const [project, items] of byProject) {
      const p = { kind: 'group', label: project, dir: items.find((s) => s.cwd)?.cwd ?? null, children: [], status: items.some((s) => s.status === 'waiting') ? 'waiting' : items.some((s) => s.status === 'working') ? 'working' : items.some((s) => s.status === 'background') ? 'background' : items.some((s) => s.status === 'idle') ? 'idle' : 'ended' };
      for (const s of items) {
        p.children.push({
          kind: 'session', key: s.key, tool: s.tool, label: `${s.locked ? (s.unlockedView ? '🔓 ' : '🔒 ') : ''}${s.title}`, sub: `${STATUS_KO[s.status]}${s.lastTool && s.status === 'working' ? ' · ' + s.lastTool : ''}`, load: nodeLoad(s), status: s.status, ctx: s.status === 'ended' ? null : s.context,
          children: subNodes(s),
        });
      }
      grp.children.push(p);
    }
    root.children.push(grp);
  }
  return root;
}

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

// 칸 크기(시안 168×108): 사이 18: 세션 6개 한 줄(1098px)이 1440 에 목록을 편 채 1배로 들어간다
const SES_W = 168, SES_H = 108, GAP_X = 18, SUB_IN = 22, SUB_H = 46, BEND = 20; // BEND = 부모 아래로 이만큼 내려와 꺾인다
const BOX = { root: [136, 34], tool: [196, 46], dir: [SES_W, 52], session: [SES_W, SES_H] };
const Y_TOOL = 66, Y_DIR = 152, Y_SES = 204; // Y_SES = 폴더 칸 아래 끝 — 세션 줄은 여기서 sesGap 만큼 더 아래
let sesGap = 56; // 세션 사이 메시지가 있으면 통로 층 수만큼 넓힌다(02-map-links.js)
const boxOf = (n) => (n.kind === 'group' ? (n.tool ? 'tool' : 'dir') : n.kind);
const slide = (n, dx) => { n.x += dx; n.children.forEach((c) => slide(c, dx)); };
function layout(node, x0 = 0) {
  const kind = boxOf(node);
  [node.w, node.h] = BOX[kind];
  if (kind === 'root') node.w = rootW(node.label);
  node.y = { root: 0, tool: Y_TOOL, dir: Y_DIR, session: Y_SES + sesGap }[kind];
  if (kind === 'session' || !node.children.length) {
    node.x = x0;
    // 서브에이전트는 가로로 펼치면 너무 넓어서 세션 아래에 세로로 쌓는다
    node.children.forEach((c, i) => Object.assign(c, { w: node.w - SUB_IN, h: SUB_H, x: x0 + SUB_IN, y: node.y + node.h + 18 + i * (SUB_H + 8), stacked: true }));
    return x0 + node.w + GAP_X;
  }
  let x = x0;
  for (const c of node.children) x = layout(c, x);
  const first = node.children[0], last = node.children.at(-1);
  node.x = (first.x + last.x + last.w) / 2 - node.w / 2;
  if (node.x < x0) slide(node, x0 - node.x); // 자식보다 넓은 칸(세션 하나인 도구): 자식까지 같이 밀어 선이 곧게
  return Math.max(x, node.x + node.w + GAP_X);
}

const focusNode = (key) => document.querySelector(`#graph .node[data-key="${CSS.escape(key ?? '')}"]`)?.focus({ preventScroll: true });
// 세션 창(터미널 · 읽기 · 비밀번호)을 닫으면 그 세션 카드로 — 조직도 · 목록 중 보이는 쪽만 받는다
const focusCard = (key) => { focusNode(key); document.querySelector(`#list .card[data-key="${CSS.escape(key ?? '')}"]`)?.focus(); };
function renderGraph() {
  if (!state) return; const tree = buildTree(); // 첫 상태 전(0 키 · 창 크기 바꿈 · 더블클릭)엔 그릴 것이 없다
  $('#empty').hidden = tree.children.length > 0;
  const pairs = linkPairs(tree);
  sesGap = pairs.lanes ? BEND + 62 + LANE_H * pairs.lanes : 56;
  layout(tree);
  const b = bounds(tree), sig = `${b.x2 | 0}x${b.y2 | 0}`;
  if (sig !== view.sig) { view.sig = sig; view.init = false; }
  let calm = '', busy = '', nodes = ''; // 작업 중 줄기(노랑)는 회색 선 뒤에 그려 겹친 자리에서 위로
  const ring = (n, y, hot) => `<circle class="ring${hot ? ' working' : ''}" cx="${n.w / 2}" cy="${y}" r="3"/>`;
  const walk = (n, p = '0') => { // p = 뿌리부터의 자리(0.1.2) — 마우스를 올린 노드의 위아래 줄기를 찾는 데 쓴다(07-center.js)
    n.children.forEach((c, ci) => {
      const cp = `${p}.${ci}`, hot = c.status === 'working', bot = n.y + n.h, ex = n.x + 10, ey = c.y + c.h / 2;
      const d = c.stacked ? `M${ex},${bot} V${ey - 10} Q${ex},${ey} ${ex + 10},${ey} H${c.x}` : elbow(cxOf(n), bot, cxOf(c), c.y, bot + Math.min(BEND, (c.y - bot) / 2));
      const edge = `<path class="edge${hot ? ' working' : ''}" data-path="${cp}" d="${d}"/>`;
      if (hot) busy += edge; else calm += edge;
      walk(c, cp);
    });
    const cls = ['node', n.dir ? 'proj' : '', n.kind === 'sub' ? 'sub' : '', n.more ? 'more' : '', n.kind === 'group' || n.kind === 'root' ? 'group' : '', n.status || '', n.key && n.key === selected ? 'sel' : '', n.key && n.key === kbKey ? 'kb' : ''].filter(Boolean).join(' ');
    const kids = n.children.filter((c) => !c.stacked);
    nodes += `<g class="${esc(cls)}" data-path="${p}" data-st="${esc(n.status || '')}" ${n.key ? `data-key="${esc(n.key)}" tabindex="0" role="button" aria-label="${esc(n.label)} · ${STATUS_KO[n.status]}${n.key === selected ? ` · ${t('open')}` : ''}"` : ''} ${n.toggle ? `data-toggle="${esc(n.toggle)}"` : ''} ${n.dir ? `data-dir="${esc(n.dir)}"` : ''} transform="translate(${n.x},${n.y})">
      <rect class="box" width="${n.w}" height="${n.h}" rx="${n.kind === 'root' ? 17 : n.kind === 'sub' ? 10 : 12}"/>${cardBody(n)}${n.kind === 'root' || n.kind === 'sub' ? '' : ring(n, 0, n.status === 'working')}${kids.length ? ring(n, n.h, kids.some((c) => c.status === 'working')) : ''}
    </g>`;
  };
  walk(tree);
  const at = document.activeElement?.closest?.('#graph .node[data-key]')?.dataset.key; // 다시 그리면 사라지는 키보드 위치를 같은 카드로
  if (setHtml($('#viewport'), calm + busy + nodes + drawLinks(pairs)) && at) focusNode(at);
  if (!view.init) autoFit(tree);
  applyView();
}

// 이동·확대(지금 위치 view 는 01-core.js — 목록도 같이 본다)
function bounds(n, b = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity }) {
  b.x1 = Math.min(b.x1, n.x); b.y1 = Math.min(b.y1, n.y); b.x2 = Math.max(b.x2, n.x + n.w); b.y2 = Math.max(b.y2, n.y + n.h);
  n.children.forEach((c) => bounds(c, b));
  return b;
}
// 조직도는 화면 전체 바탕이고 목록은 그 위에 뜬 판 — 보이는 칸 = 목록 판 오른쪽(--aw)에서 떠 있는 무리의 위 · 아래 띠(상태 칩 / 범례,
// 가장자리 16 + 틈 8)를 뺀 곳 — 맞춘 뒤에도 범례 밑에 노드가 깔렸다(G2 · G3). 크기만 재서 판이 미끄러지는 중에도 같다
const asideW = () => parseFloat(getComputedStyle(document.body).getPropertyValue('--aw')) || 0, floatSz = (s, k) => ($(s)?.[k] || 0) && $(s)[k] + 24;
const visibleBox = () => {
  const svg = $('#graph').getBoundingClientRect(), L = asideW(), T = floatSz('.status-chips', 'offsetHeight');
  return { L, T, width: Math.max(120, svg.width - L), height: Math.max(120, svg.height - T - floatSz('.kinds', 'offsetHeight')) };
};
// 맞춤은 처음 · 더블클릭 · 키 0(고름 없음) · 나무 모양이 바뀔 때만 — 판을 열고 닫거나 폭을 바꿔도 배율 · 위치는 그대로
function autoFit(tree) {
  const { L, T, width, height } = visibleBox();
  const b = bounds(tree);
  // 가로는 보이는 폭에 맞추되, 노드 이름(12px)이 작아지지 않게 1배 아래로는 줄이지 않는다(0.45배는 1440 에서 거의 안 읽혔다)
  // (그 경우 고른 세션 — 없으면 나무 가운데 — 를 가운데에 두고 나머지는 드래그로 본다)
  const fitW = (width - 48) / (b.x2 - b.x1);
  const fitH = (height - 16) / (b.y2 - b.y1);
  const k = Math.max(1, Math.min(1.2, fitW, Math.max(fitH, Math.min(fitW, 0.7))));
  view.k = k;
  const graphW = (b.x2 - b.x1) * k;
  const sel = (function find(n) { return n.key && n.key === selected ? n : n.children.reduce((a, c) => a || find(c), null); })(tree);
  view.x = L + (graphW <= width - 48 ? (width - graphW) / 2 - b.x1 * k : Math.min(24 - b.x1 * k, Math.max(width - 24 - b.x2 * k, width / 2 - (sel ? sel.x + sel.w / 2 : (b.x1 + b.x2) / 2) * k)));
  view.y = T + Math.max(8, (height - (b.y2 - b.y1) * k) / 2.6) - b.y1 * k;
  view.init = true;
}
function applyView() { $('#viewport').setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`); }
(() => {
  const svg = $('#graph');
  let drag = null;
  svg.addEventListener('pointerdown', (e) => { if (e.target.closest('.node')) return; drag = { x: e.clientX - view.x, y: e.clientY - view.y }; svg.classList.add('drag'); });
  window.addEventListener('pointermove', (e) => { if (!drag) return; view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; applyView(); });
  for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, () => { drag = null; svg.classList.remove('drag'); }); // 손가락이 취소돼도 끌기가 남지 않게
  // 휠 · 두 손가락 스크롤 · 오므리기(ctrl) = 마우스 위치 기준 확대 · 축소(옮기기는 끌기). delta 에 비례해서 트랙패드의 잦은 작은 delta 는 조금씩
  // (예전 한 번에 0.9배라 몇 번 훑으면 글자 약 7px). 휠로는 0.75배 아래로 안 줄인다 — − 단추로 더 줄였으면 거기서 더 줄이지만 않음
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const d = Math.max(-100, Math.min(100, e.deltaY * (e.deltaMode === 1 ? 16 : 1))); // 줄 단위(1)면 픽셀로
    const k = Math.min(3, Math.max(Math.min(0.75, view.k), view.k * Math.exp(-d * (e.ctrlKey ? 0.01 : 0.002))));
    view.x = mx - (mx - view.x) * (k / view.k);
    view.y = my - (my - view.y) * (k / view.k);
    view.k = k;
    applyView();
  }, { passive: false });
  svg.addEventListener('dblclick', () => { view.init = false; renderGraph(); });
})();
