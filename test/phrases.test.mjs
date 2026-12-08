// 「내 문장」 계산(lib/phrases.mjs): 짧은 대답 빼기 · 비밀 꼴 가리기 · 정규화 · 묶기(0.6) · 다시 시킴 · {빈칸} 틀 · 많을 때 최근 3,000개 — 모두 지어낸 글
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPhrase, maskSecrets, normalize, similarity, template, buildGroups, MASK } from '../lib/phrases.mjs';

test('isPhrase: 짧은 대답(네 · 진행 · 숫자 하나 · 4자 미만)은 빼고, 「/」 명령은 이름만 있어도 문장', () => {
  for (const t of ['네', '진행해', 'ok', '1', 'ㅇㅇ', '좋아요!', '  ', '/']) assert.equal(isPhrase(t), false, t);
  for (const t of ['/compact', '/model opus', '테스트 돌려 줘', 'run the tests']) assert.equal(isPhrase(t), true, t);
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
