// 세션 잠금 × 대시보드 터미널: 같은 창의 터미널과 그 안에서 돈 에이전트는 한 잠금 항목으로 묶인다(lib/session-lock.mjs).
// 세션의 term = { id } 는 「대시보드가 연 터미널 안에서 돈다」는 표시, 터미널 자신의 key 는 term:<id>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSessionLock, LOCK_LIMITS } from '../lib/session-lock.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const PW = 'correct horse 9';
const mk = (seed) => {
  const file = path.join(tmpDir('ad-lock-term-'), 'lock.json');
  if (seed) fs.writeFileSync(file, JSON.stringify(seed));
  let clock = 1_000_000;
  const open = () => createSessionLock({ file, now: () => clock, mono: () => clock });
  return { file, open, L: open(), tick: (ms) => { clock += ms; } };
};
const term = (id, title = 'api') => ({ key: `term:${id}`, tool: 'term', title, status: 'idle', term: { id } });
const agent = (id, title, t, tool = 'claude') => ({ key: `${tool}:${id}`, tool, title, status: 'working', lastPrompt: '비밀', ...(t ? { term: { id: t } } : {}) });
const ended = (s) => { const { term: _t, ...x } = s; return { ...x, status: 'ended' }; }; // 끝난 세션은 창을 모른다 — key 만으로 잠겨 있어야

test('터미널을 잠그면: 안에서 켠 claude · codex 는 처음 본 순간부터 잠김 · 끝난 뒤 기록도 · 서버를 다시 켜도', async () => {
  const { L, open } = mk();
  await L.add(term('t1'), PW, PW);
  const c = agent('c1', 'New work', 't1'), x = agent('x1', 'Codex work', 't1', 'codex');
  const out = L.view({ sessions: [c, x], links: [] }).sessions; // 첫 틱: 앞서 부른 것 없이 바로 보내는 판
  assert.ok(out.every((s) => s.locked && !('lastPrompt' in s)));
  for (const lock of [L, open()]) {
    for (const s of [ended(c), ended(x), { key: 'claude:c1' }, { key: 'claude:c1', title: '바꾼 이름' }, term('t1')]) assert.equal(lock.denied('A', s), true, s.key);
  }
  assert.equal(L.forNotify([ended(c)])[0].title, '잠긴 세션');
});

test('claude 를 잠그면: 그 창의 터미널도 잠김 — claude 가 끝나고 서버가 다시 켜져도 · 이름으로만 잠긴 claude 도', async () => {
  const { L, open } = mk();
  const c = agent('c1', 'Secret', 't1');
  await L.add(c, PW, PW);
  assert.equal(open().isLocked(term('t1')), true);
  assert.equal(L.isLocked(agent('c9', 'Secret', 't2')), true); // 새 key, 이름만 같음
  assert.equal(open().isLocked(term('t2')), true);
  assert.equal(open().isLocked(ended(agent('c9', '딴 이름'))), true);
});

test('두 에이전트가 한 창에: 목록 차례와 상관없이 첫 틱부터 둘 다 잠김', async () => {
  const { L } = mk();
  await L.add(agent('b', 'Locked one'), PW, PW);
  const a = agent('a', 'Plain', 't1'), b = agent('b', 'Locked one', 't1');
  assert.deepEqual(L.view({ sessions: [a, b], links: [] }).sessions.map((s) => s.locked), [true, true]);
  const two = mk();
  await two.L.add(agent('b', 'Locked one'), PW, PW);
  assert.deepEqual(two.L.forNotify([a, b]).map((s) => s.title), ['잠긴 세션', '잠긴 세션']);
});

test('풀기 · 다시 잠그기 · 지우기는 묶음에 한 번', async () => {
  const { L, tick } = mk();
  const t = term('t1'), c = agent('c1', 'Work', 't1');
  await L.add(t, PW, PW);
  assert.equal(L.isLocked(c), true);
  assert.deepEqual(await L.unlock('A', PW, t), { ok: true });
  for (const s of [t, c, ended(c)]) assert.equal(L.denied('A', s), false);
  assert.equal(L.denied('B', c), true); // 다른 브라우저는 그대로
  assert.equal(L.denied('A', agent('c2', 'Next', 't1')), false); // 푼 동안 새로 켠 것도 같은 묶음
  L.relock('A', c);
  for (const s of [t, ended(c), { key: 'claude:c2' }]) assert.equal(L.denied('A', s), true);
  await L.unlock('A', PW, c);
  tick(LOCK_LIMITS.unlockMs + 1);
  assert.equal(L.denied('A', t), true);
  await L.remove(L.titles()[0], PW);
  for (const s of [t, c, ended(c)]) assert.equal(L.isLocked(s), false);
});

test('서로 다른 터미널은 묶이지 않는다: 이름이 같아도 · 닫고 같은 폴더에서 새로 연 것도 · 이름이 같은 claude 도', async () => {
  const { L } = mk();
  await L.add(term('t1', 'api'), PW, PW);
  for (const s of [term('t2', 'api'), agent('c1', 'api'), agent('c2', 'x', 't2')]) assert.equal(L.isLocked(s), false, s.key);
  // 이름이 같은 것을 또 잠그면 항목은 따로 — 하나를 풀거나 지워도 다른 것은 잠긴 채
  await L.add(term('t2', 'api'), PW);
  await L.unlock('A', PW, term('t1'));
  await L.add(agent('c1', 'api'), PW); // claude 는 이름으로도 잡으므로 이름 「api」는 claude 항목이 갖는다
  assert.equal(new Set(L.titles()).size, 3);
  assert.equal(L.denied('A', term('t1')), false); // 표시 이름이 밀려도 풀림은 그 항목을 따라간다
  assert.equal(L.denied('A', term('t2')), true);
  assert.equal(L.denied('A', agent('c1', 'api')), true);
  assert.equal(L.isLocked(term('t5', 'api')), false); // claude 의 이름 잠금이 폴더 이름이 같은 터미널까지 잡지 않는다
  await L.remove('api', PW);
  assert.equal(L.isLocked(agent('c1', 'api')), false);
  assert.equal(L.isLocked(term('t1')) && L.isLocked(term('t2')), true);
});

test('resume: 잠긴 claude 를 다른 터미널에서 이어 켜면 그 터미널도 잠김 · 원래 터미널도 그대로 · 상관없는 터미널은 아님', async () => {
  const { L } = mk();
  await L.add(agent('c1', 'Secret', 't1'), PW, PW);
  assert.equal(L.isLocked(term('t2')), false);
  assert.equal(L.isLocked(agent('c1', 'Secret', 't2')), true);
  for (const id of ['t1', 't2']) assert.equal(L.isLocked(term(id)), true);
  assert.equal(L.isLocked(term('t3')), false);
});

test('resume: 따로 잠긴 claude 와 따로 잠긴 터미널이 만나면 둘 다 풀려야 열림 — 한쪽만 풀거나 지워도 잠긴 채', async () => {
  const { L } = mk();
  const alone = agent('c1', 'Secret'), t = term('t2', 'web'), both = agent('c1', 'Secret', 't2');
  await L.add(alone, PW, PW);
  await L.add(term('t0', 'zero'), PW);
  await L.add(t, PW);
  await L.unlock('A', PW, alone); // 만나기 전에 claude 만 푼 브라우저
  assert.equal(L.denied('A', both), true);
  assert.equal(L.denied('A', t), true);
  assert.deepEqual(await L.unlock('A', PW, both), { ok: true }); // 한 번에
  assert.equal(L.denied('A', both) || L.denied('A', t), false);
  assert.equal(L.denied('A', term('t0')), true); // 남의 항목은 그대로
  await L.remove('Secret', PW);
  assert.equal(L.isLocked(ended(both)) && L.isLocked(t), true); // 터미널 항목이 아직 잠그고 있다
  await L.remove('web', PW);
  assert.equal(L.isLocked(ended(both)) || L.isLocked(t), false);
});

test('이름 바꾸기: 터미널은 표시 이름만 따라가고, 다른 세션의 이름 잠금을 옮기지 않는다', async () => {
  const { L } = mk();
  await L.add(term('t1', 'api'), PW, PW);
  await L.unlock('A', PW, term('t1'));
  assert.equal(L.renamed(term('t1', 'api'), 'web'), true);
  assert.deepEqual(L.titles(), ['web']);
  assert.equal(L.denied('A', term('t1', 'web')), false); // 풀림도 이어진다
  const m = mk();
  await m.L.add(agent('c1', 'Secret', 't1'), PW, PW);
  m.L.renamed(term('t1', 'api'), 'web'); // 그 창의 터미널
  m.L.isLocked(agent('c2', 'Other', 't1'));
  m.L.renamed(agent('c2', 'Other', 't1'), 'Else'); // 같은 창에서 돈 다른 claude
  assert.deepEqual(m.L.titles(), ['Secret']);
  assert.equal(m.L.isLocked(agent('new', 'Secret')), true); // 이름으로 막던 것 그대로
  m.L.renamed(agent('c1', 'Secret', 't1'), 'Secret 2'); // 주인 이름은 지금처럼 따라간다
  assert.deepEqual(m.L.titles(), ['Secret 2']);
});

test('지금 있는 잠금 파일은 그대로: 읽기만으로 바뀌지 않고, 막던 것이 모두 막힌다', async () => {
  const seed = { v: 1, pass: null, locked: [{ title: 'Old', keys: ['claude:o1'], learned: ['claude:o2'] }, { title: 'No learned', keys: ['codex:o3'] }], fails: { n: 0, until: 0, strikes: 0 } };
  const { L, file } = mk(seed);
  for (const s of [agent('o1', 'x'), agent('o2', 'Old'), { key: 'claude:o2' }, { key: 'codex:o3', title: 'y' }]) assert.equal(L.isLocked(s), true, s.key);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), seed);
  assert.equal(L.isLocked(agent('o4', 'Old')), true); // 이름으로 막기도
});

test('많이 돌려도: 잠긴 터미널에서 돈 세션은 60개가 지나도 밀려나지 않는다 · 이미 묶은 것은 파일을 다시 쓰지 않는다', async () => {
  const { L, file } = mk();
  await L.add(term('t1'), PW, PW);
  for (let i = 0; i < 60; i++) L.isLocked(agent(`n${i}`, `n${i}`, 't1'));
  assert.equal(L.isLocked({ key: 'claude:n0' }), true);
  const ino = fs.statSync(file).ino; // 한 번에 바꾸기(rename)라 쓰면 번호가 바뀐다
  L.view({ sessions: [agent('n0', 'n0', 't1'), agent('n59', 'n59', 't1')], links: [] });
  assert.equal(fs.statSync(file).ino, ino);
});

// 어느 창인지 아직 모르는 세션(lib/state.mjs unplaced): 잠긴 터미널이 있는 동안만 잠긴 쪽으로 — 파일에는 적지 않는다
test('창을 모르는 세션: 잠긴 터미널이 있을 때만(claude 를 잠가 묶인 것도) 가리고, 풀기는 따로 답하고, 자리를 알면 바로 풀린다', async () => {
  const lost = { ...agent('new', 'New work'), unplaced: true };
  const plain = mk();
  await plain.L.add(agent('c1', 'Secret'), PW, PW); // 터미널과 묶이지 않은 잠금
  assert.equal(plain.L.isLocked(lost), false);
  for (const first of [term('t1'), agent('c1', 'Secret', 't1')]) {
    const { L, file, open } = mk();
    await L.add(first, PW, PW);
    const before = fs.readFileSync(file, 'utf8');
    assert.equal(L.view({ sessions: [lost], links: [] }).sessions[0].locked, true);
    assert.equal(L.denied('A', lost), true);
    assert.deepEqual(await L.unlock('A', PW, lost), { error: 'unplaced' });
    assert.deepEqual(await L.unlock('A', 'wrong-password', lost), { error: 'unplaced' }); // 틀린 횟수에도 넣지 않는다
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const { unplaced: _u, ...found } = lost;
    for (const lock of [L, open()]) assert.equal(lock.isLocked(found), false);
    assert.equal(L.isLocked({ ...found, term: { id: 't1' } }), true); // 알고 보니 그 터미널 안이면 그대로 잠김
  }
});

test('창을 모르는 세션을 잠그기: 그 세션만 — 남의 터미널 항목에 묶지 않는다', async () => {
  const { L } = mk();
  await L.add(term('t1'), PW, PW);
  const lost = { ...agent('new', 'New work'), unplaced: true };
  await L.add(lost, PW);
  assert.equal(L.isLocked(agent('new', 'New work')), true);
  assert.ok((await L.remove('New work', PW)).ok);
  assert.equal(L.isLocked(term('t1')), true);
  assert.equal(L.isLocked(agent('new', 'New work')), false);
});
