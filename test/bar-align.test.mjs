// 머리줄 ↔ 목록 맨 윗줄 세로 줄: 왼쪽 여백이 같아야 로고와 목록 탭이 한 세로줄에 선다(사용자 화면에서 어긋났던 것)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../public/css/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const all = ['00-base.css', '01-header.css', '02-list.css'].map(read).join('\n');
const narrow = read('12-narrow.css');
const SP = Object.fromEntries([...read('00-base.css').matchAll(/--(sp-\d):\s*(\d+)px/g)].map((m) => [m[1], Number(m[2])]));
const token = (name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(read('00-base.css'))?.[1].trim();
const rule = (css, sel) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].trim() === sel).map((m) => m[2]).join(';');
const prop = (body, name) => [...body.matchAll(new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+)`, 'g'))].pop()?.[1].trim();
// var(--bar-pad) 같은 토큰은 00-base.css 값으로 풀고, var(--sp-N) · 12px · 0 을 px 로. padding 은 [위, 오른쪽, 아래, 왼쪽]
const expand = (v) => { const m = /^var\(--(bar-[\w-]+)\)$/.exec(v); return m ? token(m[1]) : v; };
const px = (x) => (x === '0' ? 0 : SP[/^var\(--(sp-\d)\)$/.exec(x)?.[1]] ?? parseFloat(x));
const pad = (v) => { const p = expand(v).split(/\s+/).map(px); return [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]; };
const gap = (body) => px(expand(prop(body, 'gap')));

test('머리줄 · 목록 맨 윗줄은 같은 왼쪽 여백(--bar-pad) — 로고 ↔ 목록 탭 한 세로줄', () => {
  const head = pad(prop(rule(all, 'header'), 'padding')), bar = pad(prop(rule(all, '.sort-bar'), 'padding'));
  assert.equal(head[3], bar[3], `왼쪽: 머리줄 ${head[3]} · 목록 맨 윗줄 ${bar[3]}`);
});

test('머리줄 묶음의 단추 사이는 토큰 하나 — 좁은 화면에서 따로 바꾸지 않는다', () => {
  assert.ok(gap(rule(all, '.h-right')) > 0);
  for (const sel of ['.h-right', '.h-side']) assert.equal(prop(rule(narrow, sel), 'gap'), undefined, sel);
});

test('터미널 창 옆 목록은 창과 같은 높이 · 자리(--win-h) — 위아래 끝이 나란하다', () => {
  const side = rule(all, '#term-view #aside'), pane = read('06-dialog.css');
  assert.equal(prop(rule(pane, 'dialog.modal.full'), 'height'), 'var(--win-h)');
  assert.equal(prop(side, 'height'), 'var(--win-h)');
  assert.equal(prop(side, 'top'), 'calc((100dvh - var(--win-h)) / 2)'); // 창은 화면 한가운데
  assert.equal(prop(side, 'border'), prop(rule(pane, '.pane'), 'border')); // 테두리가 같아야 머리 줄 가운데도 같다
  assert.equal(prop(rule(all, 'body:not(.aside-folded) #term-view .sort-bar'), 'height'), `calc(var(--ctl-h) + 2 * ${prop(rule(pane, '.pane'), 'padding')})`);
});
