// 접근성 판정: 계속 움직이는 효과 없음 · 「동작 줄이기」(css) · 포커스가 세션 카드면 Enter 는 그 카드 몫(20-keys.js, 화면 파일을 node:vm 으로)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFront, browserStub, readFront } from './_helpers/vm.mjs';

// 오래 보는 화면이라 계속 깜빡이거나 움직이는 효과는 두지 않는다 — 애니메이션은 한 번만, 「동작 줄이기」면 그것도 끈다(12-narrow.css).
// 예외는 진행 표시(로딩 고리)뿐: 멈춰 있으면 「작업 중」이 멈춘 것처럼 보인다
const LOADING = ['.spinner'];
test('움직임: 끝없는 애니메이션은 로딩 표시(허용 목록)만 · 애니메이션을 쓰는 곳은 모두 「동작 줄이기」 목록에 · 흐르는 점선 타이머 없음', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const css = fs.readdirSync(path.join(dir, 'css')).map((f) => fs.readFileSync(path.join(dir, 'css', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
  const endless = [...css.matchAll(/([^{}]+)\{[^{}]*infinite[^{}]*\}/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()));
  assert.deepEqual(endless, LOADING);
  assert.equal(css.match(/infinite/g).length, LOADING.length); // 규칙 밖(변수 등)에 숨은 infinite 도 없음
  const reduce = css.slice(css.indexOf('prefers-reduced-motion'));
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*animation:\s*(?!none)[^;}]+/g)) {
    for (const sel of m[1].split(',').map((x) => x.trim())) assert.ok(reduce.includes(sel), `「동작 줄이기」에 없음: ${sel}`);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'js', '01-core.js'), 'utf8'), /--flow/);
});

test('단축키: 포커스가 세션 카드(role=button)면 Enter 는 카드 몫(키보드로 고른 다른 카드를 열지 않게), j/k 는 그대로', () => {
  const ignoreKey = loadFront(['20-keys.js'], { document: { addEventListener() {} }, $: () => ({ addEventListener() {} }) }).run('ignoreKey');
  const card = { tagName: 'DIV', getAttribute: (n) => (n === 'role' ? 'button' : null) };
  const div = { tagName: 'DIV', getAttribute: () => null };
  assert.equal(ignoreKey({ key: 'Enter', keyCode: 13 }, card, false), true);
  assert.equal(ignoreKey({ key: 'Enter', keyCode: 13 }, div, false), false);
  assert.equal(ignoreKey({ key: 'j', keyCode: 74 }, card, false), false);
});

// 목록이 창으로 옮겨 가 넓은 화면에서는 Tab 으로 세션에 닿을 길이 없었다(2026-12-23)
test('조직도 카드: Tab 으로 닿으면 j/k 자리도 그 카드 하나로, Enter · Space 는 누르기 한 번(꾹 누름 · 카드 안 단추는 제외)', () => {
  const on = {}, clicks = [], shown = [];
  const node = (key, visible = true) => ({ dataset: { key }, kb: false, classList: { toggle(_, v) { n[key].kb = v; } }, closest() { return this; }, matches: (q) => (q === ':focus-visible' ? visible : q === '.node[data-key]'), dispatchEvent: (e) => clicks.push([key, e.type, e.bubbles]) });
  const n = { a: node('a'), b: node('b'), m: node('m', false) };
  const { run } = loadFront(['20-keys.js'], {
    document: { addEventListener() {}, querySelectorAll: () => Object.values(n) }, $: (q) => ({ addEventListener: (t, f) => { if (q === '#graph') on[t] = f; } }),
    MouseEvent: class { constructor(type, o) { Object.assign(this, { type }, o); } }, revealSel: (g) => shown.push(g.dataset.key), kbKey: 'a',
  });
  on.focusin({ target: n.b });
  assert.deepEqual([run('kbKey'), n.a.kb, n.b.kb, shown], ['b', false, true, ['b']]);
  on.focusin({ target: n.m }); // 마우스로 누른 포커스는 강조를 옮기지 않는다
  assert.equal(run('kbKey'), 'b');
  let stopped = 0;
  const press = (key, extra = {}) => on.keydown({ key, target: n.b, preventDefault: () => { stopped += 1; }, ...extra });
  press('Enter'); press(' '); press(' ', { repeat: true }); press('x'); press('Enter', { target: { matches: () => false } });
  assert.deepEqual(clicks, [['b', 'click', true], ['b', 'click', true]]);
  assert.equal(stopped, 3); // 꾹 누른 Space 도 화면을 굴리지 않게 막는다
  const graph = readFront('03-graph.js');
  assert.match(graph, /tabindex="0" role="button" aria-label=/);
  assert.match(graph, /if \(setHtml\(\$\('#viewport'\)[^\n]* && at\) focusNode\(at\)/); // 2초마다 다시 그려도 자리를 잃지 않게
});

// Enter 가 카드 누르기와 다른 길로 가면 터미널 창을 켜 둔 사람에게 대화 패널이 열린다(2026-12-23)
test('j/k 뒤 Enter: 고른 카드를 누른 것과 같다(미리 보기는 접고) · 접혀서 안 그려진 세션이면 대화 패널', () => {
  const did = [];
  const card = (key) => ({ dataset: { key }, dispatchEvent: (e) => did.push([e.type, key, e.bubbles]) });
  const { run } = loadFront(['20-keys.js'], {
    document: { addEventListener() {}, querySelectorAll: () => [card('a'), card('b')] }, $: () => ({ addEventListener() {} }), narrowScreen: { matches: false },
    MouseEvent: class { constructor(type, o) { Object.assign(this, { type }, o); } }, setPeek: (v) => did.push(['peek', v]), select: (k) => did.push(['select', k]), kbKey: 'b',
  });
  run('openCursor')();
  run("kbKey = 'gone'");
  run('openCursor')();
  assert.deepEqual(did, [['peek', false], ['click', 'b', true], ['peek', false], ['select', 'gone']]);
  assert.match(readFront('20-keys.js'), /e\.key === 'Enter'\)[^\n]*openCursor\(\)/);
});

// 입력 칸 · select · textarea 는 모두 읽기 프로그램이 읽을 이름이 있어야 한다(placeholder · title 만으로는 부족) — 새 작업 창 label 넷이 칸과 따로 놀았다(2026-12-07)
test('이름: index.html 의 입력 칸 · select · textarea 는 label for · label 로 감싸기 · aria-label · aria-labelledby 중 하나, 화면 js 가 만드는 칸은 aria-label', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const fors = new Set([...html.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)].map((m) => m[1]));
  const nameless = [];
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0];
    if (/\btype="hidden"|\shidden[\s/>]/.test(tag)) continue; // 화면에 없는 칸(파일 고르기)
    const id = /\bid="([^"]+)"/.exec(tag)?.[1];
    const before = html.slice(0, m.index);
    const wrapped = before.lastIndexOf('<label') > before.lastIndexOf('</label>');
    const by = /aria-labelledby="([^"]+)"/.exec(tag)?.[1].split(/\s+/) ?? [];
    const named = /aria-label="[^"]+"/.test(tag) || (by.length && by.every((x) => ids.has(x))) || (id && fors.has(id)) || wrapped;
    if (!named) nameless.push(id ?? tag.slice(0, 40));
  }
  assert.deepEqual(nameless, []);
  for (const f of fs.readdirSync(path.join(dir, 'js'))) {
    for (const m of fs.readFileSync(path.join(dir, 'js', f), 'utf8').matchAll(/<(input|select|textarea)\b[^>]*>/g)) assert.match(m[0], /aria-label(ledby)?=/, `${f}: ${m[0].slice(0, 60)}`);
  }
});
