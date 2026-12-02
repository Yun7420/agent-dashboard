// 대시보드 보기 공유의 조직도(넓은 화면 — dash.js 가 부른다): 본체 조직도(public/js/03-graph.js)와 같은 모양 · 같은 노드 글(이름 · 상태 · CPU · 메모리)을
// 이 페이지에 필요한 만큼만 작게 따로 그린다. 본체 그리기는 본체 상태(state · 고른 세션 · 패널 · 접기 저장)에 묶여 있어 떼어 오면 본체를 크게 고쳐야 해서.
// 읽기 전용: 노드를 누르면 그 세션 대화를 오른쪽에 여는 것 · 끌어 옮기기 · 확대 축소뿐 — 순서 바꾸기 · 접기 · 폴더 열기 · 메시지 화살표는 없다.
// 잠긴 세션은 서버가 줄로 보내지 않으니(locked: {상태: 개수}) 노드 · 폴더 상자도 생기지 않는다
const ORG = { NODE_W: 152, NODE_H: 54, SES_H: 82, GAP_X: 20, GAP_Y: 64 }; // 본체 03-graph.js 와 같은 값
const TOOL_LABEL = { claude: 'Claude Code', codex: 'Codex' };
const TOOL_MARK = { claude: 'C', codex: 'X' };
// class 에 넣는 값은 허용 목록만(서버도 정해진 값만 보내지만 화면에서 한 번 더 — 겹 방어)
const ORG_STATUS = new Set(['working', 'waiting', 'idle', 'background']);
const okStatus = (v) => (ORG_STATUS.has(v) ? v : '');
const okTool = (v) => (Object.hasOwn(TOOL_MARK, v) ? v : '');
const orgView = { x: 0, y: 0, k: 1, sig: '', init: false };
let orgNodes = []; // 지금 그린 세션 노드 { id, x, y, w, h } — 커서(cursor.js)가 노드 기준 좌표로 바꿀 때
const rank = (xs) => (xs.some((s) => s.status === 'waiting') ? 'waiting' : xs.some((s) => s.status === 'working') ? 'working' : xs.some((s) => s.status === 'background') ? 'background' : 'idle');

// 나무: 대시보드 → 도구 → 프로젝트(폴더 이름) → 세션. 서버가 준 순서(승인 필요 → 작업 중 → 대기)를 그대로 묶는다
function orgTree(sessions) {
  const root = { kind: 'root', label: t('Dashboard'), children: [] };
  for (const tool of ['claude', 'codex']) {
    const ss = sessions.filter((s) => okTool(s.tool) === tool);
    if (!ss.length) continue;
    const grp = { kind: 'group', tool, label: TOOL_LABEL[tool], status: rank(ss), children: [] };
    const byFolder = new Map();
    for (const s of ss) { const f = s.folder || '—'; if (!byFolder.has(f)) byFolder.set(f, []); byFolder.get(f).push(s); }
    for (const [folder, items] of byFolder) {
      grp.children.push({ kind: 'group', proj: true, label: folder, status: rank(items), children: items.map((s) => ({
        kind: 'session', id: s.id, tool, label: s.title, status: okStatus(s.status), sub: t(STATUS[s.status] ?? 'Idle'),
        load: s.cpu != null ? { cpu: `CPU ${s.cpu}%`, mem: s.mem != null ? `${t('Memory')} ${dashMem(s.mem)}` : '' } : null, children: [],
      })) });
    }
    root.children.push(grp);
  }
  return root;
}

function orgLayout(node, depth = 0, x0 = 0) {
  node.w = ORG.NODE_W;
  node.h = node.kind === 'session' ? ORG.SES_H : ORG.NODE_H;
  node.y = depth * (ORG.NODE_H + ORG.GAP_Y);
  if (!node.children.length) { node.x = x0; return x0 + node.w + ORG.GAP_X; }
  let x = x0;
  for (const c of node.children) x = orgLayout(c, depth + 1, x);
  const first = node.children[0], last = node.children[node.children.length - 1];
  node.x = Math.max(x0, (first.x + last.x + last.w) / 2 - node.w / 2);
  return Math.max(x, node.x + node.w + ORG.GAP_X);
}
function orgBounds(n, b = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity }) {
  b.x1 = Math.min(b.x1, n.x); b.y1 = Math.min(b.y1, n.y); b.x2 = Math.max(b.x2, n.x + n.w); b.y2 = Math.max(b.y2, n.y + n.h);
  n.children.forEach((c) => orgBounds(c, b));
  return b;
}
const orgFit = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
// 글 줄 기준선(본체 02-water.js nodeRows 와 같은 자리)
const orgRows = ({ h, sub, load }) => { const y = sub ? h / 2 - (load ? 17 : 4) : h / 2 + 4; return { label: y, sub: y + (load ? 15 : 17), cpu: y + 29, mem: y + 43 }; };

// 나무 → SVG 글(선 + 노드). sel = 오른쪽에 연 세션의 id. 글은 모두 esc — 이름 · 폴더는 공유한 사람의 글이라.
// 도구 표식 색은 class(.km.claude · .km.codex) 로 — CSP 가 style 속성을 막아서(본체는 style="--k:…")
function orgSvg(tree, sel) {
  let edges = '', nodes = '';
  const walk = (n, depth = 0) => {
    for (const c of n.children) {
      const lv = `lv${Math.min(4, depth + 1)}`, hot = c.status === 'working' ? 'working' : '';
      const x1 = n.x + n.w / 2, y1 = n.y + n.h, x2 = c.x + c.w / 2, y2 = c.y, my = (y1 + y2) / 2;
      edges += `<path class="edge ${lv} ${hot}" d="M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}"/><circle class="dot ${hot}" cx="${(x1 + x2) / 2}" cy="${my}" r="2.5"/>`;
      walk(c, depth + 1);
    }
    const cls = ['node', n.proj ? 'proj' : '', n.kind !== 'session' ? 'group' : '', okStatus(n.status), n.id && n.id === sel ? 'sel' : ''].join(' ');
    const max = Math.floor((n.w - 14 - (okTool(n.tool) ? 32 : 0)) / 7.4), subMax = Math.floor((n.w - 12) / 6.4), r = orgRows(n);
    const mark = okTool(n.tool) ? `<g class="km ${okTool(n.tool)}"><circle cx="14" cy="14" r="7"/><text x="14" y="17.5" text-anchor="middle">${TOOL_MARK[n.tool]}</text></g>` : '';
    nodes += `<g class="${cls}"${n.id ? ` data-sid="${esc(n.id)}" role="button" tabindex="0"` : ''} transform="translate(${n.x},${n.y})"><rect width="${n.w}" height="${n.h}" rx="10"/>${mark}`
      + `<text x="${n.w / 2}" y="${r.label}" text-anchor="middle" font-weight="700">${esc(orgFit(n.label, max))}</text>`
      + (n.sub ? `<text class="t2" x="${n.w / 2}" y="${r.sub}" text-anchor="middle">${esc(orgFit(String(n.sub).toUpperCase(), subMax))}</text>` : '')
      + (n.load ? ['cpu', 'mem'].map((k) => `<text class="ld" x="${n.w / 2}" y="${r[k]}" text-anchor="middle">${esc(orgFit(n.load[k], subMax))}</text>`).join('') : '')
      + '</g>';
  };
  walk(tree);
  return edges + nodes;
}

// 그리기 + 처음 · 모양이 바뀔 때만 화면에 맞춤(본체처럼 1배 아래로는 줄이지 않음 — 넓으면 끌어서 본다)
function drawOrg(sessions, sel) {
  const tree = orgTree(sessions);
  $('sh-org-empty').hidden = tree.children.length > 0;
  orgLayout(tree);
  const b = orgBounds(tree), sig = `${b.x2 | 0}x${b.y2 | 0}`;
  if (sig !== orgView.sig) { orgView.sig = sig; orgView.init = false; }
  $('sh-vp').innerHTML = tree.children.length ? orgSvg(tree, sel) : '';
  orgNodes = [];
  (function each(n) { if (n.kind === 'session') orgNodes.push({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }); n.children.forEach(each); })(tree);
  const box = $('sh-graph').getBoundingClientRect?.() ?? { width: 0, height: 0 };
  if (!orgView.init && box.width) {
    const k = Math.max(0.7, Math.min(1.2, (box.width - 48) / (b.x2 - b.x1), (box.height - 120) / (b.y2 - b.y1)));
    orgView.k = k;
    orgView.x = Math.max(24 - b.x1 * k, (box.width - (b.x2 - b.x1) * k) / 2 - b.x1 * k);
    orgView.y = 72 - b.y1 * k;
    orgView.init = true;
  }
  orgApply();
}
function orgApply() { for (const id of ['sh-vp', 'sh-cur']) $(id).setAttribute('transform', `translate(${orgView.x},${orgView.y}) scale(${orgView.k})`); }
function orgZoom(f, mx, my) {
  const k = Math.min(3, Math.max(0.4, orgView.k * f));
  orgView.x = mx - (mx - orgView.x) * (k / orgView.k);
  orgView.y = my - (my - orgView.y) * (k / orgView.k);
  orgView.k = k;
  orgApply();
}
// 끌어 옮기기 · 휠 확대(마우스 자리 기준) · + − ⌖ 단추 — 노드 위에서 누르면 끌지 않는다(누르기 = 대화 열기)
(() => {
  const svg = $('sh-graph');
  for (const id of ['sh-graph', 'sh-zoom-in', 'sh-zoom-out', 'sh-zoom-fit']) $(id).setAttribute('aria-label', t($(id).getAttribute('aria-label')));
  let drag = null;
  svg.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-sid]')) return; drag = { x: e.clientX - orgView.x, y: e.clientY - orgView.y }; svg.classList.add('drag'); });
  window.addEventListener('pointermove', (e) => { if (!drag) return; orgView.x = e.clientX - drag.x; orgView.y = e.clientY - drag.y; orgApply(); });
  window.addEventListener('pointerup', () => { drag = null; svg.classList.remove('drag'); });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), d = Math.max(-100, Math.min(100, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
    orgZoom(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  const mid = () => { const r = svg.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $('sh-zoom-in').addEventListener('click', () => orgZoom(1.2, ...mid()));
  $('sh-zoom-out').addEventListener('click', () => orgZoom(1 / 1.2, ...mid()));
  $('sh-zoom-fit').addEventListener('click', () => { orgView.init = false; orgView.sig = ''; if (dashSnap) drawOrg(dashSnap.sessions, focus); });
})();
