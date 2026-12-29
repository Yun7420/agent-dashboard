// 계절 배경(⋯ 메뉴): 뒷배경에서만 옅게 천천히 내리는 꽃잎 · 가는 비 · 낙엽 · 눈. 처음엔 끔 — 끄면 canvas 도 타이머도 없다.
// canvas 는 하나뿐이고 지금 보이는 자리로 옮겨 다닌다: 터미널 창이 열려 있으면 칸들 뒤, 아니면 조직도 뒤
// 부담은 그리는 양이 아니라 화면을 다시 합치는 횟수에서 온다(2026-12-29 잼) — 천천히 내리는 것이라 초당 15번이면 된다
const SEASON_FPS = 15, SEASON_AREA = 1600 * 860; // n 은 이 넓이에서의 개수 — 화면이 넓으면 그만큼 늘되 1.5배까지
// 가까움 z(0 ~ 1)가 크기 · 빠르기 · 진하기를 함께 정한다. size · speed: [멀 때, 가까울 때] (px · px/초), sway: 좌우로 흔들리는 폭, turn: 도는 빠르기
const SEASONS = {
  spring: { n: 95, size: [3.4, 6.4], speed: [12, 30], sway: 16, turn: .5, draw: petal },
  summer: { n: 210, size: [9, 29], speed: [90, 200], sway: 0, turn: 0, draw: rain },
  autumn: { n: 75, size: [3.6, 7], speed: [14, 36], sway: 20, turn: .6, draw: leaf },
  winter: { n: 260, size: [.7, 2.4], speed: [9, 28], sway: 8, turn: 0, draw: snow },
};
function petal(g, s) { // 끝이 살짝 갈라진 벚꽃잎
  g.moveTo(0, s); g.bezierCurveTo(-1.1 * s, .3 * s, -.8 * s, -.9 * s, -.18 * s, -s); g.lineTo(0, -.68 * s); g.lineTo(.18 * s, -s); g.bezierCurveTo(.8 * s, -.9 * s, 1.1 * s, .3 * s, 0, s);
}
function leaf(g, s) { g.moveTo(0, -s); g.quadraticCurveTo(.8 * s, -.1 * s, 0, s); g.quadraticCurveTo(-.8 * s, -.1 * s, 0, -s); }
function snow(g, s) { g.arc(0, 0, s, 0, 7); }
function rain(g, s) { g.moveTo(.06 * s, -s / 2); g.lineTo(-.06 * s + .35, s / 2); g.lineTo(-.06 * s - .35, s / 2); } // 위로 갈수록 가늘어지는 줄

// 흐린 조각을 미리 한 번만 그려 둔다(매 프레임 흐리게 하면 무겁다). 흐림은 그림자로 — 사파리에는 canvas filter 가 없다
const SEASON_DEPTHS = 6;
function seasonSprites(kind, scale) {
  const { size: [a, b], draw } = SEASONS[kind], css = getComputedStyle(document.documentElement);
  return css.getPropertyValue(`--season-${kind}`).trim().split(/\s+/).map((color) => Array.from({ length: SEASON_DEPTHS }, (_, i) => {
    const z = i / (SEASON_DEPTHS - 1), s = a + (b - a) * z, side = Math.ceil(2 * s + 8), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = c.height = side * scale;
    Object.assign(g, { fillStyle: color, shadowColor: color, shadowBlur: 2 * (1.3 - z) * scale, shadowOffsetX: 2 * c.width }); // 조각은 canvas 밖에 그리고 그림자만 안에 남긴다
    g.setTransform(scale, 0, 0, scale, c.width / 2 - 2 * c.width, c.width / 2);
    g.beginPath(); draw(g, s); g.fill();
    return { c, side, z };
  }));
}

let seasonOn = null; // 켜져 있을 때만: { kind, el, g, scale, bits, watch, size, timer, at }
const seasonHost = () => ($('#term-view').open ? $('#term-view') : $('main'));
function seasonStart(kind) {
  const el = document.createElement('canvas'), scale = Math.min(devicePixelRatio || 1, 2), sprites = seasonSprites(kind, scale), S = SEASONS[kind];
  el.id = 'season'; el.setAttribute('aria-hidden', 'true');
  const mix = ([a, b], z) => a + (b - a) * z;
  const bits = Array.from({ length: Math.ceil(S.n * 1.5) }, () => {
    const depth = Math.floor(Math.random() ** 1.8 * SEASON_DEPTHS), look = sprites[Math.floor(Math.random() * sprites.length)][depth];
    return { ...look, x: Math.random(), y: Math.random(), v: mix(S.speed, look.z) * (.85 + .3 * Math.random()), p: 7 * Math.random(), w: .4 + .5 * Math.random(), dir: Math.random() < .5 ? -1 : 1 };
  });
  seasonOn = { kind, el, g: el.getContext('2d'), scale, bits, timer: 0, at: 0 };
  seasonOn.size = new ResizeObserver(() => { el.width = el.clientWidth * scale; el.height = el.clientHeight * scale; seasonDraw(); });
  seasonOn.size.observe(el);
  seasonOn.watch = new MutationObserver(seasonSeat); // 창이 열리고 닫힐 때
  seasonOn.watch.observe(document.body, { subtree: true, attributeFilter: ['open'] });
  seasonSeat();
}
function seasonStop() {
  if (!seasonOn) return;
  clearInterval(seasonOn.timer); seasonOn.watch.disconnect(); seasonOn.size.disconnect(); seasonOn.el.remove();
  seasonOn = null;
}
// 보이는 자리로 옮기고, 움직일 때만 타이머를 둔다: 탭이 숨었거나 「동작 줄이기」거나 다른 창이 위를 덮고 있으면 멈춘 그림
function seasonSeat() {
  if (!seasonOn) return;
  const host = seasonHost(), still = document.hidden || reduceMotion.matches || Boolean(document.querySelector('dialog[open]:not(#term-view)'));
  if (seasonOn.el.parentElement !== host) host.prepend(seasonOn.el);
  if (still) { clearInterval(seasonOn.timer); seasonOn.timer = 0; }
  else seasonOn.timer ||= setInterval(() => { seasonOn.at += 1 / SEASON_FPS; seasonDraw(); }, 1000 / SEASON_FPS);
}
function seasonDraw() {
  const { kind, el, g, scale, bits, at } = seasonOn, S = SEASONS[kind], w = el.width / scale, h = el.height / scale;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, el.width, el.height);
  const n = Math.min(bits.length, Math.round(S.n * w * h / SEASON_AREA));
  for (let i = 0; i < n; i++) {
    const b = bits[i], fall = b.y * h + b.v * at, span = h + b.side, lap = Math.floor(fall / span); // 바닥을 지나면 위에서 다른 자리로
    const x = (b.x + lap * .618) % 1 * w + S.sway * Math.sin(at * b.w + b.p) - (S.sway ? 0 : .12 * (fall % span)), y = fall % span - b.side / 2;
    const turn = S.turn ? b.p + b.dir * S.turn * b.w * at : 0, flat = S.turn ? .7 + .3 * Math.sin(at * b.w * 1.3 + b.p) : 1; // 돌면서 살짝 눕는다
    const cos = Math.cos(turn) * scale, sin = Math.sin(turn) * scale;
    g.globalAlpha = .16 + .36 * b.z;
    g.setTransform(cos * flat, sin * flat, -sin, cos, ((x % w) + w) % w * scale, y * scale);
    g.drawImage(b.c, -b.side / 2, -b.side / 2, b.side, b.side);
  }
}
function seasonSet(kind) { seasonStop(); if (Object.hasOwn(SEASONS, kind)) seasonStart(kind); }

$('#season-pick').value = pref.season ?? '';
$('#season-pick').addEventListener('change', (e) => { if (e.target.value) pref.season = e.target.value; else delete pref.season; savePref(); seasonSet(pref.season); });
document.addEventListener('visibilitychange', seasonSeat);
reduceMotion.addEventListener?.('change', seasonSeat);
seasonSet(pref.season);
