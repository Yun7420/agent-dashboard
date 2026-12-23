// 세션 잠금 화면(public/js/02-lock.js · 23-lock.js): 푼 세션만 전체 상태로 끼우고 만료되면 버림 · 잠긴 채면 패널 대신 잠금 화면(승인 필요 안내) ·
// 풀린 동안 남은 시간 · 처음 잠글 땐 비밀번호 두 칸 · 목록 이름은 이스케이프 · 잠긴 채면 기록 · 변경 · 화면 · 「/」 목록을 묻지 않는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront } from './_helpers/vm.mjs';

const els = {};
const el = (sel) => (els[sel] ??= { sel, hidden: false, innerHTML: '', textContent: '', value: '', disabled: false, autocomplete: '', dataset: {}, style: {}, attrs: {}, on: {}, focused: 0, tagName: 'INPUT', focus() { this.focused += 1; this.screenHiddenAtFocus = els['#lock-screen']?.hidden; }, addEventListener(k, fn) { this.on[k] = fn; }, setAttribute(k, v) { this.attrs[k] = v; }, classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); }, contains(c) { return this.set.has(c); } }, querySelectorAll: () => [] });
const calls = [];
const { run } = loadFront(['00-md.js', '01-core.js', '06-history.js', '08-now.js', '23-lock.js'], { window: {}, document: { querySelector: el, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true }, localStorage: { getItem: () => null, setItem() {} }, innerWidth: 1600, setInterval() {}, setTimeout() {}, clearTimeout() {}, fetch: (u) => { calls.push(u); return new Promise(() => {}); } });
run('render = () => {}; openModal = (d) => { d.opened = true; };');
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

test('잠금 화면: 잠긴 채면 패널 대신 잠금 화면 · 승인 필요면 「잠금을 풀어 주세요」 · 종료 숨김 / 풀리면 남은 분 · 「지금 잠그기」', () => {
  run(`state = { sessions: [${JSON.stringify(LOCKED)}] }; selected = 'claude:s'; lockOpen.until.clear(); lockOpen.full.clear(); lockInfo = { hasPassword: true, blockedFor: 0 }; renderLock();`);
  assert.equal(els['#drawer'].classList.contains('sealed'), true);
  assert.equal(els['#lock-screen'].hidden, false);
  assert.equal(els['#lock-wait'].hidden, false);
  assert.equal(els['#end-session'].hidden, true);
  assert.equal(els['#lock-open'].hidden, true); // 이미 잠긴 세션
  assert.equal(els['#lock-bar'].hidden, true);
  run(`lockInfo.blockedFor = 290; renderLock();`);
  assert.equal(els['#lock-go'].disabled, true);
  assert.equal(els['#lock-msg'].textContent, '여러 번 틀렸어요 — 5분 뒤 다시 해 주세요');
  run(`lockInfo.blockedFor = 0; lockOpen.until.set('claude:s', Date.now() + 9.5 * 60000); state.sessions = [${JSON.stringify({ ...LOCKED, unlockedView: true })}]; renderLock();`);
  assert.equal(els['#drawer'].classList.contains('sealed'), false);
  assert.equal(els['#lock-screen'].hidden, true);
  assert.equal(els['#lock-bar'].hidden, false);
  assert.equal(els['#lock-left'].textContent, '풀림 · 10분 남음');
  run(`state.sessions = [{ key: 'claude:s', title: 'Open' }]; renderLock();`);
  assert.equal(els['#lock-open'].hidden, false); // 잠기지 않은 세션엔 「이 세션 잠그기」
  run(`state.sessions = [${JSON.stringify(LOCKED)}, { key: 'claude:t', title: 'T' }]; lockOpen.until.clear(); termKey = 'claude:t'; renderLock();`);
  assert.deepEqual([els['#lock-open'].hidden, els['#end-session'].hidden], [false, false]); // 메뉴는 터미널 창의 세션 기준
  run('termKey = null; renderLock();');
  assert.deepEqual([els['#lock-open'].hidden, els['#end-session'].hidden], [true, true]);
});

test('잠그기 창: 처음이면 비밀번호 두 칸 + 초기화 안내, 이미 있으면 한 칸 · 목록 이름은 이스케이프', () => {
  run(`state = { sessions: [{ key: 'claude:o', title: 'Open' }] }; selected = 'claude:o'; lockInfo = { hasPassword: false };`);
  run('openLockDlg(lockSel())');
  assert.equal(els['#lock-dlg'].opened, true);
  assert.equal(els['#lock-dlg'].dataset.key, 'claude:o');
  assert.equal(els['#lock-p1'].autocomplete, 'new-password');
  assert.equal(els['#lock-p2'].hidden, false);
  assert.equal(els['#lock-first'].hidden, false);
  run(`lockInfo = { hasPassword: true }; openLockDlg(lockSel());`);
  assert.equal(els['#lock-p2'].hidden, true); // 이미 있으면 한 칸
  assert.equal(els['#lock-p1'].autocomplete, 'current-password');
  run(`lockInfo = { hasPassword: true, locked: ['<img src=x onerror=1>', 'Secret'] }; renderLockList();`);
  assert.match(els['#lock-list'].innerHTML, /&lt;img src=x onerror=1&gt;/);
  assert.doesNotMatch(els['#lock-list'].innerHTML, /<img/);
  run(`lockInfo = { hasPassword: true, locked: [] }; renderLockList();`);
  assert.match(els['#lock-list'].innerHTML, /없음/);
});

test('잠긴 채면 묻지 않기: 기록 · 「/」 목록 · 화면 · 변경 — 02-lock 의 sealed 로 막고, 브라우저 알림은 이름 대신 「잠긴 세션」', () => {
  const src = (f) => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
  assert.match(src('06-history.js'), /sealedKey\(key\) \? Promise\.resolve/);
  assert.match(src('21-slash.js'), /if \(!sealedKey\(key\)\) r = await apiJson\(`\/api\/commands/);
  assert.match(src('05-approval.js'), /if \(sealed\(s\)\) return;[^\n]*\n\s+try \{\n\s+const res = await apiFetch\(`\/api\/pane/);
  assert.match(src('08-now.js'), /if \(!s\.changesSig \|\| sealed\(s\)\) return null;/);
  assert.match(src('15-notify.js'), /new Notification\(s\.locked \? t\('Locked session'\) : s\.title/);
  assert.match(src('17-live.js'), /state = lockOverlay\(next\)/);
  run(`state = { sessions: [${JSON.stringify(LOCKED)}] };`);
  assert.equal(run(`sealedKey('claude:s')`), true);
});


test('풀기는 고른 세션 key 를 보낸다(세션마다 따로)', async () => {
  run(`globalThis.__lk = null; api = async (p, b) => { if (p === '/api/lock/unlock') globalThis.__lk = b; return '{"open":{}}'; }; state = { sessions: [{ key: 'claude:b', title: 'B', locked: true }] }; selected = 'claude:b';`);
  el('#lock-pw').value = 'pw-123456';
  await els['#lock-screen'].on.submit({ preventDefault() {} });
  assert.deepEqual(JSON.parse(run('JSON.stringify(globalThis.__lk)')), { key: 'claude:b', password: 'pw-123456' });
});

test('잠긴 판을 받으면(보안 검토 9): 이미 받아 둔 그 세션의 기록 · 화면 · 지금 탭 DOM 과 기록 · 변경 캐시를 비운다', () => {
  const env = loadFront(['00-md.js', '01-core.js', '06-history.js', '08-now.js', '23-lock.js'], { window: {}, document: { querySelector: el, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true }, localStorage: { getItem: () => null, setItem() {} }, innerWidth: 1600, setInterval() {}, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}) });
  env.run('render = () => {};');
  for (const id of ['#log-list', '#pane', '#now-reply', '#now-prompt']) el(id).innerHTML = '받은 비밀 대화';
  env.run(`promptLog = [{ prompt: '비밀' }]; Object.assign(hist, { key: 'claude:s', items: [{ prompt: '비밀' }] }); Object.assign(chg, { key: 'claude:s', data: { edits: [1] } });`);
  env.run(`state = { sessions: [${JSON.stringify(LOCKED)}] }; selected = 'claude:s'; lockInfo = { hasPassword: true }; renderLock();`);
  for (const id of ['#log-list', '#pane', '#now-reply', '#now-prompt']) assert.equal(el(id).innerHTML, '', id);
  assert.equal(env.run('promptLog.length + hist.items.length'), 0);
  assert.equal(env.run('chg.data'), null);
});

// 다시 잠겼다가 또 풀면(만료 뒤 다시 풀기 등) 같은 선택창이어도 승인 단추 · 카드를 다시 그린다 — 지울 때 그린 기억(drawn · dataset.sig)이 남아
// 「같은 내용이니 그대로」로 건너뛰어, 터미널 화면만 있고 단추 줄 · 카드가 빈 채였다(2026-12-07 실제 0.1.24 질문 창)
test('잠김 → 다시 풀림: 지웠던 승인 단추 · 카드 · 지금 탭을 같은 내용이어도 다시 그린다(그린 기억도 지움)', async () => {
  const env = loadFront(['00-md.js', '01-core.js', '05-approval-read.js', '05-approval.js', '06-history.js', '08-now.js', '23-lock.js'], { window: {}, document: { querySelector: el, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true }, localStorage: { getItem: () => null, setItem() {} }, innerWidth: 1600, setInterval() {}, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}), __screen: fs.readFileSync(new URL('./fixtures/ask/e-border-q1.txt', import.meta.url), 'utf8') });
  env.run('render = () => {}; apiFetch = async () => ({ ok: true, text: async () => __screen, headers: { get: () => "" } });');
  const open = { key: 'claude:s', title: 'Secret', status: 'waiting', locked: true, unlockedView: true, tmux: { target: '%1' }, pendingTool: { tool: 'AskUserQuestion', kind: '질문', main: 'Which color?', desc: '', risks: [] } };
  env.run(`globalThis.__open = ${JSON.stringify(open)}; state = { sessions: [__open] }; selected = 'claude:s'; lockInfo = { hasPassword: true };`);
  const btns = () => (el('#approve-btns').innerHTML.match(/<button/g) ?? []).length;
  await env.run('renderApproval(__open)');
  assert.ok(btns() >= 3 && el('#approve-card').innerHTML, '처음엔 단추 · 카드');
  el('#now-prompt').dataset.sig = 'x|요청';
  env.run(`state = { sessions: [${JSON.stringify(LOCKED)}] }; renderLock();`); // 잠긴 판 → 지움
  assert.deepEqual([btns(), el('#approve-card').innerHTML, el('#now-prompt').dataset.sig], [0, '', undefined]);
  env.run('state = { sessions: [__open] }; renderLock();'); // 다시 풀림 — 같은 선택창
  await env.run('renderApproval(__open)');
  assert.ok(btns() >= 3, `다시 풀면 단추가 다시(${btns()}개)`);
  assert.ok(el('#approve-card').innerHTML, '카드도 다시');
});

test('잠금 화면 다듬기: 문구는 있을 때만(빈 줄 없음) · 넓은 화면만 자동 초점(세션마다 한 번 · 다른 입력 칸은 안 뺏음) · 「비밀번호를 잊었나요?」 펼침 · Enter 로 풀기(form submit)', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const form = html.slice(html.indexOf('<form class="lock-screen"'), html.indexOf('</form>', html.indexOf('<form class="lock-screen"')));
  assert.match(form, /<input id="lock-pw" type="password"[^>]*placeholder="Password"[^>]*aria-describedby="lock-sub lock-msg"/);
  assert.match(form, /<p class="lock-msg" id="lock-msg" role="alert" hidden><\/p>/);
  assert.match(form, /<button type="submit" class="primary" id="lock-go">/); // 입력 칸에서 Enter = 이 form 의 submit(풀기)
  assert.match(form, /id="lock-forgot" aria-expanded="false" aria-controls="lock-reset"/);
  assert.match(form, /id="lock-reset" hidden>[^<]*<code>agent-dashboard lock reset<\/code>/);
  // 문구: 막힘이면 보이고, 풀리면 숨김
  const f0 = els['#lock-pw']?.focused ?? 0;
  el('#lock-screen').hidden = true; // 앞 시험이 남긴 상태와 상관없이 「숨긴 채 시작」
  run(`document.activeElement = null; innerWidth = 1600; state = { sessions: [${JSON.stringify(LOCKED)}] }; selected = 'claude:s'; lockOpen.until.clear(); lockOpen.full.clear(); lockInfo = { hasPassword: true, blockedFor: 0 }; lockFocusKey = null; wipedKey = null; renderLock();`);
  assert.equal(els['#lock-msg'].hidden, true);
  assert.equal(els['#lock-pw'].focused, f0 + 1); // 넓은 화면 → 커서
  assert.equal(els['#lock-pw'].screenHiddenAtFocus, false); // 잠금 화면을 보인 뒤에 초점(숨긴 칸에는 가지 않는다)
  renderTwice();
  assert.equal(els['#lock-pw'].focused, f0 + 1); // 1초마다 다시 그려도 한 번만
  run(`lockInfo.blockedFor = 120; renderLock();`);
  assert.equal(els['#lock-msg'].hidden, false);
  run(`lockMsg('');`);
  assert.equal(els['#lock-msg'].hidden, true);
  // 좁은 화면(휴대폰) · 다른 입력 칸을 쓰는 중이면 커서를 옮기지 않는다
  run(`lockInfo.blockedFor = 0; state.sessions = [{ key: 'claude:o', title: 'O' }]; renderLock(); innerWidth = 390; state.sessions = [${JSON.stringify(LOCKED)}]; renderLock();`);
  assert.equal(els['#lock-pw'].focused, f0 + 1);
  run(`state.sessions = [{ key: 'claude:o', title: 'O' }]; renderLock(); innerWidth = 1600; document.activeElement = { tagName: 'INPUT' }; state.sessions = [${JSON.stringify(LOCKED)}]; renderLock();`);
  assert.equal(els['#lock-pw'].focused, f0 + 1);
  // 잊었나요: 그 자리에서 펼치고 접기
  els['#lock-forgot'].on.click();
  assert.equal(els['#lock-reset'].hidden, false);
  assert.equal(els['#lock-forgot'].attrs['aria-expanded'], 'true');
  els['#lock-forgot'].on.click();
  assert.equal(els['#lock-reset'].hidden, true);
});
function renderTwice() { run('renderLock(); renderLock();'); }

test('세션마다 따로: A 를 풀어 끼워도 B 는 잠긴 판 · 다른 잠긴 세션을 고르면 다시 잠금 화면 · 자물쇠는 푼 것만 열림 · A 만 만료되면 A 만 되돌림', () => {
  const A = { key: 'claude:a', title: 'A', status: 'idle', locked: true }, B = { key: 'claude:b', title: 'B', status: 'idle', locked: true };
  run(`lockOpen.until.clear(); lockOpen.full.clear(); lockOpen.until.set('claude:a', Date.now() + 60000); lockOpen.full.set('claude:a', ${JSON.stringify({ ...A, lastPrompt: 'A 내용', unlockedView: true })});
    state = lockOverlay({ sessions: [${JSON.stringify(A)}, ${JSON.stringify(B)}] }); lockInfo = { hasPassword: true, blockedFor: 0 };`);
  assert.equal(run('state.sessions[0].lastPrompt'), 'A 내용');
  assert.equal(run('state.sessions[1].unlockedView ?? false'), false);
  assert.match(run('lockMark(state.sessions[0])'), /lock-ic open/);
  assert.doesNotMatch(run('lockMark(state.sessions[1])'), /open/);
  run(`selected = 'claude:a'; renderLock();`);
  assert.equal(els['#lock-screen'].hidden, true);
  assert.equal(els['#lock-bar'].hidden, false);
  run(`selected = 'claude:b'; renderLock();`); // 다른 잠긴 세션 — 다시 물음
  assert.equal(els['#lock-screen'].hidden, false);
  assert.equal(els['#lock-bar'].hidden, true);
  run(`lockOpen.until.set('claude:a', Date.now() - 1); state = lockOverlay(state);`);
  assert.equal(run('state.sessions[0].lastPrompt ?? null'), null); // A 만 되돌림
});

test('세션마다 따로(더): A · B 둘 다 풀었다가 A 만 만료되면 A 만 잠긴 판 · 풀린 줄은 그 세션 해제가 살아 있을 때만 · 풀기는 그 세션 key 를 보냄', async () => {
  const A = { key: 'claude:a', title: 'A', status: 'idle', locked: true }, B = { key: 'claude:b', title: 'B', status: 'idle', locked: true };
  run(`lockOpen.until.clear(); lockOpen.full.clear(); lockOpen.shut.clear();
    lockOpen.until.set('claude:a', Date.now() + 60000); lockOpen.until.set('claude:b', Date.now() + 60000);
    lockOpen.full.set('claude:a', ${JSON.stringify({ ...A, lastPrompt: 'A 내용', unlockedView: true })}); lockOpen.full.set('claude:b', ${JSON.stringify({ ...B, lastPrompt: 'B 내용', unlockedView: true })});
    state = lockOverlay({ sessions: [${JSON.stringify(A)}, ${JSON.stringify(B)}] });`);
  run(`lockOpen.until.set('claude:a', Date.now() - 1); state = lockOverlay(state);`);
  assert.deepEqual(JSON.parse(run('JSON.stringify(state.sessions.map((s) => s.lastPrompt ?? null))')), [null, 'B 내용']); // A 만 되돌림
  // 풀린 줄: A 가 전체 상태여도 A 의 해제가 없으면 안 보임(B 만 살아 있음)
  run(`state.sessions[0] = ${JSON.stringify({ ...A, unlockedView: true })}; selected = 'claude:a'; lockInfo = { hasPassword: true, blockedFor: 0 }; renderLock();`);
  assert.equal(els['#lock-bar'].hidden, true);
});
