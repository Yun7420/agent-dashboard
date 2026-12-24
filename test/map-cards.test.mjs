// 조직도 카드 배치(public/js/02-map-cards.js · 02-map-links.js · 03-graph.js): 그려진 좌표로 겹침 · 넘침을 잰다.
// 세션 6개가 1440 한 줄에 1배로 · 카드끼리 안 겹침 · 메시지 통로가 겹치면 층을 나눔 · 숫자 알약이 나무 선 · 다른 알약에 닿지 않음 · 서로 주고받으면 선 하나 ·
// 메시지 선이 「기억」 알약 · 카드 모서리와 안 겹침 · 두 줄 이름 · 상태는 점으로만, 글자는 설명에(잠긴 세션의 숨긴 값은 없음)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront } from './_helpers/vm.mjs';

function draw(sessions, links = [], width = 1440) {
  const mk = (sel) => ({ sel, innerHTML: '', style: { setProperty() {} }, dataset: {}, classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, addEventListener() {}, setAttribute() {}, getBoundingClientRect: () => ({ width, height: 800, left: 0, top: 0 }) });
  const els = {}, $ = (s) => (s === 'dialog[open]' ? null : (els[s] ??= mk(s)));
  const { run } = loadFront(['00-md.js', '01-core.js', '02-kinds.js', '02-load.js', '02-map-cards.js', '02-map-links.js', '03-graph.js'], {
    window: { addEventListener() {} }, innerWidth: width, getComputedStyle: () => ({ getPropertyValue: (k) => (k === '--aw' ? '296px' : '') }),
    document: { querySelector: $, querySelectorAll: () => [], addEventListener() {}, activeElement: null }, localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, setTimeout() {},
  });
  const S = sessions.map((s, i) => ({ key: `claude:${i}`, tool: 'claude', title: `세션 ${i}`, project: 'p', cwd: '/w/p', status: 'idle', subagents: [], lastAt: new Date().toISOString(), context: { percent: 40, used: 4e5, window: 1e6 }, load: { cpu: 5, mem: 4e8, kids: 1, top: null, hot: null }, ...s }));
  const L = links.map(([a, b, count = 3]) => ({ from: `claude:${a}`, to: `claude:${b}`, count, lastAt: new Date().toISOString(), lastText: '안녕' }));
  run(`state = ${JSON.stringify({ host: 'mac', home: '/w', tools: [{ id: 'claude', label: 'Claude Code', mark: 'C' }, ...(sessions.some((s) => s.tool === 'codex') ? [{ id: 'codex', label: 'Codex', mark: 'X' }] : [])], sessions: S, links: L })}; renderGraph()`);
  const html = els['#viewport'].innerHTML, num = (s) => s.split(',').map(Number);
  const cards = [...html.matchAll(/<g class="node ([^"]*)"[^>]*transform="translate\(([^)]*)\)">\s*<rect class="box" width="(\d+)" height="(\d+)"/g)].map(([, cls, at, w, h]) => { const [x, y] = num(at); return { cls, x, y, w: +w, h: +h }; });
  const pills = [...html.matchAll(/class="link-label" transform="translate\(([^)]*)\)"><rect x="[^"]*" y="-10" width="(\d+)"/g)].map(([, at, w]) => { const [x, y] = num(at); return { x: x - w / 2, y: y - 10, w: +w, h: 20 }; });
  const paths = [...html.matchAll(/class="(edge|link)[^"]*"[^>]*? d="([^"]*)"/g)].map(([, kind, d]) => ({ kind, d }));
  return { html, cards, pills, paths, run, ses: cards.filter((c) => c.h === 108) };
}
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// 선의 세로 구간(첫 M x,y V · 마지막 x,y V)
const legs = (d) => { const [, x1, y1, a] = d.match(/^M([\d.-]+),([\d.-]+) V([\d.-]+)/).map(Number), end = d.match(/([\d.-]+),([\d.-]+) V([\d.-]+)$/)?.slice(1).map(Number); return [[x1, y1, a], end].filter(Boolean).map(([x, p, q]) => ({ x, y: Math.min(p, q), w: 0, h: Math.abs(p - q) })); };

test('세션 6개(폴더 넷)는 1440 에 목록을 편 채 한 줄에 다 들어오고 줄이지 않는다', () => {
  const { ses, run } = draw(['a', 'a', 'b', 'c', 'c', 'd'].map((p) => ({ project: p, cwd: `/w/${p}` })));
  assert.equal(ses.length, 6);
  const k = run('view.k'), left = run('view.x') + Math.min(...ses.map((s) => s.x)) * k, right = run('view.x') + Math.max(...ses.map((s) => s.x + s.w)) * k;
  assert.ok(k >= 1, `배율 ${k}`);
  assert.ok(left >= 296 + 20 && right <= 1440 - 20, `${left} ~ ${right}`);
});

test('카드끼리 겹치지 않는다: 폴더 하나에 1개 · 8개, 세션 20개, 서브에이전트', () => {
  const sub = [{ type: 'Explore', description: '찾기', done: false }, { type: 'Plan', description: '계획', done: true }];
  for (const list of [[{}], Array(8).fill({}), Array.from({ length: 20 }, (_, i) => ({ project: `p${i % 7}`, cwd: `/w/p${i % 7}` })), [{ subagents: sub }, { subagents: sub }]]) {
    const { cards } = draw(list);
    cards.forEach((a, i) => cards.slice(i + 1).forEach((b) => assert.ok(!hit(a, b), JSON.stringify([a, b]))));
  }
});

test('메시지 여러 쌍: 통로가 겹치면 층을 나누고, 알약은 나무 선 · 다른 선의 세로 구간 · 다른 알약 · 카드에 닿지 않는다', () => {
  const { cards, pills, paths } = draw(Array(8).fill({}), [[0, 7, 3], [7, 0, 4], [1, 3, 9], [2, 4, 8], [4, 6, 7], [3, 5, 1], [0, 1, 2], [1, 2, 120], [2, 1, 130], [2, 3, 99], [3, 4, 4], [0, 2, 5]]);
  assert.equal(pills.length, 10); // 쌍마다 하나
  assert.ok(new Set(pills.map((p) => p.y)).size >= 3);
  const walls = paths.flatMap((p) => legs(p.d));
  pills.forEach((p, i) => {
    for (const q of [...pills.slice(i + 1), ...walls, ...cards]) assert.ok(!hit(p, q), JSON.stringify([p, q]));
  });
});

test('서로 주고받으면 선 하나에 「→ 9 · ← 12」 · 자세한 내용은 두 방향 모두 · 방향마다 점이 따라갈 선은 보낸 쪽에서 시작', () => {
  const { html, ses } = draw([{}, {}], [[0, 1, 9], [1, 0, 12]]);
  assert.equal(html.match(/<path class="link"/g).length, 1);
  assert.match(html, />→ 9 · ← 12<\/text>/);
  assert.match(html, /<title>세션 0 → 세션 1 [\s\S]*세션 1 → 세션 0 [\s\S]*?<\/title><path class="link"/);
  const start = (from, to) => Number(html.match(new RegExp(`data-link="claude:${from}&gt;claude:${to}"[^>]* d="M([\\d.-]+),`))?.[1]);
  const at = (c, x) => x > c.x && x < c.x + c.w;
  assert.ok(at(ses[0], start(0, 1)) && at(ses[1], start(1, 0)));
});

test('작업 중 줄기만 노랑이고 회색 선 뒤에 그린다 · 백그라운드 · 승인 필요는 회색 선', () => {
  const { html } = draw([{ status: 'working' }, { status: 'background', project: 'q', cwd: '/w/q' }, { status: 'waiting', project: 'r', cwd: '/w/r' }]);
  const order = [...html.matchAll(/<path class="edge( working)?"/g)].map((m) => !!m[1]);
  assert.equal(order.filter(Boolean).length, 3); // 컴퓨터 → 도구 → 폴더 → 세션
  assert.deepEqual(order, [...order].sort()); // 회색 먼저
});

test('긴 이름은 카드 안에서 … 로 줄인다(한글 · 영문)', () => {
  const { run } = draw([{}]);
  for (const s of ['승인을 기다리는 아주 긴 한글 세션 이름', 'WWWW MMMM very long session name @@@@']) {
    const out = run(`fitW(${JSON.stringify(s)}, 108)`);
    assert.ok(out.endsWith('…') && run(`textW(${JSON.stringify(out)})`) <= 108.01, out);
  }
  assert.equal(run("fitW('Frontend Manager', 108)"), 'Frontend Manager');
});

const parts = (html) => html.split('<g class="node ').slice(1).filter((x) => /data-key="/.test(x));

test('한 카드에 메시지 선이 여럿이어도 「기억」 알약 · 카드 모서리(14)와 떨어진다 · 한국어 · 영어 글자 폭 모두', () => {
  const { ses, paths, run } = draw(Array(8).fill({}), [3, 4, 5, 6, 7, 0, 1].map((i) => [2, i]));
  const half = run('MEM_W') / 2, ends = paths.filter((p) => p.kind === 'link').flatMap((p) => { const l = legs(p.d); return [l[0].x, l[1].x]; });
  assert.equal(new Set(ends).size, 14);
  assert.equal(paths.filter((p) => p.kind === 'edge' && p.d.endsWith(`V${ses[0].y - 10}`)).length, 8); // 나무 선은 알약 위에서 끝
  for (const x of ends) {
    const c = ses.find((s) => x > s.x && x < s.x + s.w), off = Math.abs(x - (c.x + c.w / 2));
    assert.ok(off >= half + 4 && off <= c.w / 2 - 14, `가운데에서 ${off}`);
  }
  assert.ok(run("Math.ceil(textW('Auto mem', 10)) + 18") / 2 + 8 < 60);
});

test('이름은 두 줄까지: 단어 사이에서 · 첫 단어가 길면 글자에서 · 둘째 줄도 넘치면 …', () => {
  const { run } = draw([{}]);
  const w = (s) => JSON.parse(run(`JSON.stringify(wrap2(${JSON.stringify(s)}, 142, 13))`));
  assert.deepEqual(w('Frontend'), ['Frontend']);
  assert.deepEqual(w('Agent-Dashboard manager'), ['Agent-Dashboard', 'manager']);
  const long = w('승인을 기다리는 아주 긴 한글 세션 이름이라서 둘째 줄도 넘침');
  assert.equal(long.length, 2);
  assert.ok(long[1].endsWith('…') && !long[0].endsWith(' '), long.join('|'));
  const one = w('averyverylongsessionnamenospaces');
  assert.equal(one.join(''), 'averyverylongsessionnamenospaces');
  for (const l of [...long, ...one]) assert.ok(run(`textW(${JSON.stringify(l)}, 13)`) <= 142.01, l);
});

test('세션 카드: 상태 글자 · 도구 이름 · 막대 없이 점과 자물쇠만, 나머지는 설명에 · 잠긴 세션은 컨텍스트를 설명에도 안 넣음 · 「기억」은 Claude 만(Codex 는 동그라미)', () => {
  const { html, cards } = draw([{ status: 'working', lastTool: 'Edit' }, { locked: true }, { locked: true, unlockedView: true }, { key: 'codex:3', tool: 'codex' }]);
  const [open, shut, free, codex] = parts(html);
  const tip = (c) => c.match(/<title>([^<]*)/)[1], seen = (c) => c.replace(/<title>[^<]*<\/title>/g, '').replace(/^[^>]*>/, '');
  assert.match(tip(open), /^작업 중 · CPU 5%.*메모리 .* · 대화 창 40% · .* · 잠그지 않음$/);
  assert.doesNotMatch(seen(open), /작업 중|Edit|40%|CPU|🔒/);
  assert.match(tip(shut), / · 잠김$/); assert.doesNotMatch(shut, /40%|대화 창/);
  assert.match(tip(free), /40%.* · 잠시 풀림$/);
  assert.deepEqual([open, shut, free].map((c) => /lock-ic open/.test(c)), [true, false, true]);
  assert.match(shut, /aria-label="세션 1 · 대기 · 잠김"/);
  for (const c of [open, shut, free]) { assert.match(c, /class="rb mem"[^>]*data-rules-open="claude:/); assert.doesNotMatch(c, /cy="0"/); }
  assert.doesNotMatch(codex, /rb mem/); assert.match(codex, /cy="0"/);
  assert.deepEqual(cards.filter((c) => c.y === 0).map((c) => [c.w, c.h]), [[196, 46]]); // 컴퓨터 칸 = 도구 칸 크기
  const long = parts(draw([{ title: 'Agent-Dashboard manager 아주 긴 이름이라 둘째 줄도 넘칩니다' }]).html)[0];
  assert.equal((long.match(/class="nm"/g) || []).length, 2);
});
