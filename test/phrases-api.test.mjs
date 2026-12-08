// 「내 문장」 입구(lib/phrases-api.mjs) · 내 요청 읽기(adapters/claude/mine.mjs): 다른 세션 메시지 · 요약 · 중단 빼기 · 잠긴 세션 빼기 · 한 번만 계산 ·
// 저장 파일 600 · 값 검사 · 비밀 가림 · 잠기면 저장한 틀 숨김 · 데모는 파일 없음 · 로그 · 점검 결과 복사에 글이 섞이지 않음 — 모두 지어낸 글 · 임시 폴더
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createPhrasesApi } from '../lib/phrases-api.mjs';
import { demoPhrases } from '../lib/demo-phrases.mjs';
import { EN_PHRASES } from '../lib/i18n-en-phrases.mjs';
import { tr } from '../lib/i18n.mjs';
import { myPrompts } from '../adapters/claude/mine.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const fakeRes = () => {
  const r = { code: null, body: '' };
  r.writeHead = (c) => { r.code = c; return r; };
  r.end = (b) => { r.body = b ?? ''; return r; };
  r.destroy = () => {};
  return r;
};
const post = (body) => { const req = new PassThrough(); req.method = 'POST'; req.end(typeof body === 'string' ? body : JSON.stringify(body)); return req; };
async function call(api, pathname, req = { method: 'GET' }) {
  const res = fakeRes();
  await api.route(req, res, new URL(`http://localhost${pathname}`));
  let json = null;
  try { json = JSON.parse(res.body); } catch {}
  return { code: res.code, json, text: res.body };
}

const line = (o) => `${JSON.stringify({ timestamp: new Date(Date.now() - 60_000).toISOString(), ...o })}\n`;
const user = (content, extra = {}) => line({ type: 'user', cwd: '/w/app', message: { role: 'user', content }, ...extra });
test('내 요청 읽기: 사람 요청만(다른 세션 메시지 · 요약 · 작업 알림 · 중단 · 도구 결과 빼고), 새로 붙은 줄만 더 읽는다', async () => {
  const file = path.join(tmpDir('ad-mine-'), 's1.jsonl');
  fs.writeFileSync(file, [
    user('테스트 돌리고 실패하면 원인만 알려 줘'),
    user('<cross-session-message from="x">빌더에게 일 시켜</cross-session-message>'),
    user('빌더에게 일 시켜', { isMeta: true, origin: { kind: 'peer', name: 'x' } }),
    user('This session is being continued from a previous conversation …', { isCompactSummary: true }),
    user([{ type: 'text', text: '[Request interrupted by user]' }]),
    user([{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]),
    line({ type: 'assistant', message: { content: [{ type: 'text', text: '네' }] } }),
  ].join(''));
  const s = { file, size: fs.statSync(file).size };
  const a = await myPrompts(s);
  assert.deepEqual([a.cwd, a.items.map((x) => x.text)], ['/w/app', ['테스트 돌리고 실패하면 원인만 알려 줘']]);
  fs.appendFileSync(file, user('PR 리뷰해 줘 — 보안만'));
  const b = await myPrompts({ file, size: fs.statSync(file).size });
  assert.deepEqual(b.items.map((x) => x.text), ['테스트 돌리고 실패하면 원인만 알려 줘', 'PR 리뷰해 줘 — 보안만']);
});

// 가짜 어댑터: 세션 셋(일상 = 홈 폴더 · 개발 · 잠긴 세션) — myPrompts 를 몇 번 불렀는지 센다
// 프로젝트 = 요청을 친 때 폴더의 저장소 뿌리(.git) — app 저장소 안 하위 폴더에서 친 요청도 app 하나로, 홈은 「~」
function fakeAdapter(home) {
  const app = path.join(home, 'w', 'app');
  fs.mkdirSync(path.join(app, '.git'), { recursive: true });
  fs.mkdirSync(path.join(app, 'src'), { recursive: true });
  const texts = (w) => ['a', 'b', 'c', 'd'].map((x, i) => ({ at: Date.now() - (5 - i) * 60_000, text: `${x}.js 테스트 돌리고 실패하면 원인만 알려 줘 ${w}`, ...(i % 2 ? { cwd: path.join(app, 'src') } : {}) }));
  const cmd = (at) => ({ at, text: '/compact' });
  const sessions = {
    dev: { cwd: app, items: [...texts(''), cmd(Date.now() - 50_000)] },
    home: { cwd: home, items: [...['오전', '오후', '저녁'].map((w, i) => ({ at: Date.now() - i * 1000, text: `내일 일정을 시간순으로 정리해서 표로 보여 줘 — ${w}` })), cmd(Date.now())] },
    secret: { cwd: '/w/secret', items: ['x', 'y', 'z'].map((w) => ({ at: Date.now(), text: `비밀 프로젝트 배포 순서 정리해 줘 ${w}` })) },
  };
  const a = {
    id: 'claude', calls: 0, app,
    scan: async () => Object.keys(sessions).map((id) => ({ id, file: `/f/${id}`, size: 100, mtimeMs: Date.now() })),
    describe: async (s) => ({ title: s.id === 'secret' ? '비밀 세션' : s.id }),
    myPrompts: async (s) => { a.calls++; await new Promise((r) => setTimeout(r, 5)); return sessions[s.id]; },
  };
  return a;
}

test('묶음: 고른 세션의 프로젝트 하나만(저장소 뿌리 · 하위 폴더도 한 프로젝트 · 홈은 「~」) · 다른 프로젝트 묶음 · 저장분은 응답에 없음 · 「/」 명령은 한 묶음 · 잠긴 세션은 모을 때부터 빠짐 · 한 번만 계산', async () => {
  const home = tmpDir('ad-phr-home-');
  const a = fakeAdapter(home);
  const api = createPhrasesApi({ demo: false, adapters: [a, { id: 'codex', scan: async () => [] }], isLocked: (s) => s.key === 'claude:secret' || s.title === '비밀 세션', hasLocks: () => true, file: path.join(home, 'phrases.json'), home });
  const [r1, r2] = await Promise.all([call(api, '/api/phrases?key=claude:dev'), call(api, '/api/phrases?key=claude:dev')]);
  assert.equal(a.calls, 2, '잠긴 세션은 읽지도 않고, 동시에 두 번 물어도 세션마다 한 번');
  assert.deepEqual(r1.json, r2.json);
  assert.deepEqual([r1.json.root, r1.json.groups.map((g) => g.count)], [a.app, [4]], 'app 하위 폴더 요청도 app 묶음에');
  assert.ok(Array.isArray(r1.json.wellFormed));
  assert.deepEqual(r1.json.commands.map((g) => [g.text, g.count]), [['/compact', 2]], '두 프로젝트의 명령이 한 묶음');
  assert.doesNotMatch(r1.text, /내일 일정|비밀 프로젝트|\/w\/secret/, '다른 프로젝트(홈) · 잠긴 세션 글은 없다');
  const h = await call(api, '/api/phrases?key=claude:home');
  assert.deepEqual([h.json.root, h.json.groups.map((g) => g.count)], ['~', [3]]);
  assert.deepEqual((await call(api, '/api/phrases?key=claude:none')).json.groups, [], '요청 없는 세션은 빈 묶음');
  assert.equal((await call(api, '/api/phrases?key=../x')).code, 400);
  const first = await api.compute();
  assert.equal(await api.compute(), first, '기록 크기 · 잠긴 세션이 그대로면 다시 나누지 않는다');
  // 저장한 틀의 프로젝트: 보낸 이름이 나눈 목록에 있으면 그것 · 없거나 모르는 이름이면 그 세션의 마지막 프로젝트 · 응답은 그 프로젝트 몫만
  const save = async (b) => (await call(api, '/api/phrases/save', post({ text: '틀', kind: 'dev', ...b }))).json.saved;
  assert.equal((await save({ keys: ['claude:home'], root: a.app })).at(-1).root, a.app);
  assert.equal((await save({ keys: ['claude:dev'], root: '/etc' })).at(-1).root, a.app, '목록에 없는 이름은 받지 않는다');
  assert.equal((await save({ keys: ['claude:home'] })).at(-1).root, '~');
  assert.equal((await call(api, '/api/phrases/save', post({ text: '틀', kind: 'dev', keys: [], root: 7 }))).code, 400);
  const f = path.join(home, 'phrases.json');
  fs.writeFileSync(f, JSON.stringify({ version: 1, saved: [{ id: 'o1', text: '옛 app', kind: 'daily', keys: ['claude:dev'] }, { id: 'o2', text: '옛 모름', kind: 'dev', keys: ['claude:gone'] }, { id: 'o3', text: '홈 것', kind: 'dev', keys: [], root: '~' }, { id: 'o4', text: '/model opus', kind: 'cmd', keys: [], root: '~' }] }));
  assert.deepEqual((await call(api, '/api/phrases?key=claude:dev')).json.saved.map((x) => [x.text, x.root]), [['옛 app', a.app], ['옛 모름', null], ['/model opus', '~']], '예전 저장분은 세션으로 찾고 · 프로젝트 모름은 어디서나 · 다른 프로젝트 것은 빼고 · 명령은 어디서나');
  assert.equal((await call(api, '/api/phrases/remove', post({ id: 'o1', root: 3 }))).code, 400);
  assert.deepEqual((await call(api, '/api/phrases/remove', post({ id: 'o1', root: a.app }))).json.saved.map((x) => x.id), ['o2', 'o4']);
  // 점검의 「비슷했던 내 요청」 은 그 세션 프로젝트에서 이미 묶어 둔 예시만
  assert.equal((await call(api, '/api/phrases/check', post({ text: 'x', key: '../x' }))).code, 400);
});

test('저장: 파일 600 · 비밀 가림 · 값 검사 400 · 200개 넘으면 409 · 지우기 · 저장한 틀은 그 세션이 잠기면 숨김', async () => {
  const dir = tmpDir('ad-phr-save-');
  const file = path.join(dir, 'phrases.json');
  let locked = new Set();
  const api = createPhrasesApi({ demo: false, adapters: [], isLocked: (s) => locked.has(s.key), file, home: dir });
  const ok = await call(api, '/api/phrases/save', post({ text: `{file} 테스트 돌려 줘 — 키 sk-ant-api03-${'q'.repeat(24)}`, kind: 'dev', keys: ['claude:a'] }));
  assert.equal(ok.code, 200);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /sk-ant/);
  assert.match(ok.json.saved[0].text, /^\{file\} 테스트 돌려 줘 — 키 ••••$/);
  for (const bad of [{ text: '', kind: 'dev', keys: [] }, { text: '줄\u0007바꿈', kind: 'dev', keys: [] }, { text: '좋아', kind: 'x', keys: [] }, { text: '좋아', kind: 'dev', keys: ['../x'] }, { text: '좋아', kind: 'dev', keys: Array(21).fill('claude:a') }, '{깨진']) {
    assert.equal((await call(api, '/api/phrases/save', post(bad))).code, 400, JSON.stringify(bad));
  }
  assert.equal((await call(api, '/api/phrases/save', post({ text: 'x'.repeat(501), kind: 'dev', keys: [] }))).code, 400);
  locked = new Set(['claude:a']);
  assert.deepEqual((await call(api, '/api/phrases')).json.saved, [], '그 세션이 잠기면 저장한 틀도 숨김');
  locked = new Set();
  const id = (await call(api, '/api/phrases')).json.saved[0].id;
  assert.equal((await call(api, '/api/phrases/remove', post({ id: 'nope' }))).code, 404);
  assert.deepEqual((await call(api, '/api/phrases/remove', post({ id }))).json.saved, []);
  fs.writeFileSync(file, JSON.stringify({ version: 1, saved: Array.from({ length: 200 }, (_, i) => ({ id: `i${i}`, text: 't', kind: 'dev', keys: [] })) }));
  assert.equal((await call(api, '/api/phrases/save', post({ text: '하나 더', kind: 'dev', keys: [] }))).code, 409);
  fs.writeFileSync(file, '{깨진 파일');
  assert.deepEqual((await call(api, '/api/phrases')).json.saved, [], '깨진 파일은 빈 목록');
  assert.equal((await call(api, '/api/phrases/nope')).code, 404);
  assert.equal((await call(api, '/api/phrases', post({}))).code, 404, 'GET 경로에 POST 는 없는 주소');
});

test('데모: 지어낸 묶음 · 저장은 메모리에만(파일 없음) / 영어 문구 / 로그 · 점검 결과 복사에 글이 섞이지 않는다', async () => {
  const dir = tmpDir('ad-phr-demo-');
  const file = path.join(dir, 'phrases.json');
  const api = createPhrasesApi({ demo: true, demoPhrases: () => ({ byKey: { 'claude:demo-a': '~/work/p' }, projects: [{ root: '~/work/p', wellFormed: [], groups: [{ id: 'g1', kind: 'dev', count: 3, reask: 0, text: '데모 문장', template: null, keys: [], lastAt: 1 }] }], commands: [], examples: [], saved: [] }), adapters: [], file, home: dir });
  assert.equal((await call(api, '/api/phrases?key=claude:demo-a')).json.groups[0].text, '데모 문장');
  assert.deepEqual((await call(api, '/api/phrases?key=claude:demo-x')).json.groups, [], '다른 세션은 그 프로젝트 몫만(없으면 빈)');
  assert.equal((await call(api, '/api/phrases/save', post({ text: '데모 저장', kind: 'dev', keys: [], root: '~/work/p' }))).code, 200);
  assert.deepEqual([(await call(api, '/api/phrases?key=claude:demo-a')).json.saved[0].text, (await call(api, '/api/phrases?key=claude:demo-a')).json.saved[0].root], ['데모 저장', '~/work/p']);
  // 실제 데모 자료(lib/demo-phrases.mjs): 데모 세션 폴더와 같은 프로젝트 · 두 언어 같은 모양
  const ko = demoPhrases('ko'), en = demoPhrases('en');
  assert.deepEqual(ko.projects.map((p) => p.root), ['~/work/project2', '~/work/project1', '~']);
  assert.equal(ko.byKey['claude:demo-builder'], '~/work/project2', '데모 세션 → 프로젝트');
  assert.deepEqual(en.projects.map((p) => p.groups.length), ko.projects.map((p) => p.groups.length));
  assert.match(JSON.stringify(en), /^[\x00-\x7f·—’]*$/, '영어 판에 한글 없음');
  assert.equal(fs.existsSync(file), false);
  for (const ko of Object.keys(EN_PHRASES)) assert.equal(tr(ko, 'en'), EN_PHRASES[ko]);
  const src = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.doesNotMatch(src('lib/phrases-api.mjs'), /console\.|termLog|appendFile/, '「내 문장」 입구는 로그를 쓰지 않는다(오류는 friendly 의 짧은 문장만)');
  for (const f of ['lib/env-report.mjs', 'lib/env.mjs', 'lib/history-api.mjs']) assert.doesNotMatch(src(f), /phrases/, `${f} 는 내 문장을 모른다(점검 결과 복사 · 검색 · 오늘 한 일에 섞이지 않게)`);
});

test('점검 경로: 빠진 항목 · 흐린 말을 돌려주고, 글이 아니거나 너무 길면 400 · 점검 때문에 계산을 시작하지 않는다', async () => {
  const a = fakeAdapter(tmpDir('ad-phr-chk-'));
  const api = createPhrasesApi({ demo: false, adapters: [a], file: path.join(tmpDir('ad-phr-chk2-'), 'p.json') });
  const r = await call(api, '/api/phrases/check', post({ text: '이거 좀 고쳐 줘' }));
  assert.deepEqual(r.json, { have: [], vague: ['이거', '좀'], similar: null });
  assert.equal(a.calls, 0);
  for (const bad of [{ text: 1 }, { text: 'x'.repeat(20_001) }, '[]']) assert.equal((await call(api, '/api/phrases/check', post(bad))).code, 400);
});
