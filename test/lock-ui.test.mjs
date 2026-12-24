// 세션 잠금 화면(public/js/02-lock.js · 23-lock.js): 푼 세션만 전체 상태로 끼우고 만료되면 버림 · 잠긴 채면 비밀번호 창부터(승인 필요 안내) ·
// 풀린 동안 남은 시간 · 처음 잠글 땐 비밀번호 두 칸 · 목록 이름은 이스케이프 · 잠긴 채면 기록을 묻지 않는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront } from './_helpers/vm.mjs';

const els = {};
const el = (sel) => (els[sel] ??= { sel, hidden: false, innerHTML: '', textContent: '', value: '', disabled: false, autocomplete: '', dataset: {}, style: {}, attrs: {}, on: {}, focused: 0, tagName: 'INPUT', focus() { this.focused += 1; this.screenHiddenAtFocus = els['#lock-screen']?.hidden; }, addEventListener(k, fn) { this.on[k] = fn; }, setAttribute(k, v) { this.attrs[k] = v; }, classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); }, contains(c) { return this.set.has(c); } }, querySelectorAll: (q) => (q === '.lock-forgot' ? [el('.lock-forgot')] : []), close() { this.open = false; } });
const calls = [];
const { run } = loadFront(['00-md.js', '01-core.js', '06-history.js', '23-lock.js'], { window: {}, document: { querySelector: el, querySelectorAll: (q) => (q === '.lock-forgot' ? [el('.lock-forgot')] : []), addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true }, localStorage: { getItem: () => null, setItem() {} }, innerWidth: 1600, setInterval() {}, setTimeout() {}, clearTimeout() {}, fetch: (u) => { calls.push(u); return new Promise(() => {}); } });
// 뒤 번호 파일 몫은 적어 두기만: 읽기 창 닫기 · 세션 열기(28-term.js 가 받아 잠겼으면 다시 askUnlock)
const STUBS = `var did = [], tips = 0; tipHide = () => { tips += 1; }; render = () => {}; openModal = (d) => { d.open = true; }; closeRead = () => { did.push('reader closed'); selected = null; };
  window.dispatchEvent = (e) => did.push(e.detail); CustomEvent = function (n, o) { this.detail = n === 'open-session' ? o.detail : n + ' ' + o.detail; };`;
run(STUBS);
const LOCKED = { key: 'claude:s', title: 'Secret', status: 'waiting', locked: true };

test('끼우기: 이 브라우저가 푼 세션만 전체 상태로, 해제가 끝나면 버리고 다시 잠긴 판', () => {
  const full = { ...LOCKED, lastPrompt: '내용', unlockedView: true };
  run(`lockOpen.until.set('claude:s', Date.now() + 60000); lockOpen.full.set('claude:s', ${JSON.stringify(full)});`);
  const st = run(`JSON.stringify(lockOverlay({ sessions: [${JSON.stringify(LOCKED)}, { key: 'claude:o', title: 'O' }] }).sessions)`);
  assert.equal(JSON.parse(st)[0].lastPrompt, '내용');
  run("lockOpen.until.set('claude:s', Date.now() - 1);");
  assert.equal(JSON.parse(run(`JSON.stringify(lockOverlay({ sessions: [${JSON.stringify(LOCKED)}] }).sessions)`))[0].lastPrompt, undefined);
  assert.equal(run('lockOpen.full.size'), 0);
  // 지금 잠그기: 상태에 끼워 둔 전체 상태를 SSE 조각을 기다리지 않고 잠긴 판으로 되돌린다
  run(`lockOpen.until.set('claude:s', Date.now() + 60000); lockOpen.full.set('claude:s', ${JSON.stringify(full)}); state = lockOverlay({ sessions: [${JSON.stringify(LOCKED)}] });`);
  assert.equal(run('state.sessions[0].lastPrompt'), '내용');
  run("lockOpen.until.clear(); lockClear();");
  assert.equal(run('state.sessions[0].lastPrompt'), undefined);
  assert.equal(run('state.sessions[0].locked'), true);
  assert.equal(run(`sealed(${JSON.stringify(LOCKED)})`), true);
  assert.equal(run(`sealed(${JSON.stringify(full)})`), false);
  assert.equal(run(`sealed({ key: 'x' })`), false);
});

test('끼우기: 풀린 세션을 고르지 않아 전체 상태가 멈춰도 상태 · 시각 · 부하는 SSE 값(옮긴 뒤 「대기 · 2분 전」에 멈추던 것) · 내용 · tmux 는 전체 상태', () => {
  const full = { ...LOCKED, status: 'idle', lastAt: '2026-12-09T08:28:00Z', lastPrompt: '내용', tmux: { target: '%1' }, subagents: [{ id: 'x' }], unlockedView: true };
  run(`lockOpen.until.set('claude:s', Date.now() + 60000); lockOpen.full.set('claude:s', ${JSON.stringify(full)});`);
  const live = { ...LOCKED, status: 'working', lastAt: '2026-12-09T08:30:20Z', load: { cpu: 40 }, tmux: { locked: true }, subagents: [] };
  const s = JSON.parse(run(`JSON.stringify(lockOverlay({ sessions: [${JSON.stringify(live)}] }).sessions[0])`));
  assert.deepEqual([s.status, s.lastAt, s.load.cpu], ['working', '2026-12-09T08:30:20Z', 40]);
  assert.deepEqual([s.lastPrompt, s.tmux.target, s.subagents.length, s.unlockedView], ['내용', '%1', 1, true]);
  // 고른 세션: 새로 받은 전체 상태를 이미 끼운 상태에 다시 끼워도(pullUnlocked) 새 내용 · SSE 상태
  run(`state = { sessions: [${JSON.stringify(s)}] }; lockOpen.full.set('claude:s', ${JSON.stringify({ ...full, lastPrompt: '새 내용' })}); lockOverlay(state);`);
  assert.deepEqual([run('state.sessions[0].lastPrompt'), run('state.sessions[0].status')], ['새 내용', 'working']);
  run("lockOpen.until.clear(); lockClear(); lockOpen.shut.clear();");
});

test('비밀번호 창: 잠긴 세션을 열면 뜬다 · 승인 필요 안내 · 막힘 / 보던 세션이 잠기면 창을 닫고 다시 묻는다 / 메뉴는 풀어 둔 세션이면 「지금 잠그기」', () => {
  const S = JSON.stringify;
  run(`state = { sessions: [${S(LOCKED)}] }; selected = null; lockOpen.until.clear(); lockOpen.full.clear(); lockInfo = { hasPassword: true, blockedFor: 0 }; askUnlock(state.sessions[0]);`);
  assert.equal(els['#unlock-dlg'].open, true);
  assert.equal(els['#lock-wait'].hidden, false);
  run(`lockInfo.blockedFor = 290; renderLock();`);
  assert.equal(els['#lock-go'].disabled, true);
  assert.equal(els['#lock-msg'].textContent, '여러 번 틀렸어요 — 5분 뒤 다시 해 주세요');
  run(`lockInfo.blockedFor = 0; askUnlock(null); did.length = 0; selected = 'claude:s'; renderLock();`);
  assert.equal(els['#unlock-dlg'].open, false);
  assert.equal(run('did.join()'), 'reader closed,claude:s');
  // 풀린 뒤 갈 곳: 넘긴 것이 있으면 그것만 한 번(「기억」 창), 다음부터는 다시 세션 열기
  run(`did.length = 0; selected = null; got = []; askUnlock(state.sessions[0], (k) => got.push(k)); state.sessions[0].unlockedView = true; renderLock(); renderLock();`);
  assert.deepEqual([run('got.join()'), run('did.join()'), els['#unlock-dlg'].open], ['claude:s', '', false]);
  run(`askUnlock(state.sessions[0]); renderLock();`);
  assert.deepEqual([run('got.length'), run('did.join()')], [1, 'claude:s']);
  // 메뉴는 터미널 창(termKey)이나 고른 세션 기준
  const menu = (s, open) => {
    run(`state.sessions = [${S({ key: 'claude:s', ...s })}]; lockOpen.until.clear(); ${open ? "lockOpen.until.set('claude:s', Date.now() + 9.5 * 60000);" : ''} selected = null; termKey = 'claude:s'; renderLock(); termKey = null;`);
    return [els['#lock-open'].hidden, els['#lock-open-t'].textContent, els['#lock-open'].title, els['#end-session'].hidden];
  };
  const tmux = { target: '%1' };
  assert.deepEqual(menu({ tmux }), [false, '이 세션 잠그기', '', false]);
  assert.deepEqual(menu({ tmux, locked: true, unlockedView: true }, true), [false, '지금 잠그기', '풀림 · 10분 남음', false]);
  assert.deepEqual([menu({ tmux, status: 'ended' })[3], menu({})[3]], [true, true]); // 끝난 · tmux 밖 세션은 종료 없음
});

test('풀면 바로 그 세션으로: 기다리는 사이 창을 닫거나 다른 세션을 열면 열지 않음 · 이미 푼 세션은 묻지 않음 · 서버가 거절하면 다시 물음 · 터미널만 열려 있어도 새 상태를 받음', async () => {
  const S = JSON.stringify, tmux = { target: '%1' };
  const pull = async ({ during = '', start = 'askUnlock(state.sessions[0])', opened = false } = {}) => {
    run(`lockOpen.until.clear(); lockOpen.full.clear(); lockOpen.shut.clear(); selected = null; askUnlock(null); lockInfo = { hasPassword: true };
      var asks = 0; api = async () => { asks += 1; ${during}; return ${S(S({ ...LOCKED, tmux }))}; };
      state = { sessions: [${S(LOCKED)}, { ...${S(LOCKED)}, key: 'claude:o' }] }; ${opened ? '' : "askUnlock(state.sessions[0]);"} did.length = 0; lockOpen.until.set('claude:s', Date.now() + 60000);
      ${opened ? `lockOpen.full.set('claude:s', ${S({ ...LOCKED, tmux, unlockedView: true })}); lockOverlay(state);` : ''}`);
    run(start === 'typed' ? 'pullUnlocked()' : start);
    await new Promise((r) => setTimeout(r, 5));
    return JSON.parse(run("JSON.stringify([did, $('#unlock-dlg').open, asks])"));
  };
  run('var keepApi = api;');
  assert.deepEqual(await pull({ start: 'typed' }), [['claude:s'], false, 1]); // 비밀번호가 맞았다 → 창이 닫히고 열린다
  assert.deepEqual(await pull(), [['claude:s'], false, 1]); // 이미 푼 세션 — 창 없이
  assert.deepEqual(await pull({ start: 'typed', during: "$('#unlock-dlg').close(); $('#unlock-dlg').on.close()" }), [[], false, 1]);
  assert.deepEqual(await pull({ start: 'typed', during: 'askUnlock(state.sessions[1])' }), [[], true, 1]);
  assert.equal(run('pwKey'), 'claude:o');
  assert.deepEqual(await pull({ during: "throw new Error('locked')" }), [[], true, 1]);
  assert.deepEqual(await pull({ opened: true, start: "termKey = 'claude:s'; pullUnlocked()" }), [[], false, 1]);
  run('clearTimeout(lockPoll); termKey = null; askUnlock(null); api = keepApi; lockOpen.until.clear(); lockClear();');
});

test('잠그면 보던 창을 닫고 다시 묻지 않는다 · 서버가 잠김으로 닫으면 다시 묻는다(잠긴 판이 아직 없으면 알리기만)', async () => {
  const open = JSON.stringify({ ...LOCKED, unlockedView: true });
  run(`var keepApi = api; api = async () => '{}'; toast = (m) => did.push(m); pwKey = null; did.length = 0;
    const put = () => { state = { sessions: [${JSON.stringify(LOCKED)}] }; lockOpen.until.set('claude:s', Date.now() + 60000); lockOpen.full.set('claude:s', ${open}); lockOverlay(state); }; globalThis.put = put;
    put();`);
  await run("relock('claude:s')");
  assert.deepEqual([run('sealedKey("claude:s")'), run('did.splice(0).join()')], [true, 'session-shut claude:s']); // 터미널 창은 그 칸만(29-term-split.js)
  run(`put(); selected = 'claude:s';`);
  await run("relock('claude:s')");
  assert.equal(run('did.splice(0).join()'), 'session-shut claude:s,reader closed');
  run("put(); var goneSeen = null; const goneKeep = render; render = () => { goneSeen = sealed(state.sessions[0]); }; lockGone('claude:s'); render = goneKeep;");
  assert.equal(run('goneSeen'), true); // 목록 카드의 자물쇠도 바로 잠긴 모양으로 — 타이머를 기다리면 다시 그려지지 않는다
  run("put(); lockLost('claude:s');");
  assert.deepEqual([run('sealedKey("claude:s")'), run('did.splice(0).join()')], [true, 'claude:s']);
  run("state = { sessions: [{ key: 'claude:s' }] }; lockLost('claude:s');");
  assert.equal(run('did.splice(0).join()'), '잠긴 세션');
  run('api = keepApi;');
});

test('잠그기 창: 처음이면 비밀번호 두 칸 + 초기화 안내, 이미 있으면 한 칸 · 목록 이름은 이스케이프', () => {
  run(`state = { sessions: [{ key: 'claude:o', title: 'Open' }] }; lockInfo = { hasPassword: false };`);
  run('openLockDlg(state.sessions[0])');
  assert.equal(els['#lock-dlg'].open, true);
  assert.equal(els['#lock-dlg'].dataset.key, 'claude:o');
  assert.equal(els['#lock-p1'].autocomplete, 'new-password');
  assert.equal(els['#lock-p2'].hidden, false);
  assert.equal(els['#lock-first'].hidden, false);
  run(`lockInfo = { hasPassword: true }; openLockDlg(state.sessions[0]);`);
  assert.equal(els['#lock-p2'].hidden, true); // 이미 있으면 한 칸
  assert.equal(els['#lock-p1'].autocomplete, 'current-password');
  run(`lockInfo = { hasPassword: true, locked: ['<img src=x onerror=1>', 'Secret'] }; renderLockList();`);
  assert.match(els['#lock-list'].innerHTML, /&lt;img src=x onerror=1&gt;/);
  assert.doesNotMatch(els['#lock-list'].innerHTML, /<img/);
  assert.deepEqual([els['#lock-none'].hidden, els['#lock-some'].hidden, els['#lock-n'].textContent], [true, false, '잠긴 세션 2개']);
  els['#lock-list'].innerHTML = '비밀번호를 치는 중';
  run('renderLockList();'); // 목록이 그대로면 다시 그리지 않는다
  assert.equal(els['#lock-list'].innerHTML, '비밀번호를 치는 중');
  run(`lockInfo = { hasPassword: true, locked: [] }; renderLockList();`);
  assert.deepEqual([els['#lock-none'].hidden, els['#lock-some'].hidden, els['#lock-list'].innerHTML], [false, true, '']); // 0개면 펼칠 것 없이 「없음」
});

test('잠긴 채면 묻지 않기: 기록 — 02-lock 의 sealed 로 막고, 브라우저 알림은 이름 대신 「잠긴 세션」', () => {
  const src = (f) => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
  assert.match(src('06-history.js'), /sealedKey\(key\) \? Promise\.resolve/);
  assert.match(src('15-notify.js'), /new Notification\(s\.locked \? t\('Locked session'\) : s\.title/);
  assert.match(src('17-live.js'), /state = lockOverlay\(next\)/);
  run(`state = { sessions: [${JSON.stringify(LOCKED)}] };`);
  assert.equal(run(`sealedKey('claude:s')`), true);
});

test('풀기는 창이 묻는 세션 key 를 보낸다(세션마다 따로)', async () => {
  run(`globalThis.__lk = null; api = async (p, b) => { if (p === '/api/lock/unlock') globalThis.__lk = b; return '{"open":{}}'; }; state = { sessions: [{ key: 'claude:b', title: 'B', locked: true }] }; askUnlock(state.sessions[0]);`);
  el('#lock-pw').value = 'pw-123456';
  await els['#lock-screen'].on.submit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__lk)')), { key: 'claude:b', password: 'pw-123456' });
});

test('설정을 열 때 잠긴 목록을 다시 읽는다: 다른 탭에서 바뀐 것이 보임 · 목록이 같으면 치던 칸 그대로 · 실패하면 전 목록 그대로', async () => {
  const open = async (answer) => {
    run(`globalThis.__asks = []; api = async (p) => { __asks.push(p); ${answer} };`);
    await els['#settings'].on.click();
    assert.equal(run('__asks.join()'), '/api/lock'); // 한 번만
  };
  const list = els['#lock-list'];
  run('lockInfo = { locked: [] }; renderLockList();');
  await open(`return '{"locked":["Secret"],"open":{}}';`);
  assert.match(list.innerHTML, /Secret/);
  list.innerHTML = '비밀번호를 치는 중';
  await open(`return '{"locked":["Secret"],"open":{}}';`);
  assert.equal(list.innerHTML, '비밀번호를 치는 중');
  await open(`throw new Error('끊김');`);
  assert.deepEqual([list.innerHTML, els['#lock-some'].hidden], ['비밀번호를 치는 중', false]);
});

test('잠긴 판을 받으면(보안 검토 9): 이미 받아 둔 그 세션의 기록 DOM 과 캐시를 비운다', () => {
  const env = loadFront(['00-md.js', '01-core.js', '06-history.js', '23-lock.js'], { window: {}, document: { querySelector: el, querySelectorAll: (q) => (q === '.lock-forgot' ? [el('.lock-forgot')] : []), addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true }, localStorage: { getItem: () => null, setItem() {} }, innerWidth: 1600, setInterval() {}, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}) });
  env.run(STUBS);
  for (const id of ['#rv-t', '#log-list']) el(id).innerHTML = '받은 비밀 대화';
  env.run(`Object.assign(hist, { key: 'claude:s', items: [{ prompt: '비밀' }] });`);
  env.run(`state = { sessions: [${JSON.stringify(LOCKED)}] }; selected = 'claude:s'; lastSelected = 'claude:s'; lockInfo = { hasPassword: true }; renderLock();`);
  for (const id of ['#rv-t', '#log-list']) assert.equal(el(id).innerHTML, '', id);
  assert.equal(env.run('hist.items.length'), 0);
});

test('비밀번호 창 다듬기: 문구는 있을 때만(빈 줄 없음) · 넓은 화면만 자동 초점(열 때 한 번) · 「비밀번호를 잊으셨나요?」는 말풍선(창 높이 그대로) · Enter 로 풀기(form submit)', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const form = html.slice(html.indexOf('<form id="lock-screen"'), html.indexOf('</form>', html.indexOf('<form id="lock-screen"')));
  assert.match(form, /<input id="lock-pw" type="password"[^>]*aria-labelledby="lock-h" aria-describedby="lock-msg"/);
  assert.match(html, /<h3 id="lock-h">Lock password<\/h3>/); // 제목이 곧 칸 이름
  assert.match(form, /<div class="row"><button type="button" class="lock-forgot"/); // 단추 줄 왼쪽 끝
  assert.match(form, /<p class="lock-msg" id="lock-msg" role="alert" hidden><\/p>/);
  assert.match(form, /<button type="submit" class="primary" id="lock-go">/); // 입력 칸에서 Enter = 이 form 의 submit(풀기)
  assert.doesNotMatch(form, /lock reset/); // 창 안에 펼치는 문단 없음
  const { 'data-tip': tipText, 'aria-description': desc } = els['.lock-forgot'].attrs;
  assert.equal(tipText, '터미널에서 agent-dashboard lock reset 을 입력해 주세요.');
  assert.equal(desc, tipText); // 화면 낭독기에도 같은 글
  const open = (w) => run(`innerWidth = ${w}; askUnlock(null); state = { sessions: [${JSON.stringify(LOCKED)}] }; lockOpen.until.clear(); lockOpen.full.clear(); lockInfo = { hasPassword: true, blockedFor: 0 }; askUnlock(state.sessions[0]);`);
  const f0 = els['#lock-pw'].focused;
  run("lockMsg('앞 세션의 문구')");
  open(1600);
  assert.equal(els['#lock-msg'].hidden, true);
  run('renderLock(); renderLock();');
  assert.equal(els['#lock-pw'].focused, f0 + 1); // 1초마다 다시 그려도 한 번만
  open(390);
  assert.equal(els['#lock-pw'].focused, f0 + 1); // 휴대폰은 키보드가 저절로 뜨지 않게
  run('tips = 0');
  open(1600);
  assert.equal(run('tips'), 1); // 앞에 떠 있던 말풍선은 다시 열 때 닫는다
  run('askUnlock(null)');
});

test('세션마다 따로: A 를 풀어 끼워도 B 는 잠긴 판 · 자물쇠는 푼 것만 열림 · A 만 만료되면 A 만 되돌림', () => {
  const A = { key: 'claude:a', title: 'A', status: 'idle', locked: true }, B = { key: 'claude:b', title: 'B', status: 'idle', locked: true };
  run(`lockOpen.until.clear(); lockOpen.full.clear(); lockOpen.until.set('claude:a', Date.now() + 60000); lockOpen.full.set('claude:a', ${JSON.stringify({ ...A, lastPrompt: 'A 내용', unlockedView: true })});
    state = lockOverlay({ sessions: [${JSON.stringify(A)}, ${JSON.stringify(B)}] }); lockInfo = { hasPassword: true, blockedFor: 0 };`);
  assert.equal(run('state.sessions[0].lastPrompt'), 'A 내용');
  assert.equal(run('state.sessions[1].unlockedView ?? false'), false);
  assert.match(run('lockMark(state.sessions[0])'), /lock-ic open/);
  assert.doesNotMatch(run('lockMark(state.sessions[1])'), /open/);
  run(`lockOpen.until.set('claude:a', Date.now() - 1); state = lockOverlay(state);`);
  assert.equal(run('state.sessions[0].lastPrompt ?? null'), null); // A 만 되돌림
});

test('세션마다 따로(더): A · B 둘 다 풀었다가 A 만 만료되면 A 만 잠긴 판', async () => {
  const A = { key: 'claude:a', title: 'A', status: 'idle', locked: true }, B = { key: 'claude:b', title: 'B', status: 'idle', locked: true };
  run(`lockOpen.until.clear(); lockOpen.full.clear(); lockOpen.shut.clear();
    lockOpen.until.set('claude:a', Date.now() + 60000); lockOpen.until.set('claude:b', Date.now() + 60000);
    lockOpen.full.set('claude:a', ${JSON.stringify({ ...A, lastPrompt: 'A 내용', unlockedView: true })}); lockOpen.full.set('claude:b', ${JSON.stringify({ ...B, lastPrompt: 'B 내용', unlockedView: true })});
    state = lockOverlay({ sessions: [${JSON.stringify(A)}, ${JSON.stringify(B)}] });`);
  run(`lockOpen.until.set('claude:a', Date.now() - 1); state = lockOverlay(state);`);
  assert.deepEqual(JSON.parse(run('JSON.stringify(state.sessions.map((s) => s.lastPrompt ?? null))')), [null, 'B 내용']); // A 만 되돌림
});
