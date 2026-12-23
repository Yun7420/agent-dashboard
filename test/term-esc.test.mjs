// 터미널 창의 Esc(public/js/27-term-esc.js): 작업 중이면 2초 안에 두 번 눌러야 보낸다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const TEXT = '한 번 더 누르면 작업을 멈춰요';
function open(status = 'working') {
  const note = { textContent: '' }, timers = new Map();
  let n = 0;
  const { run, ctx } = loadFront(['27-term-esc.js'], browserStub({
    $: () => note, state: { sessions: [{ key: 'a', status }, { key: 'b', status: 'working' }] },
    setTimeout: (f, ms) => { assert.equal(ms, 2000); timers.set(++n, f); return n; }, clearTimeout: (id) => timers.delete(id),
  }));
  const me = (key) => { ctx.term = { key }; };
  me('a');
  const esc = (repeat = false) => { ctx.term.repeat = repeat; return run('termEsc(term)'); };
  return { esc, note, me, ctx, late: () => { for (const [id, f] of [...timers]) { timers.delete(id); f(); } } };
}

test('작업 중: 첫 Esc 는 알리기만, 2초 안의 두 번째를 한 번 보내고 다시 처음부터', () => {
  const v = open();
  assert.deepEqual([v.esc(), v.note.textContent], [false, TEXT]);
  assert.deepEqual([v.esc(), v.note.textContent], [true, '']);
  assert.equal(v.esc(), false);
});

test('2초가 지나면 글이 사라지고 처음부터', () => {
  const v = open();
  v.esc(); v.late();
  assert.equal(v.note.textContent, '');
  assert.deepEqual([v.esc(), v.note.textContent], [false, TEXT]);
});

test('꾹 눌러 반복된 Esc 는 두 번째로 치지 않는다', () => {
  const v = open();
  assert.deepEqual([v.esc(), v.esc(true), v.esc(true), v.esc()], [false, false, false, true]);
  assert.equal(v.esc(true), false, '보낸 뒤에도 계속 누르고 있으면 더 보내지 않는다');
  assert.equal(v.note.textContent, '');
});

test('작업 중이 아니면 바로 보낸다 — 기다리는 사이 끝났으면 글도 지운다', () => {
  for (const s of ['idle', 'waiting', 'background']) assert.equal(open(s).esc(), true, s);
  assert.equal(open('idle').esc(true), true);
  const v = open();
  v.esc(); v.ctx.state.sessions[0].status = 'idle';
  assert.deepEqual([v.esc(), v.note.textContent], [true, '']);
});

test('다른 세션으로 바꾸면 처음부터 · 다른 알림(재연결)은 지우지 않는다', () => {
  const v = open();
  v.esc(); v.me('b'); v.note.textContent = ''; // 창을 바꾸면 28-term.js 가 비운다
  assert.equal(v.esc(), false);
  v.note.textContent = '재연결 중…'; v.late();
  assert.equal(v.note.textContent, '재연결 중…');
});

test('단독 Esc 만 거른다: 화살표 · Option 조합 · Ctrl+C · 글은 그대로 보낸다', () => {
  const js = readFileSync(new URL('../public/js/28-term.js', import.meta.url), 'utf8');
  const body = js.match(/x\.onData\(\((d)\) => \{ (if .*) \}\);/)[2];
  const sent = [];
  const send = new Function('d', 'me', 'termEsc', 'termSend', body);
  for (const d of ['\x1b', '\x1b[A', '\x1bb', '\x1b\x1b', '\x03', 'a']) send(d, {}, () => false, (_, v) => sent.push(v));
  assert.deepEqual(sent, ['\x1b[A', '\x1bb', '\x1b\x1b', '\x03', 'a']);
});
