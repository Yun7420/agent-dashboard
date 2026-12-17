// 조직도의 방(public/js/02-rooms.js, 12-17 사용자 결정 — 시안 B): 방 = 작업 폴더 · 줄 = 이름 끝말(아래 줄: Builder · Reviewer 등, 나머지 · 규칙 밖은 위 줄) ·
// 도구 칸 없음 · 방 머리 「내 차례 n」(승인 필요 + 답 끝남 · 안 열어 봄 — pref.opened) · 카드 「승인 필요 · n분째」 · 「실패 n」 ·
// 위 · 아래 줄 메시지는 알약 · 좁은 화면은 방을 위아래로 쌓기
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFront, readFront } from './_helpers/vm.mjs';

const drawer = { open: false };
const g = {
  window: { addEventListener() {} }, setInterval() {}, setTimeout() {}, localStorage: { getItem: () => null, setItem() {} },
  document: { querySelector: (q) => (q === '#drawer' ? { classList: { contains: () => drawer.open } } : { addEventListener() {}, getBoundingClientRect: () => ({}), classList: { contains: () => false } }), addEventListener() {} },
};
const { run } = loadFront(['00-md.js', '01-core.js', '02-load.js', '02-rooms.js', '03-graph.js'], g);
const NOW = Date.now(), ago = (min) => new Date(NOW - min * 60_000).toISOString();
const S = (key, title, project, status, o = {}) => ({ key, title, project, status, tool: 'claude', cwd: `/w/${project}`, lastAt: ago(30), subagents: [], ...o });
const sessions = [
  S('lead', 'P2 Planner', 'p2', 'idle'), S('b1', 'P2 Builder', 'p2', 'working', { failed: 2, lastTool: 'Edit' }), S('rv', 'Code Reviewer', 'p2', 'waiting', { waitingSince: ago(7) }),
  S('odd', '배포 점검', 'p2', 'idle'), S('solo', 'API Reviewer', 'p3', 'idle'),
  S('busy', 'Ops Manager', 'p4', 'idle', { subagents: [{ type: 'Explore', description: 'x', done: false }] }), S('helper', 'Ops Builder', 'p4', 'idle'),
];
const links = [{ from: 'lead', to: 'b1', count: 12, lastAt: ago(1), lastText: '' }, { from: 'b1', to: 'lead', count: 9, lastAt: ago(1), lastText: '' }, { from: 'odd', to: 'rv', count: 1, lastAt: ago(1), lastText: '' }];
run(`state = { host: 'mac.local', tools: [], links: ${JSON.stringify(links)}, sessions: ${JSON.stringify(sessions)} }; pref.order = []; pref.hidden = []; pref.opened = {};`);
const tree = () => run('buildTree()');
const names = (n) => [...n.children].map((c) => (c.key ? `${c.key}${c.children.some((x) => x.kind === 'session') ? `>${c.children.filter((x) => x.kind === 'session').map((x) => x.key).join('+')}` : ''}${c.row ? `@${c.row}` : ''}` : c.label));

test('방 = 폴더(도구 칸 없음) · 위 줄 = 끝말 규칙 밖 포함 · 아래 줄은 메시지를 보낸 위 줄 밑(없으면 첫 위 줄) · 서브에이전트 달린 카드 밑엔 안 둔다', () => {
  const t = tree();
  assert.deepEqual(names(t), ['p2', 'p3', 'p4']);
  assert.ok(t.children.every((r) => r.kind === 'group' && r.room && r.dir));
  const [p2, p3, p4] = t.children;
  assert.deepEqual(names(p2), ['lead>b1', 'odd>rv'], 'Builder 는 Planner 밑, Reviewer 는 메시지를 보낸 규칙 밖 이름(위 줄) 밑');
  assert.deepEqual(names(p3), ['solo@3'], '위 줄이 없으면 방 바로 밑, 줄 높이만 아래 줄');
  assert.deepEqual(names(p4), ['busy', 'helper@3'], '서브에이전트가 달린 위 줄 밑엔 두지 않는다');
  assert.equal(run("lowRow('Code  Reviewer ')"), true);
  assert.equal(run("lowRow('Reviewer of PRs')"), false);
});

test('카드 둘째 줄: 승인 필요 · n분째(waitingSince) · 실패 n(failed) — 1분 안 · 값 없으면 그대로', () => {
  const t = tree(), card = (k) => JSON.stringify(t).match(new RegExp(`"key":"${k}"[^}]*?"sub":"([^"]*)"`))[1];
  assert.equal(card('rv'), '승인 필요 · 7분째');
  assert.equal(card('b1'), '작업 중 · 실패 2', '실패가 있으면 도구 이름 대신(영어 칸 폭)');
  assert.equal(run(`cardSub(${JSON.stringify(S('y', 'y', 'p', 'working', { lastTool: 'Bash' }))})`), '작업 중 · Bash');
  assert.equal(run(`cardSub(${JSON.stringify(S('x', 'x', 'p', 'waiting', { waitingSince: ago(0.2) }))})`), '승인 필요');
});

test('내 차례: 승인 필요 + 답이 끝났는데 안 열어 본 세션 · 그냥 대기는 세지 않는다 · 0이면 숨김', () => {
  run('pref.opened = {}; markOpened(state.sessions)'); // 처음 본 세션은 지금 시각으로 — 처음 켰을 때 대기 세션이 전부 「안 열어 봄」이 되지 않게
  let t = tree();
  assert.deepEqual([...t.children].map((r) => r.sub), ['내 차례 1', '', ''], '처음: 승인 필요(rv)만');
  run(`state.sessions.find((s) => s.key === 'solo').lastAt = new Date(Date.now() + 1000).toISOString()`); // 새 답이 옴
  t = tree();
  assert.equal(t.children[1].sub, '내 차례 1', '새 답 · 안 열어 봄');
  run(`pref.opened.solo = Date.now() + 2000`); // 열면(select 가 그 시각으로)
  assert.equal(tree().children[1].sub, '', '열면 빠짐');
  assert.match(readFront('06-history.js'), /selected = key;\n  pref\.opened\[key\] = Date\.now\(\); savePref\(\);/);
});

test('패널에 열어 둔 세션은 새 답이 와도 바로 본 것 · 처음 채우기는 한 번만', () => {
  run(`selected = 'lead'; pref.opened.lead = 1; pref.opened.solo = 1; state.sessions.find((s) => s.key === 'lead').lastAt = new Date(Date.now() + 5000).toISOString(); state.sessions.find((s) => s.key === 'solo').lastAt = new Date(Date.now() + 5000).toISOString()`);
  drawer.open = true;
  assert.equal(run('markOpened(state.sessions, Date.now() + 9000)'), true);
  assert.ok(run('pref.opened.lead') > 1, '열어 둔 세션');
  assert.equal(run('pref.opened.solo'), 1, '닫힌 세션은 그대로(안 열어 봄)');
  assert.equal(run('markOpened(state.sessions, Date.now() + 9000)'), false, '바뀐 게 없으면 저장하지 않는다');
  drawer.open = false;
  assert.equal(run("unseenDone(state.sessions.find((s) => s.key === 'solo'))"), true);
});

test('위 · 아래 줄 사이 메시지는 알약 하나(↓ 보냄 · ↑ 받음) · 화살표에서 빠짐 · 다른 줄 메시지는 그대로 화살표', () => {
  const t = tree(); run('layout').call(null, t);
  const pos = new Map(), collect = (n) => { if (n.kind === 'session') pos.set(n.key, n); n.children.forEach(collect); }; collect(t);
  const p = run('roomPills')(t, pos);
  assert.match(p.out, />↓ 12 · ↑ 9</);
  assert.equal(p.skip.size, 3, 'lead ↔ b1 두 줄 + odd → rv');
  assert.match(p.out, />↓ 1</);
});

test('좁은 화면: 방을 위아래로 쌓는다(왼쪽 맞춤 · 겹치지 않음) · 맥 → 방 줄기 없음 · 다른 방 사이 화살표 뺌', () => {
  run(`state.links.push({ from: 'lead', to: 'solo', count: 2, lastAt: '${ago(1)}', lastText: '' })`);
  const t = tree(); run('layout').call(null, t); run('stackRooms')(t);
  const box = (r) => run('bounds')(r);
  const [a, b, c] = [...t.children].map(box);
  assert.deepEqual([a.x1, b.x1, c.x1], [0, 0, 0]);
  assert.ok(a.y2 < b.y1 && b.y2 < c.y1, '겹치지 않고 아래로');
  assert.ok(t.stackedRooms);
  const pos = new Map(), collect = (n) => { if (n.kind === 'session') pos.set(n.key, n); n.children.forEach(collect); }; collect(t);
  assert.ok([...run('roomPills')(t, pos).skip].some((l) => l.to === 'solo'), '방 사이');
  assert.match(readFront('03-graph.js'), /if \(n\.stackedRooms\) \{ walk\(c, cp\); return; \}/);
  assert.match(readFront('03-graph.js'), /if \(narrowGraph\.matches\) stackRooms\(tree\);/);
});

// 휴대폰(12-17): 방을 쌓아 길어진 조직도의 맨 아래가 아래 칩 밑에 깔렸다 — 손가락 끌기를 브라우저 스크롤이 가로채(touch-action auto) 첫 움직임 뒤 끊겨 올릴 수 없었다
test('손가락 끌기 = 조직도 옮기기(touch-action: pinch-zoom — 두 손가락 확대는 브라우저) · 취소돼도 끌기가 남지 않음', () => {
  const css = readFileSync(new URL('../public/css/03-graph.css', import.meta.url), 'utf8');
  assert.match(css, /#graph \{[^}]*touch-action: pinch-zoom;/);
  assert.match(readFront('03-graph.js'), /for \(const ev of \['pointerup', 'pointercancel'\]\) window\.addEventListener\(ev, \(\) => \{ drag = null;/);
});
