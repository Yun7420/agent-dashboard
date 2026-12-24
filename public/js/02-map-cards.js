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
const ICO_MAC = '<rect class="tile" x="8" y="8" width="30" height="30" rx="8"/><path class="ico" d="M17.5,16 h11 a1.5,1.5 0 0 1 1.5,1.5 v6 a1.5,1.5 0 0 1 -1.5,1.5 h-11 a1.5,1.5 0 0 1 -1.5,-1.5 v-6 a1.5,1.5 0 0 1 1.5,-1.5 z M14,28 h18"/>';
// 이름을 두 줄까지: 단어 사이에서 나누고(첫 단어가 한 줄보다 길면 글자에서), 둘째 줄도 넘치면 …
function wrap2(s, px, size) {
  if (textW(s, size) <= px) return [String(s)];
  const words = String(s).split(' ');
  let n = 0;
  while (textW(words.slice(0, n + 1).join(' '), size) <= px) n++;
  if (n) return [words.slice(0, n).join(' '), fitW(words.slice(n).join(' '), px, size)];
  const cs = [...String(s)];
  while (textW(cs.slice(0, n + 1).join(''), size) <= px) n++;
  return [cs.slice(0, n).join(''), fitW(cs.slice(n).join('').trimStart(), px, size)];
}
const lockWord = (s) => (sealed(s) ? t('Locked') : s.locked ? t('Unlocked for now') : t('Not locked'));
// 「기억」 알약: 카드 위 테두리 한가운데(나무 선이 닿는 곳). 늘 그리고, 바뀜 색 · 누르기는 26-rules.js. 메시지 선은 이 폭 바깥에 닿는다(02-map-links.js)
const hasMem = (n) => n.kind === 'session' && n.tool === 'claude';
const MEM_W = Math.ceil(textW(t('Auto mem'), 10)) + 18;
const memPill = (n) => `<g class="rb mem" tabindex="0" role="button" aria-label="${esc(t('Auto memory'))}" data-rules-open="${esc(n.key)}"><title>${esc(t('Auto memory'))}</title><rect x="${(n.w - MEM_W) / 2}" y="-10" width="${MEM_W}" height="20" rx="10"/><text text-anchor="middle" x="${n.w / 2}" y="3.6">${esc(t('Auto mem'))}</text></g>`;
function sessionCard(n) {
  const { w, load, ctx } = n;
  const tip = [STATUS_KO[n.status], load?.tip, ctx && `${t('Context')} ${ctx.percent}% · ${fmtTok(ctx.used)} / ${fmtTok(ctx.window)} ${t('tokens')}`, n.lock].filter(Boolean).join(' · ');
  const part = (k) => `<tspan${load.hot === k ? ' class="hot"' : ''}>${esc(load[k])}</tspan>`; // 무거움(두 번 연속)이면 그 숫자만 강조
  return `<title>${esc(tip)}</title>${kmarkSvg(n.tool, 12, 12, 22)}<circle class="st" cx="${w - 19}" cy="23" r="${n.status === 'background' ? 3.6 : 4.2}"/>`
    + wrap2(n.label, w - 26, 13).map((s, i) => txt('nm', 13, 54 + i * 16, s)).join('')
    + (load ? `<text class="t2" x="13" y="96">${part('cpu')} · ${part('mem')}</text>` : '')
    + `<g transform="translate(${w - 25},85.5)">${n.shut ? LOCK_ICON : LOCK_OPEN_ICON}</g>`
    + (hasMem(n) ? memPill(n) : '');
}
// 카드 안쪽(테두리 상자 · 고리는 03-graph.js): 컴퓨터 · 도구 · 폴더 · 서브에이전트 · 세션
function cardBody(n) {
  if (n.kind === 'session') return sessionCard(n);
  if (n.kind === 'root') return ICO_MAC + txt('nm', 48, 27.5, fitW(n.label, n.w - 60));
  if (n.kind === 'sub') return txt('nm', 12, 19.5, fitW(n.label, n.w - 24)) + (n.sub ? txt('t2', 12, 35, fitW(n.sub, n.w - 24, 11)) : '');
  return n.tool ? kmarkSvg(n.tool, 8, 8) + txt('nm', 48, 27.5, fitW(n.label, 80)) : ICO_DIR + txt('nm', 52, 30.5, fitW(n.label, n.w - 60)); // 폴더 둘째 줄(CLAUDE.md)은 26-rules.js
}
