// 모달 틀(public/js/01-core.js 의 openModal · modalClosed · modalDown · modalClick): 열기는 showModal(맨 위 층), ✕ · 바깥 누름으로 닫기,
// 닫힌 뒤엔 연 단추로 포커스를 돌려주고, 그 단추가 사라졌으면(⋯ 메뉴 항목) 대신할 단추로
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const { run } = loadFront(['00-md.js', '01-core.js'], browserStub());
const btn = (visible = true) => ({ isConnected: true, offsetParent: visible ? {} : null, focused: 0, focus() { this.focused++; } });
const dialog = () => {
  const d = { open: false, closedWith: null, cls: 'modal', showModal() { this.open = true; }, close(v) { this.open = false; this.closedWith = v; }, getBoundingClientRect: () => ({ left: 100, right: 500, top: 100, bottom: 400 }) };
  d.closest = (sel) => (sel === 'dialog.modal' ? d : null);
  return d;
};

test('openModal: showModal 로 열고, 닫히면 연 단추로 포커스를 돌려준다 · 이미 열려 있으면 다시 열지 않는다', () => {
  const d = dialog(), opener = btn(), fallback = btn();
  let shown = 0;
  d.showModal = () => { shown++; d.open = true; };
  run('openModal')(d, opener);
  run('openModal')(d, opener);
  assert.equal(shown, 1);
  run('modalClosed')(d, fallback);
  assert.deepEqual([opener.focused, fallback.focused], [1, 0]);
});

test('연 단추가 숨었으면(⋯ 메뉴가 닫힘) 대신할 단추(⋯)로 포커스', () => {
  const d = dialog(), opener = btn(false), fallback = btn();
  run('openModal')(d, opener);
  run('modalClosed')(d, fallback);
  assert.deepEqual([opener.focused, fallback.focused], [0, 1]);
});

// 누르기: 시작한 곳(modalDown) → 뗀 곳(modalClick)
let menu = false;
const { run: runMenu } = loadFront(['00-md.js', '01-core.js'], browserStub({ document: { querySelector: () => (menu ? {} : null) } }));
const press = (from, to = from, e = {}) => { runMenu('modalDown')({ isPrimary: true, button: 0, ...from, ...e }); runMenu('modalClick')(to); };
const at = (target, clientX, clientY) => ({ target, clientX, clientY });
const inside = (d, x = null) => ({ closest: (sel) => (sel === 'dialog.modal' ? d : x) });
const opened = (panes) => Object.assign(dialog(), { open: true, querySelector: () => panes ?? null });

test('바깥 누름: 창 네모 밖(뒤 흐림)에서 시작해 거기서 떼면 닫고, 안쪽 여백 · 안의 것은 그대로 · ✕ 는 닫는다', () => {
  const d = opened(), x = { closest: (sel) => (sel === '[data-close-modal]' ? { closest: () => d } : d) };
  press(at(d, 300, 200)); press(at(inside(d), 300, 200));
  assert.equal(d.open, true);
  press(at(d, 50, 50));
  assert.deepEqual([d.open, d.closedWith], [false, 'cancel']);
  d.open = true;
  runMenu('modalClick')(at(x, 480, 110)); // 키보드로 눌러도(누르기 시작이 없다)
  assert.equal(d.open, false);
  press(at({ closest: () => null }, 5, 5)); // 창 밖 다른 곳은 아무 일 없음
});

test('바깥 누름이 아닌 것: 안에서 끌어 밖에서 놓기 · 밖에서 안으로 · 오른쪽 단추 · 두 번째 손가락 · 메뉴가 펼쳐진 동안의 첫 누름', () => {
  const d = opened(), out = at(d, 50, 50);
  press(at(inside(d), 300, 200), out); press(out, at(d, 300, 200));
  press(out, out, { button: 2 }); press(out, out, { isPrimary: false });
  menu = true; press(out); menu = false;
  assert.equal(d.open, true);
  press(out);
  assert.equal(d.open, false);
});

test('터미널 창의 바깥은 칸들의 네모로 본다: ＋ 둘레 · 아래 띠의 빈 곳은 바깥, 칸 사이 틈 · 페이지 화살표는 아니다', () => {
  const box = { closest: (sel) => (sel === 'dialog.modal' ? d : null), getBoundingClientRect: () => ({ left: 100, right: 460, top: 100, bottom: 400 }) }, d = opened(box);
  press(at(box, 280, 200)); // 틈은 #tv-panes 를 누른 것
  press(at(inside(d), 280, 415)); // 아래 띠의 화살표(꺼진 것도) · 숫자는 창이 아니라 그것을 누른 것
  assert.equal(d.open, true);
  press(at(d, 480, 150));
  assert.equal(d.open, false);
  d.open = true; press(at(d, 200, 415));
  assert.equal(d.open, false);
});

test('openModal: 열 때 returnValue 를 비운다 — 지난번 「확인」(ok) · 「다시 점검」(recheck) 뒤 Esc 로 닫아도 그 일이 다시 돌지 않게', () => {
  const d = dialog();
  d.returnValue = 'ok'; // 지난번 「닫기」 단추로 닫힌 창
  run('openModal')(d, btn());
  assert.equal(d.returnValue, ''); // 이번에 Esc 로 닫으면(브라우저는 값을 안 바꿈) '' 그대로 → 닫기 명령을 보내지 않는다
});

test('창(dialog)은 모두 openModal 로 연다 — showModal 을 직접 부르는 곳은 openModal 안 한 곳뿐', async () => {
  const fs = await import('node:fs');
  const dir = new URL('../public/js/', import.meta.url); // import.meta.dirname 은 Node 20.11 부터라 쓰지 않는다
  const calls = fs.readdirSync(dir).flatMap((f) => fs.readFileSync(new URL(f, dir), 'utf8').split('\n').map((l, i) => [f, i + 1, l]))
    .filter(([, , l]) => /\.showModal\(/.test(l) && !/^\s*\/\//.test(l));
  assert.deepEqual(calls.map(([f, , l]) => [f, l.trim()]), [['01-core.js', 'if (!dlg.open) dlg.showModal();']]);
});

test('index.html 의 닫기 단추(data-close-modal)는 모두 자기가 든 창을 닫는다 · 「새 작업」 창은 바깥을 눌러도 그대로', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  let seen = 0;
  for (const [, attrs, body] of html.matchAll(/<dialog\b([^>]*)>([\s\S]*?)<\/dialog>/g)) {
    const isModal = /class="[^"]*\bmodal\b/.test(attrs), id = attrs.match(/id="([^"]+)"/)[1];
    const d = opened();
    d.closest = (sel) => (sel === 'dialog' || (sel === 'dialog.modal' && isModal) ? d : null);
    for (const _ of body.matchAll(/<button\b[^>]*\bdata-close-modal\b/g)) {
      seen++; d.open = true;
      const b = { closest: (sel) => (sel === '[data-close-modal]' ? b : d.closest(sel)) };
      press(at(b, 300, 200));
      assert.deepEqual([d.open, d.closedWith], [false, 'cancel'], id);
    }
    if (id === 'spawn-dlg') { d.open = true; press(at(d, 50, 50)); assert.equal(d.open, true); }
  }
  assert.equal(seen, html.split('data-close-modal').length - 1);
  assert.ok(seen > 5);
});
