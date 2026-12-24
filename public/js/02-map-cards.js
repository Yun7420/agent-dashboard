// 조직도 카드 안쪽 그림과 둥근 직각 선(03-graph.js 가 노드 · 선마다 부른다). 자리는 여기 한 곳, 색은 03-graph.css
// 글자 폭은 어림(글자 크기의 배수) — 2초마다 다시 그리는 화면이라 재지 않는다. 실제보다 조금 넓게 잡아 칸을 넘지 않게
const chW = (c) => (c > '\u2e80' ? 0.98 : /[A-Z0-9%~+@&_→←]/.test(c) ? 0.68 : /[mw…]/.test(c) ? 0.86 : /[ .,:;·'|()[\]\-/ijlftr]/.test(c) ? 0.38 : 0.6);
const textW = (s, size = 12) => [...String(s)].reduce((a, c) => a + chW(c), 0) * size;
// px 안에 들어가게 자르기(넘치면 …)
function fitW(s, px, size = 12) {
  if (textW(s, size) <= px) return String(s);
  let out = '', w = 0.86 * size;
  for (const c of String(s)) { w += chW(c) * size; if (w > px) break; out += c; }
  return `${out.trimEnd()}…`;
}
// 위아래로 나가 가로로 꺾이는 선(모서리만 둥글게): my = 가로 줄 높이. 나무 선은 두 칸 사이, 메시지 선은 두 카드 위
function elbow(x1, y1, x2, y2, my) {
  const dx = x2 - x1;
  if (Math.abs(dx) < 2) return `M${x1},${y1} V${y2}`;
  const r = Math.min(12, Math.abs(dx) / 2, Math.abs(my - y1), Math.abs(y2 - my)), s = Math.sign(dx), a = Math.sign(my - y1), b = Math.sign(y2 - my);
  return `M${x1},${y1} V${my - a * r} Q${x1},${my} ${x1 + s * r},${my} H${x2 - s * r} Q${x2},${my} ${x2},${my + b * r} V${y2}`;
}
const txt = (cls, x, y, s) => `<text class="${cls}" x="${x}" y="${y}">${esc(s)}</text>`;
const ICO_DIR = '<rect class="tile" x="11" y="11" width="30" height="30" rx="8"/><path class="ico" d="M19,21.5 h5 l2,2.5 h7 v8.5 h-14 z"/>';
const ICO_MAC = '<path class="ico" d="M15.5,10 h11 a1.5,1.5 0 0 1 1.5,1.5 v6 a1.5,1.5 0 0 1 -1.5,1.5 h-11 a1.5,1.5 0 0 1 -1.5,-1.5 v-6 a1.5,1.5 0 0 1 1.5,-1.5 z M12,22 h18"/>';
const rootW = (label) => Math.min(184, Math.max(136, Math.ceil(textW(label) + 54)));
function sessionCard(n) {
  const { w, load, ctx } = n, p = ctx ? Math.max(0, Math.min(100, ctx.percent)) : 0;
  const tip = [load?.tip, ctx && `${t('Context')} ${ctx.percent}% · ${fmtTok(ctx.used)} / ${fmtTok(ctx.window)} ${t('tokens')}`].filter(Boolean).join(' · ');
  const part = (k) => `<tspan${load.hot === k ? ' class="hot"' : ''}>${esc(load[k])}</tspan>`; // 무거움(두 번 연속)이면 그 숫자만 강조
  return `${tip ? `<title>${esc(tip)}</title>` : ''}${kmarkSvg(n.tool, 11, 11)}${txt('nm', 52, 23, fitW(n.label, w - 60))}`
    + `<circle class="st" cx="55.5" cy="36" r="${n.status === 'background' ? 2.8 : 3.2}"/>${txt('st', 64, 40, fitW(n.sub, w - 70, 11))}`
    + (load ? `<text class="t2" x="12" y="63">${part('cpu')} · ${part('mem')}</text>` : '')
    + (ctx ? `<g class="ctx ${ctxLevel(p)}"><rect x="12" y="88" width="40" height="4" rx="2"/><rect class="v" x="12" y="88" width="${+(p * 0.4).toFixed(1)}" height="4" rx="2"/></g>${txt('t2', 58, 94, `${ctx.percent}%`)}` : '');
}
// 카드 안쪽(테두리 상자 · 고리는 03-graph.js): 컴퓨터 알약 · 도구 · 폴더 · 서브에이전트 · 세션
function cardBody(n) {
  if (n.kind === 'session') return sessionCard(n);
  if (n.kind === 'root') return ICO_MAC + txt('nm', 38, 21.5, fitW(n.label, n.w - 50));
  if (n.kind === 'sub') return txt('nm', 12, 19.5, fitW(n.label, n.w - 24)) + (n.sub ? txt('t2', 12, 35, fitW(n.sub, n.w - 24, 11)) : '');
  return n.tool ? kmarkSvg(n.tool, 8, 8) + txt('nm', 48, 27.5, fitW(n.label, 80)) : ICO_DIR + txt('nm', 52, 30.5, fitW(n.label, n.w - 60)); // 폴더 둘째 줄(CLAUDE.md)은 26-rules.js
}
