// 접힌 목록 띠(64px · 600px 이하 56px) 맨 위 단추줄(사용자 화면: 860 이하에서 단추가 띠를 넘어 오른쪽이 잘렸다)
// CSS 값으로 셈한다: 단추 폭 + 좌우 여백이 띠 폭 안이어야. 휴대폰 누를 자리 40px 도 지킨다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../public/css/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const base = read('00-base.css'), list = read('02-list.css'), narrow = read('12-narrow.css');
const SP = Object.fromEntries([...base.matchAll(/--(sp-\d):\s*(\d+)px/g)].map((m) => [m[1], Number(m[2])]));
const px = (v) => (v.startsWith('var(') ? SP[/--(sp-\d)/.exec(v)[1]] : parseFloat(v) || 0);
const rule = (css, sel) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].trim() === sel)?.[2] ?? '';
const prop = (body, name) => new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+)`).exec(body)?.[1].trim();
const phone = /@media \(max-width: 600px\) \{([\s\S]*?)\n\}/.exec(narrow)[1];

test('접힌 띠 단추줄은 띠 폭 안 — 목록 열기 단추 하나(860 이하 32px · 600 이하 40px, 띠 56px)', () => {
  const pad = prop(rule(list, 'body.aside-folded .sort-bar'), 'padding').split(/\s+(?![^(]*\))/);
  const aw = Number(/--aw:\s*(\d+)px/.exec(/@media \(max-width: 860px\) \{([\s\S]*?)\n\}/.exec(narrow)[1])[1]);
  const awPhone = Number(/--aw:\s*(\d+)px/.exec(phone)[1]);
  const w40 = Number(/min-width:\s*(\d+)px/.exec(phone)[1]);
  for (const [label, strip, w] of [['860 이하', aw, 32], ['600 이하', awPhone, w40]]) {
    const need = 2 * px(pad[1] ?? pad[0]) + w;
    assert.ok(need <= strip, `${label}: 단추줄 ${need}px > 띠 ${strip}px`);
  }
});

test('600px 이하 누를 자리 40px — 접힌 띠의 목록 열기 단추(.icon-btn)', () => {
  const line = /([^{};]+)\{\s*min-width:\s*40px;\s*height:\s*40px;?\s*\}/.exec(phone);
  assert.ok(line[1].split(',').map((s) => s.trim()).includes('.icon-btn'));
});
