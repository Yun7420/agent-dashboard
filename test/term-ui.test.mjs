// 터미널 창 화면 쪽(public/js/28-term.js)의 순수한 부분: 어떤 카드를 터미널로 여나 · 입력 차례 · 글자 크기 · 저절로 답하기 막기
import { File } from 'node:buffer'; // Node 18 에는 전역 File 이 없다
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFront, browserStub } from './_helpers/vm.mjs';

const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'dataset' ? {} : any()), set: () => true, apply: () => any() });
const on = {}; // 화면이 건 듣기: 이름 → 함수
const listen = { addEventListener: (ev, f) => { on[ev] = f; } };
const box = new Proxy(any(), { get: (o, k) => (k === 'addEventListener' ? listen.addEventListener : o[k]) }); // 터미널 칸(#tv-b)
const at = [], menu = {}; // ⋯ 메뉴가 놓인 곳
const doc = { querySelector: () => null, hidden: false, ...listen };
const { run, ctx } = loadFront(['02-lock.js', '09-attach.js', '28-term.js'], browserStub({ $: (q) => (q === '#tv-b' ? box : q === '#more-btn' ? { parentElement: menu, addEventListener() {} } : q === '#tv-note' || q === '#rv-note' ? { after: () => at.push(q === '#tv-note' ? '터미널 창' : '읽기 창') } : any()), renderLock() {}, menuHide() {}, renderInfo() {}, closeRead() {}, window: listen, document: doc, setTimeout, clearTimeout }));
const plain = (v) => JSON.parse(JSON.stringify(v));

test('터미널로 여는 것은 tmux 세션만 — tmux 밖 · 끝남은 읽기 창, 잠김은 비밀번호부터', () => {
  const live = { tmux: { target: '%1' }, status: 'idle' };
  const ok = (s) => run(`termable(${JSON.stringify(s)})`);
  assert.equal(ok(live), true);
  assert.deepEqual([{ status: 'idle' }, { ...live, status: 'ended' }, { ...live, locked: true }].map(ok), [false, false, false]);
  assert.equal(ok({ ...live, locked: true, unlockedView: true }), true);
});

test('세션 열기는 한 길: 터미널로 열 수 있으면 터미널, 잠겼으면 비밀번호부터, 아니면 읽기 창 — 다른 세션의 터미널은 닫고 바꾸고, 같은 세션이면 그대로', () => {
  const did = [];
  const live = { tmux: { target: '%1' }, status: 'idle' };
  ctx.state = { sessions: [{ ...live, key: 'a' }, { ...live, key: 'b' }, { ...live, key: 'locked', locked: true }, { key: 'plain', status: 'idle' }] };
  Object.assign(ctx, { did, selected: null, liveLink: null, select: (k) => did.push(['read', k]), closeRead: () => did.push(['read closed']), askUnlock: (s) => { if (s) did.push(['password', s.key]); } });
  run("var realOpen = openTermView; openTermView = (key) => { did.push(['term', key]); term = { key, x: { dispose() { did.push(['closed', key]); } }, queue: [] }; }");
  for (const key of ['a', 'a', 'b', 'locked', 'plain']) on['open-session']({ detail: key });
  run('term = null; termKey = null; openTermView = realOpen');
  const n = did.length; ctx.selected = 'plain'; on['open-session']({ detail: 'plain' });
  assert.deepEqual(plain(did.splice(n)), [['read', 'plain']]); // 읽던 세션을 다시 열면 닫지 않는다
  assert.deepEqual(plain(did), [['read closed'], ['term', 'a'], ['read closed'], ['read closed'], ['closed', 'a'], ['term', 'b'], ['read closed'], ['password', 'locked'], ['closed', 'b'], ['read closed'], ['read', 'plain']]);
});

test('⋯ 메뉴는 하나: 터미널 창이 열려 있는 동안 그 머리로 옮겨 그 세션을 가리키고, 닫으면 읽기 창으로 돌아가 고른 세션', () => {
  ctx.state = { sessions: [{ key: 'a' }, { key: 'b' }] };
  ctx.selected = 'a'; at.length = 0;
  const target = () => run('menuSel()?.key ?? null');
  assert.equal(target(), 'a');
  run("termMenu('b')");
  assert.equal(target(), 'b');
  run("termMenu('gone')"); // 목록에서 사라진 세션이면 고른 세션으로 새지 않는다
  assert.equal(target(), null);
  run("term = { key: 'b', x: { dispose() {} }, queue: [] }; closeTermView()");
  assert.deepEqual([target(), at], ['a', ['터미널 창', '터미널 창', '읽기 창']]);
});

test('입력 줄: 기다리는 동안 친 키는 합치고, 붙여넣기는 제자리에 따로', () => {
  run("var q = []; termQueue(q, 'a'); termQueue(q, '한'); termQueue(q, 'x\\ny', true); termQueue(q, 'b'); termQueue(q, 'c')");
  assert.deepEqual(plain(run('q')), [{ d: 'a한' }, { d: 'x\ny', paste: true }, { d: 'bc' }]);
});

test('크기: 칸 · 줄은 서버가 받는 범위 안 · 글자는 13 에서 10 까지만 줄인다', () => {
  assert.deepEqual(plain(run('termSize({ w: 8, h: 16 }, { w: 807, h: 330 })')), { cols: 100, rows: 20 });
  assert.deepEqual(plain(run('termSize({ w: 8, h: 16 }, { w: 10, h: 10 })')), { cols: 20, rows: 5 });
  const font = (cols, rows) => run(`termFont({ w: 8, h: 16 }, { w: 800, h: 320 }, ${cols}, ${rows})`);
  assert.deepEqual([font(80, 20), font(100, 20), font(115, 20), font(400, 100)], [13, 13, 11, 10]);
});

test('막는 것: 저절로 답하기 · 클립보드(52) · 링크(8)', () => {
  const got = [];
  const parser = { registerCsiHandler: (id, f) => got.push(['csi', (id.prefix ?? '') + (id.intermediates ?? '') + id.final, f()]), registerDcsHandler: (id, f) => got.push(['dcs', id.intermediates + id.final, f()]), registerOscHandler: (n, f) => got.push(['osc', n, f()]) };
  run('termGuard')({ parser });
  assert.ok(got.every((g) => g[2] === true));
  assert.deepEqual(got.map((g) => g[1]), ['c', '>c', '=c', 'n', '?n', '>q', '$p', '?$p', 't', '$q', 4, 8, 10, 11, 12, 52]);
});

test('열고 닫는 차례: 연결 번호가 오면 열기 · 안 보이면 닫기 · 다시 보이면 열기 · 번호가 거절되면 새로 연결 · 잠겼으면 닫고 비밀번호부터', async () => {
  const sent = [], did = [];
  let status = 200;
  Object.assign(ctx, { liveLink: null, loginShown: false, connect: () => { did.push('connect'); ctx.liveLink = null; }, lockLost: (k) => did.push(k), toast: (m) => did.push(m),
    apiFetch: async (p, { body }) => { sent.push([p.split(/[/?]/)[3], JSON.parse(body).id]); return { ok: status === 200, status, text: async () => 'x' }; } });
  const settle = () => new Promise((r) => setTimeout(r, 5));
  const take = async () => { await settle(); return sent.splice(0).filter(([k]) => k !== 'size'); };
  run("term = { key: 'k', x: { dispose() {} }, queue: [], cell: { w: 8, h: 16 }, line: Promise.resolve() }");
  const tab = (hidden) => { doc.hidden = hidden; on.visibilitychange(); };
  tab(false);
  assert.deepEqual(await take(), []); // 아직 번호가 없다
  ctx.liveLink = 'n1'; on['live-hello']();
  assert.deepEqual(await take(), [['open', 'n1']]);
  tab(true);
  assert.deepEqual(await take(), [['close', 'n1']]);
  assert.equal(run('term.live'), false);
  ctx.liveLink = 'n2'; on['live-hello'](); // 안 보이는 동안 다시 연결됨
  assert.deepEqual(await take(), []);
  tab(true); tab(false); // 닫기가 늦어도 열기가 마지막
  assert.deepEqual(await take(), [['close', 'n2'], ['open', 'n2']]);
  status = 410; on['live-hello']();
  assert.deepEqual([await take(), did.splice(0)], [[['open', 'n2']], ['connect']]);
  status = 423; ctx.liveLink = 'n3'; on['live-hello']();
  await settle();
  assert.deepEqual([did, run('term')], [['k'], null]);
});

test('붙여넣은 것이 파일인가: 글이 없거나 파일 이름뿐이면 파일, 다른 글이 있으면(표 · 문서 앱) 글', () => {
  const is = (text, ...names) => run(`pasteIsFiles(${JSON.stringify(text)}, ${JSON.stringify(names)})`);
  assert.equal(is('', 'image.png'), true); // 화면 캡처
  assert.equal(is('사진 1.png'.normalize('NFC'), '사진 1.png'.normalize('NFD')), true); // Finder
  assert.equal(is('a.png\rb.pdf', 'a.png', 'b.pdf'), true);
  assert.equal(is('/Users/me/a.png\n', 'a.png'), true);
  assert.equal(is('이름\t값\n가\t1', 'image.png'), false); // 표를 복사하면 그림도 같이 온다
  assert.equal(is('a.png 를 봐 줘', 'a.png'), false);
  assert.equal(is('글'), false);
  assert.equal(is(''), false);
});
test('붙여넣기: 파일은 올린 뒤 경로로 · 뒤에 친 키는 기다림 · 실패하면 뒤의 키도 버림 · 올리는 중 닫거나 바꾸면 아무 데도 안 감', async () => {
  const sent = [], told = [];
  let finish;
  const settle = () => new Promise((r) => setTimeout(r, 5));
  Object.assign(ctx, { TextEncoder, File, liveLink: null, toast: (m) => told.push(m), apiFetch: async (p, { body }) => {
    if (!p.startsWith('/api/upload')) { const { d, paste } = JSON.parse(body); sent.push([p.split('key=')[1], d, paste]); return { ok: true }; }
    const ok = await new Promise((r) => { (finish ??= []).push(r); });
    return { ok, text: async () => 'too big', json: async () => ({ path: `/up/${decodeURIComponent(p.split('name=')[1])}` }) };
  } });
  const open = (key) => run(`term = { key: '${key}', queue: [] }`);
  const paste = (text, ...files) => on.paste({ preventDefault() {}, stopImmediatePropagation() {}, clipboardData: { getData: () => text, files } });
  const done = async (ok = true) => { await settle(); finish.splice(0).forEach((f) => f(ok)); await settle(); return sent.splice(0); };
  const a = new File(['1'], 'a.png', { type: 'image/png' }), b = new File(['2'], 'b.pdf');
  open('k');
  paste('a.png\nb.pdf', a, b); run("termSend(term, '\\r')");
  await settle();
  assert.deepEqual(sent, []); // Enter 가 앞지르지 않는다
  assert.deepEqual(await done(), [['k', '/up/a.png /up/b.pdf ', true], ['k', '\r', undefined]]);
  paste('', new File(['3'], 'image.png', { type: 'image/png' }));
  assert.match((await done())[0][1], /^\/up\/pasted-\d+-0\.png $/);
  paste('표', a);
  await settle();
  assert.deepEqual(sent.splice(0), [['k', '표', true]]);
  paste('', a); run("termSend(term, '\\r')");
  assert.deepEqual([await done(false), told.splice(0)], [[], ['too big']]);
  paste('', a); await settle(); open('other');
  assert.deepEqual([await done(), told], [[], []]);
  run('term = null');
  paste('', a); await settle();
  assert.deepEqual(finish, []);
});
test('한글 글꼴: 깔린 것만(받아 오지 않음) · 한글 범위만 112% 로 · 글꼴이 준비된 뒤에 터미널을 연다', () => {
  const css = readFileSync(new URL('../public/css/06-dialog.css', import.meta.url), 'utf8');
  const faces = css.match(/@font-face \{[^}]*'Term Hangul'[^}]*\}/g) ?? [];
  assert.deepEqual(faces.map((f) => f.match(/font-weight: (\d+)/)[1]), ['400', '700']);
  for (const f of faces) {
    assert.ok(!f.includes('url(') && /src: local\(/.test(f), '밖에서 받는 글꼴이 아니다');
    assert.ok(Number(f.match(/size-adjust: (\d+)%/)[1]) <= 112, '114% 부터 굵은 글자가 줄에 잘린다');
    assert.match(f, /unicode-range: U\+1100-11FF, U\+3130-318F, U\+AC00-D7A3/); // 표 선 · 영문은 원래 글꼴이라 칸 폭이 그대로
  }
  const js = readFileSync(new URL('../public/js/28-term.js', import.meta.url), 'utf8');
  assert.ok(js.indexOf('termFonts()])') > 0 && js.indexOf('termFonts()])') < js.indexOf('new Terminal('));
});
