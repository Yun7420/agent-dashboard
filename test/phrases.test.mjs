// 「내 문장」 계산(lib/phrases.mjs): 짧은 대답 빼기 · 비밀 꼴 가리기 · 정규화 · 묶기(0.6) · 다시 시킴 · {빈칸} 틀 · 많을 때 최근 3,000개 — 모두 지어낸 글
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownText, isInstruction, maskSecrets, normalize, similarity, template, buildGroups, splitProjects, projectGroups, commandGroups, MASK } from '../lib/phrases.mjs';

test('ownText: 붙여 넣은 덩어리(닫는 꼬리가 없어도) · 셸 입출력 · 첨부 자리는 떼고 내가 친 말만', () => {
  assert.equal(ownText('이거 봐 줘 <pasted_content id="a">남의 긴 글</pasted_content> 어때?'), '이거 봐 줘 어때?');
  assert.equal(ownText('정리해 줘 <pasted_content id="b">닫는 꼬리 없이 끝까지'), '정리해 줘');
  assert.equal(ownText('<bash-input>ls</bash-input><bash-stdout>a b</bash-stdout>'), '');
  assert.equal(ownText('[Image #1] 버튼 겹침 고쳐 줘 첨부: /Users/me/.agent-dashboard/uploads/x.png'), '버튼 겹침 고쳐 줘');
});

// 지시문인가(2026-12-08 실사용 피드백: 목록에 「고생하셨습니다」 · 「넵 좋습니다」 · 「이렇게 나왔어」 · 붙여 넣은 덩어리만 보였다) — 모두 지어낸 글
test('isInstruction: 부탁 · 명령 · 물음은 지시문, 인사 · 맞장구 · 보고 · 감탄 · 붙여 넣은 덩어리만인 글은 아님', () => {
  for (const t of ['네', '고생하셨습니다', '넵 좋습니다', '이렇게 나왔어', '병합 완료했습니다.', '안녕하세요', '오 이거 대박인데?', '넵 진행해주세요', '<pasted_content id="1">남이 쓴 긴 지시문을 그대로 붙여 넣어 줘</pasted_content>', '이렇게 나오는데? 첨부: /Users/me/x.png', '이렇게 맞을까요?', '어떻게 하면 될까?', '이거 왜 이렇게 나와?', '/']) assert.equal(isInstruction(t), false, t);
  for (const t of ['/compact', '/model opus', '테스트 돌려 줘', 'run the tests', '결과 화면 최고 기록이 왜 음수로 나와?', '로그인 아래 둘러보기 버튼을 두는 건 어때?', 'PR 128 리뷰해 주세요', '그럼 이제 할 게 없는 건가?', '컨트롤 K 를 누르면 접히는 게 보이면 좋겠어요', '프로젝트 화면을 캡처해 두는 게 좋을 것 같아요', '고생하셨어요, 오늘 바뀐 내용도 정리해서 올려 주세요']) assert.equal(isInstruction(t), true, t);
});

test('maskSecrets: 키 · 토큰 · 로그인 값 · JWT · 긴 16진 · 섞인 긴 덩어리는 가리고, 보통 글 · 긴 경로 · 긴 낱말은 그대로', () => {
  const secrets = ['sk-ant-api03-abcdefghijklmnopqrstuv', 'ghp_0123456789abcdefghijABCDEFGHIJ', 'AKIAABCDEFGHIJKLMNOP', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk', 'deadbeef'.repeat(5), 'Ab3'.repeat(14)];
  for (const s of secrets) assert.equal(maskSecrets(`키는 ${s} 이에요`), `키는 ${MASK} 이에요`, s);
  assert.equal(maskSecrets('http://localhost:4545/login?t=abc123&x=1'), `http://localhost:4545/login?t=${MASK}&x=1`);
  for (const t of ['src/components/FilterBar.tsx 고쳐 줘', '/Users/me/Documents/project/agent-dashboard/lib/phrases.mjs', 'internationalizationandlocalizationsupport_everywhere', '커밋 a1b2c3d 를 되돌려 줘']) assert.equal(maskSecrets(t), t, t);
});

test('normalize · similarity: 첨부 · 주소 · 경로 · 해시 · 파일 · 숫자는 자리표시, 그것만 다른 두 요청은 거의 같다', () => {
  assert.equal(normalize('  [Image #2] 를 보고  src/a.ts 42번 줄   고쳐 줘 '), '⟨attach⟩ 를 보고 src ⟨path⟩ ⟨number⟩ 번 줄 고쳐 줘');
  assert.ok(similarity('PR 123 리뷰해 줘 — 보안만', 'PR 456 리뷰해 줘 — 보안만') > 0.9);
  assert.ok(similarity('PR 123 리뷰해 줘 — 보안만', '오늘 저녁 메뉴 추천해 줘') < 0.2);
});

test('template: 묶음 모든 글에 있는 낱말은 남기고 바뀌는 곳은 빈칸(자리 종류 이름), 남는 낱말이 3개 미만이면 null', () => {
  const t = template(['a.js 테스트 돌리고 실패하면 원인만 알려 줘', 'b.ts 테스트 돌리고 실패하면 원인만 알려 줘', 'c.py 테스트 돌리고 실패하면 원인만 알려 줘']);
  assert.deepEqual(t, [{ blank: 'file' }, { text: '테스트 돌리고 실패하면 원인만 알려 줘' }]);
  assert.deepEqual(template(['오늘 일정 정리', '내일 회의 준비', '메일 답장 써']), null); // 공통 낱말 없음
  assert.equal(template(['같은 글 그대로 다시', '같은 글 그대로 다시', '같은 글 그대로 다시']), null); // 빈칸이 없으면 틀이 아니라 「쓴 그대로」
});

const S = (key, kind, texts, t0 = 1_000) => ({ key, kind, items: texts.map((text, i) => ({ at: t0 + i * 60_000, text })) });
test('buildGroups: 세 번 이상 쓴 비슷한 요청만 묶음(많은 순) · 다시 시킴 · 종류(명령 · 일상 · 개발) · 세션 key · 비밀 가림 · 예시', () => {
  const r = buildGroups([
    S('claude:a', 'dev', ['a.js 테스트 돌리고 실패하면 원인만 알려 줘', 'a.js 테스트 돌리고 실패하면 원인만 알려 줘 — 다시', '오늘 바뀐 파일 목록만 보여 줘', 'b.ts 테스트 돌리고 실패하면 원인만 알려 줘', '네', '/compact']),
    S('claude:b', 'dev', ['c.py 테스트 돌리고 실패하면 원인만 알려 줘', '/compact', '/compact', `키 sk-ant-api03-${'x'.repeat(20)} 로 배포 스크립트 점검해 줘`]),
    S('claude:h', 'daily', ['내일 일정을 시간순으로 정리해서 표로 보여 줘 — 오전', '내일 일정을 시간순으로 정리해서 표로 보여 줘 — 오후', '내일 일정을 시간순으로 정리해서 표로 보여 줘 — 저녁']),
  ]);
  const byKind = Object.fromEntries(r.groups.map((g) => [g.kind, g]));
  assert.equal(r.groups[0].count, 4); // 테스트 요청 넷(다시 시킨 것 포함)
  assert.equal(byKind.dev.reask, 1); // a 의 첫 요청 → 바로 다음이 거의 같다
  assert.deepEqual(byKind.dev.keys.sort(), ['claude:a', 'claude:b']);
  assert.deepEqual(byKind.dev.template?.[0], { blank: 'file' });
  assert.equal(byKind.cmd.count, 3);
  assert.equal(byKind.daily.count, 3);
  assert.equal(r.total, 12); // 「네」 는 빠짐
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /sk-ant/);
  assert.ok(r.examples.every((e) => !e.text.startsWith('/')), '예시에 명령은 없다');
  assert.ok(!r.examples.some((e) => e.text === 'a.js 테스트 돌리고 실패하면 원인만 알려 줘'), '다시 시킨 요청은 예시가 아니다');
});

test('buildGroups: 잘 갖춘 내 요청 = 점검 항목 4개 이상 · 다시 시키지 않은 지시문(최근 순), 짧은 대답 · 붙여 넣은 덩어리는 묶음 · 예시 어디에도 없다', () => {
  const good = '배포 전에 확인하려고 src/app/main.ts 를 바탕으로 표로 정리해 줘 — 화면은 건드리지 말고, 테스트 통과하면 알려 줘';
  const r = buildGroups([S('claude:w', 'dev', ['고생하셨습니다', '넵 좋습니다', '넵 좋습니다', '넵 좋습니다', '<pasted_content id="p">남의 글 그대로</pasted_content>', good, '버튼 색 바꿔 줘'])]);
  assert.deepEqual(r.wellFormed.map((x) => [x.text, x.key]), [[good, 'claude:w']]);
  assert.deepEqual(r.groups, [], '맞장구 세 번은 묶음이 아니다');
  assert.equal(r.total, 2);
  assert.doesNotMatch(JSON.stringify(r), /남의 글|고생/);
});

test('buildGroups: 1만 개를 넘으면 최근 3,000개만 묶고(total 은 전체), 1만 개는 3초 안', () => {
  const many = (n) => [S('claude:x', 'dev', Array.from({ length: n }, (_, i) => `작업 ${i % 50} 번 화면 ${i} 고쳐 줘 — 버튼 색과 여백 확인`))];
  const big = buildGroups(many(12_000));
  assert.deepEqual([big.total, big.used], [12_000, 3_000]);
  const t0 = performance.now();
  assert.equal(buildGroups(many(10_000)).used, 10_000);
  assert.ok(performance.now() - t0 < 3000, `${Math.round(performance.now() - t0)}ms`);
});

test('checkPrompt: 빠진 항목 · 흐린 말(좀 · 이거 — 「좀더」 같은 낱말 안은 아님) · 비슷했던 예(너무 다르거나 거의 같으면 없음)', async () => {
  const { checkPrompt } = await import('../lib/phrases.mjs');
  assert.deepEqual(checkPrompt('이거 좀 고쳐 줘'), { have: [], vague: ['이거', '좀'], similar: null });
  const full = checkPrompt('배포 전에 확인하려고 src/app/main.ts 를 바탕으로 표로 정리해 줘 — 화면은 건드리지 말고, 테스트 통과하면 알려 줘');
  assert.deepEqual(full.have, ['purpose', 'context', 'format', 'scope', 'done']);
  assert.deepEqual(full.vague, []);
  assert.deepEqual(checkPrompt('좀비 게임 만들어 줘').vague, [], '낱말 안의 「좀」 은 흐린 말이 아니다');
  const ex = [{ text: '결과 화면 최고 기록이 음수에서 틀려요 — 테스트 추가해서 고치고 통과하면 알려 줘', at: 1 }, { text: '오늘 저녁 메뉴 추천해 줘', at: 2 }];
  assert.equal(checkPrompt('결과 화면 최고 기록이 음수일 때 이상해 고쳐 줘', ex).similar?.at, 1);
  assert.equal(checkPrompt(ex[0].text, ex).similar, null, '거의 같은 글은 예가 아니다');
});

// 점검 다섯 항목의 흔한 꼴(실사용 피드백 12-08: 「~맥락으로 · 배경은 · 완료는 ~라고 해 주세요」 가 빠졌다) — test/fixtures/phrase-checks.json
test('checkPrompt 꼴 모음: 항목마다 흔한 꼴은 그 항목 ✓, 아무 항목도 없는 글은 다섯 모두 ○ · 사용자 시험 글은 다섯 모두 ✓', async () => {
  const { checkPrompt } = await import('../lib/phrases.mjs');
  const fx = JSON.parse((await import('node:fs')).readFileSync(new URL('./fixtures/phrase-checks.json', import.meta.url), 'utf8'));
  const miss = [];
  for (const k of ['purpose', 'context', 'format', 'scope', 'done']) for (const t of fx[k]) if (!checkPrompt(t).have.includes(k)) miss.push(`${k}: ${t}`);
  assert.deepEqual(miss, []);
  for (const t of fx.none) assert.deepEqual(checkPrompt(t).have, [], t);
  const user = '안녕하세요. 저는 이런 목적이 있습니다. 이런 맥락으로 작업 부탁드립니다. 이런 형식으로 작업 부탁드립니다. 여기서부터 여기까지 작업 부탁드립니다. 완료는 이상태일 완료라고 해주세요.';
  assert.deepEqual(checkPrompt(user).have, ['purpose', 'context', 'format', 'scope', 'done']);
});

test('splitProjects: 요청마다 친 때 폴더의 프로젝트로(한 세션이 옮겨 가도) · 명령은 한 덩어리 · 폴더 모름은 빠짐 / projectGroups 는 두 번이면 묶음(0.5) · commandGroups 는 프로젝트를 가리지 않음', () => {
  const at = (i) => 1_000 + i * 60_000;
  const it = (i, text, cwd) => ({ at: at(i), text, cwd });
  const { byRoot, commands } = splitProjects([
    { key: 'claude:a', items: [it(0, 'a.js 테스트 돌리고 원인만 알려 줘', '/w/x'), it(1, 'b.js 테스트 돌리고 원인만 알려 줘', '/w/x/sub'), it(2, '/compact', '/w/x'), it(3, '회의록 요약해 줘 — 결론 먼저', '/w/y'), it(4, '아무 폴더 없는 요청을 정리해 줘', null)] },
    { key: 'claude:b', items: [it(5, '/compact', '/w/y'), it(6, '회의록 요약해 줘 — 결론 먼저 짧게', '/w/y')] },
  ], { rootOf: (cwd) => (cwd ? cwd.split('/').slice(0, 3).join('/') : null) });
  assert.deepEqual([...byRoot.keys()].sort(), ['/w/x', '/w/y'], '하위 폴더도 같은 프로젝트 · 폴더 모름은 빠짐');
  assert.deepEqual(projectGroups(byRoot.get('/w/x')).groups.map((g) => g.count), [2], '두 번이면 묶음');
  assert.deepEqual(projectGroups(byRoot.get('/w/y')).groups[0].keys.sort(), ['claude:a', 'claude:b']);
  assert.deepEqual(commandGroups(commands).map((g) => [g.text, g.count]), [['/compact', 2]], '프로젝트가 달라도 명령은 한 묶음');
  assert.deepEqual(projectGroups(undefined).groups, [], '요청 없는 프로젝트');
});
