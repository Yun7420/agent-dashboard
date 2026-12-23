// 창 크기 한 규칙(12-11 — 설정 창 · 시작 안내가 화면 밖까지 늘어났다): 모든 <dialog> 는 머리 · 본문(.modal-b) · 아래 단추 줄,
// 높이는 화면 80% 까지(넘치면 본문만 스크롤), 폭은 보통 520 · 넓음(.wide) 760 두 단계 — 창마다 따로 정한 폭이 없어야 한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync('public/index.html', 'utf8');
const css = fs.readdirSync('public/css').map((f) => fs.readFileSync(`public/css/${f}`, 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
// 터미널 창의 머리 · 본문은 칸마다 js 가 만든다(29-term-split.js) — 칸 하나를 넣어 같은 규칙으로 본다
const pane = fs.readFileSync('public/js/29-term-split.js', 'utf8').match(/el\.innerHTML = `(.*)`;/)[1];
const dialogs = [...html.replace(/<div id="tv-panes">.*<\/div>/, pane).matchAll(/<dialog id="([^"]+)"[^>]*>([\s\S]*?)<\/dialog>/g)];

test('모든 창에 본문(.modal-b) 하나 — 머리 · 아래 단추 줄은 그 밖', () => {
  assert.ok(dialogs.length >= 10);
  const open = (t) => (t.match(/<div\b/g) ?? []).length - (t.match(/<\/div>/g) ?? []).length; // 열린 div 수
  for (const [, id, body] of dialogs) {
    assert.equal((body.match(/class="modal-b"/g) ?? []).length, 1, id);
    const b = body.lastIndexOf('<div', body.indexOf('class="modal-b"')), head = body.search(/class="modal-h"|<h3[ >]/), row = body.search(/<div class="row">/);
    assert.ok(head >= 0 && head < b, `${id}: 머리가 본문 앞`);
    if (row >= 0) assert.equal(open(body.slice(b, row)), 0, `${id}: 단추 줄은 본문 밖`);
  }
});

test('높이 80% · 본문만 스크롤 · 폭은 두 단계(창마다 따로 정한 폭 없음)', () => {
  assert.match(css, /dialog\[open\] \{ display: flex; flex-direction: column; max-height: 80dvh; \}/);
  assert.match(css, /\.modal-b \{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  assert.match(css, /dialog \{[^}]*width: min\(520px, 92vw\);/);
  assert.match(css, /\.modal\.wide \{ width: min\(760px, 94vw\); \}/);
  // 창 자체를 고르는 규칙(마지막 고르기가 그 창 id · :is(창 id …))에 폭이 없어야 한다 — 안쪽 요소(#lock-dlg .lock-sess 등)는 상관없음
  const ids = new Set(dialogs.map(([, id]) => id));
  const targetsDialog = (sel) => {
    const last = sel.trim().split(/\s+(?![^(]*\))/).at(-1) ?? '';
    return [...last.matchAll(/#([\w-]+)/g)].some(([, id]) => ids.has(id));
  };
  for (const [, sel, decl] of css.matchAll(/([^{}]*)\{([^}]*)\}/g)) {
    if (sel.split(/,(?![^(]*\))/).some(targetsDialog)) assert.doesNotMatch(decl, /(^|;)\s*(max-)?width:/, `${sel.trim()}: 창마다 폭을 따로 두지 않는다`);
  }
});

test('본문 첫 요소엔 음수 위 여백이 없다 — 스크롤 칸 위에서 잘린다(부제 줄 · 12-11)', () => {
  for (const [, id, body] of dialogs) {
    const first = body.split('class="modal-b">')[1].match(/<(?!!--)[a-z][^>]*>/)[0];
    for (const cls of (first.match(/class="([^"]+)"/)?.[1] ?? '').split(/\s+/).filter(Boolean)) {
      for (const [, sel, decl] of css.matchAll(/([^{}]*)\{([^}]*)\}/g)) {
        if (new RegExp(`\\.${cls}\\s*$`).test(sel.split(',').at(-1))) assert.doesNotMatch(decl, /margin(-top)?:\s*(calc\(-|-)/, `${id} .${cls}`);
      }
    }
  }
});
