// 본체 화면의 실시간 공유(public/js/22-share.js · index.html): 「공유 중」 표시는 켜져 있을 때만 · 창은 설치 안내 / 고르기 / 켜진 뒤 세 모습,
// 다른 세션을 공유 중이면 먼저 알리고 단추가 「그 공유 끄고 공유」 로 · 확인 문구 · 시간 셋(기본 1시간) · 기본 방식은 초대
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadFront } from './_helpers/vm.mjs';

const els = {};
const radio = { value: 'invite' };
const el = (sel) => (els[sel] ??= { sel, hidden: false, innerHTML: '', textContent: '', title: '', value: '', href: '', disabled: false, dataset: {}, style: {}, className: '', addEventListener() {}, setAttribute(k, v) { this[k] = v; }, querySelector: () => radio, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, querySelectorAll: () => [] });
const { run } = loadFront(['00-md.js', '01-core.js', '22-share.js'], { window: {}, document: { querySelector: el, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} }, body: { classList: { contains: () => false } }, hidden: true }, localStorage: { getItem: () => null, setItem() {} }, setInterval() {}, setTimeout() {}, clearTimeout() {}, fetch: () => new Promise(() => {}) });
const CF = { installed: true, version: '2026.11.2', installCmd: 'brew install cloudflared', installUrl: 'https://developers.cloudflare.com/x' };
const set = (share, forKey = 'claude:a') => run(`state = { sessions: [{ key: 'claude:a', title: 'Frontend' }, { key: 'claude:b', title: 'Backend' }] }; shareFor = ${JSON.stringify(forKey)}; share = ${JSON.stringify(share)}; if (share) share.fetchedAt = Date.now(); renderSharePill(); renderShareDlg();`);
const LIVE = { on: true, key: 'claude:a', title: 'Frontend', mode: 'invite', emails: ['me@example.com'], expiresAt: 1000 + 30 * 60_000, now: 1000, link: 'https://x.trycloudflare.com/s/abc/', viewers: 2, cloudflared: CF };

test('「공유 중」 표시: 켜져 있을 때만 보이고 남은 시간 · 설명(세션 이름) — 꺼지면 숨김', () => {
  set(LIVE);
  assert.equal(els['#share-pill'].hidden, false);
  assert.equal(els['#share-left'].textContent, '30분 남음');
  assert.match(els['#share-pill'].title, /Frontend 공유 중/);
  set({ on: false, cloudflared: CF });
  assert.equal(els['#share-pill'].hidden, true);
  set({ ...LIVE, expiresAt: 1000 + 30_000 });
  assert.equal(els['#share-left'].textContent, '1분 안에 끝나요');
});

test('창 세 모습: cloudflared 없음 → 설치 안내(명령 · 공식 페이지) / 있음 → 고르기 / 이 세션 공유 중 → 링크 · 남은 시간 · 보는 사람 · 방식', () => {
  set({ on: false, cloudflared: { ...CF, installed: false, version: null } });
  assert.deepEqual([els['#shd-install'].hidden, els['#shd-form'].hidden, els['#shd-live'].hidden], [false, true, true]);
  assert.equal(els['#shd-cmd'].textContent, 'brew install cloudflared');
  assert.equal(els['#shd-url'].href, CF.installUrl);
  set({ on: false, cloudflared: CF });
  assert.deepEqual([els['#shd-install'].hidden, els['#shd-form'].hidden, els['#shd-live'].hidden], [true, false, true]);
  assert.equal(els['#shd-busy'].hidden, true);
  assert.equal(els['#shd-start'].textContent, '공유 시작');
  assert.equal(els['#shd-sess'].textContent, '세션: Frontend');
  set(LIVE);
  assert.deepEqual([els['#shd-form'].hidden, els['#shd-live'].hidden], [true, false]);
  assert.equal(els['#shd-link'].value, LIVE.link);
  assert.equal(els['#shd-stat'].textContent, '30분 남음 · 보는 사람 2명 · 초대한 사람만 · me@example.com');
});

test('동시에 하나: 다른 세션을 공유 중이면 고르기 창에 그 이름을 알리고 단추가 「그 공유 끄고 공유」', () => {
  set(LIVE, 'claude:b');
  assert.equal(els['#shd-form'].hidden, false);
  assert.equal(els['#shd-live'].hidden, true);
  assert.equal(els['#shd-busy'].hidden, false);
  assert.match(els['#shd-busy'].textContent, /다른 세션\(Frontend\)/);
  assert.equal(els['#shd-start'].textContent, '그 공유 끄고 공유');
});

test('뼈대: 「공유 중」 은 처음엔 숨김 · 확인 문구 · 시간 15 · 60(기본) · 240 · 기본 방식 초대 · 패널 ⋯ 에 「공유…」', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<button type="button" id="share-pill"[^>]* hidden>/);
  assert.match(html, /id="share-open" role="menuitem"/);
  assert.match(html, /<option value="15">15 min<\/option><option value="60" selected>1 hour<\/option><option value="240">4 hours<\/option>/);
  assert.match(html, /value="invite" checked/);
  assert.equal(run(`t("People with the link (in invite mode, those who sign in) can see this conversation · For work conversations, check your company's rules")`), '링크를 가진 사람(초대 모드는 인증한 사람)이 이 대화를 볼 수 있어요 · 회사 대화는 회사 규정을 확인하세요');
});

test('켜는 중에 창을 닫으면(취소 · ✕ · Esc) 서버에 끄기를 보낸다 — 끈 줄 알았는데 켜지는 일이 없게', () => {
  const src = fs.readFileSync(new URL('../public/js/22-share.js', import.meta.url), 'utf8');
  const close = src.slice(src.indexOf("$('#share-dlg').addEventListener('close'"));
  assert.match(close, /if \(shareStarting\) api\('\/api\/share\/stop'/);
  assert.match(src, /shareStarting = true;[\s\S]*await api\('\/api\/share\/start'[\s\S]*shareStarting = false;/);
});

test('준비 중: 링크가 나온 뒤 30초는 「준비 중 — 약 N초 뒤」(서버 시계 기준), 지나면 「이제 열 수 있어요」 — 바깥 확인 요청 없음', () => {
  set({ ...LIVE, startedAt: LIVE.now - 10_000 });
  assert.equal(els['#shd-ready'].textContent, '준비 중 — 약 20초 뒤 열어 주세요');
  set({ ...LIVE, startedAt: LIVE.now - 31_000 });
  assert.equal(els['#shd-ready'].textContent, '이제 열 수 있어요');
  const src = fs.readFileSync(new URL('../public/js/22-share.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /trycloudflare|fetch\(|new Image|navigator\.sendBeacon/); // 터널 주소로 스스로 묻지 않는다
});
