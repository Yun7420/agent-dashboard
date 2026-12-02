// 함께 보기 — 채팅(lib/share/chat.mjs) · 요청 묶음(lib/share/together.mjs): 글 규칙(NFC · 제어 · 양방향 제어 빼기 · 120자 · 가림) · 빈도(3초 1개 · 10분 40개 · 전체) ·
// 최근 50개만 · since 는 0 이상 정수 · import 경계(chat 은 redact 하나만, together 는 같은 폴더만 — 명령 · tmux · 기록 · fs 와 이어지지 않음)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanText, createChat, CHAT_LIMITS } from '../lib/share/chat.mjs';
import { createTogetherRoutes } from '../lib/share/together.mjs';

const SK = `${'sk-'}ant-api03-A1b2C3d4E5f6G7h8I9j0K1l2`;

test('글 정리: NFC · 제어 문자 · 줄바꿈 · 양방향 제어 · 폭 없는 문자 빼기 · 앞뒤 공백 · 120자 · 가림(키 · 홈 경로 · 이 Mac 이름)', () => {
  assert.equal(cleanText('ㅎㅏㄴ'.normalize('NFD')), 'ㅎㅏㄴ'.normalize('NFC'));
  assert.equal(cleanText('  안녕\n\t하세요\u0007  '), '안녕 하세요');
  assert.equal(cleanText('abc‮evil⁦x​z'), 'abc evil x z');
  assert.equal(cleanText('a'.repeat(120)).length, 120);
  for (const bad of ['', '   ', '\n‮', 'a'.repeat(121), 42, null, ['x']]) assert.equal(cleanText(bad), null, String(bad));
  assert.ok(!cleanText(`키 ${SK}`).includes('A1b2C3'));
  assert.ok(!cleanText('/Users/alice/work 보세요').includes('alice'));
  assert.ok(!cleanText('host-macbook 에서', ['host-macbook']).includes('host-macbook'));
});

test('채팅 빈도 · 보관: 한 사람 3초 1개 · 10분 40개 · 전체 10분 400개 · 최근 50개만 · since 는 0 이상 정수(그 밖은 처음부터) · 끄기 · 비우기', () => {
  let t = 0;
  const c = createChat({ now: () => t });
  assert.deepEqual(c.add('a', { name: 'A' }, '첫 글'), { n: 1 });
  assert.deepEqual(c.add('a', { name: 'A' }, '바로 또'), { busy: true });
  assert.deepEqual(c.add('b', { name: 'B' }, '다른 사람'), { n: 2 });
  assert.deepEqual(c.add('a', { name: 'A' }, ''), { bad: true });
  t += 3000;
  assert.deepEqual(c.add('a', { name: 'A' }, '3초 뒤'), { n: 3 });
  for (let i = 0; i < 40; i++) { t += 3000; c.add('a', { name: 'A' }, `${i}`); }
  assert.ok(c.since(0).filter((m) => m.who.name === 'A').length <= 41);
  t += 3000;
  assert.deepEqual(c.add('a', { name: 'A' }, '10분 40개 넘음'), { busy: true });
  for (let i = 0; i < 20; i++) c.add(`p${i}`, { name: `P${i}` }, `다른 사람 ${i}`); // 여러 사람으로 50개 넘기기
  assert.equal(c.since(0).length, CHAT_LIMITS.keep); // 최근 50개만
  assert.deepEqual(c.since(-1).length, CHAT_LIMITS.keep);
  assert.deepEqual(c.since(1.5).length, CHAT_LIMITS.keep); // 정수가 아니면 처음부터
  const last = c.since(0).at(-1).n;
  assert.deepEqual(c.since(last), []);
  const all = createChat({ now: () => t, limits: { ...CHAT_LIMITS, allTenMin: 2 } });
  assert.deepEqual([all.add('x', 'owner', '1').n, all.add('y', 'owner', '2').n, all.add('z', 'owner', '3').busy], [1, 2, true]); // 전체 상한
  c.clear();
  assert.deepEqual(c.since(0), []);
  assert.equal(typeof createTogetherRoutes, 'function');
});

test('경계: chat 은 가림(redact) 하나만, together 는 같은 폴더(pin · presence · chat)만 import — 글이 Claude · tmux · 명령 · 기록 · 파일에 닿을 길이 없다', () => {
  const imports = (f) => [...fs.readFileSync(new URL(`../lib/share/${f}`, import.meta.url), 'utf8').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports('chat.mjs'), ['./redact.mjs']);
  assert.deepEqual(imports('together.mjs'), ['./chat.mjs', './pin.mjs', './presence.mjs']);
  assert.deepEqual(imports('pin.mjs'), ['./chat.mjs', 'node:crypto']); // 닉네임도 채팅과 같은 「보이는 글자」 정리
  const code = (f) => fs.readFileSync(new URL(`../lib/share/${f}`, import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*')).join('\n'); // 주석은 빼고
  for (const f of ['chat.mjs', 'together.mjs', 'presence.mjs']) assert.doesNotMatch(code(f), /tmux|child_process|commands|history|require\(/);
});

test('보이지 않는 글자(보안 검토 L1): 한글 채움 · 소프트 하이픈 · 결합 그래핌 이음 · 태그 문자 · 변형 선택자 빼기 · 빼고 비면 거절 · 결합 문자는 한 글자에 2개까지 · 주인은 전체 상한에서 빠짐(L3)', () => {
  for (const blank of ['ㅤ', 'ᅟᅠ', '­', '͏', '\u{E0041}\u{E0042}', '️', '\u{E0100}', 'ㅤ ㅤ']) assert.equal(cleanText(blank), null, JSON.stringify(blank));
  assert.equal(cleanText('aㅤb­c'), 'a b c');
  assert.equal(cleanText(`e${'\u0301'.repeat(30)}`), `\u00E9${'\u0301'.repeat(2)}`); // NFC 로 é 가 된 뒤 결합 문자 2개까지
  let t = 0;
  const c = createChat({ now: () => t, limits: { ...CHAT_LIMITS, allTenMin: 1 } });
  assert.deepEqual(c.add('v', { name: 'A' }, '보는 사람 글'), { n: 1 });
  assert.deepEqual(c.add('w', { name: 'B' }, '전체 상한'), { busy: true });
  assert.deepEqual(c.add('owner', 'owner', '주인은 됨'), { n: 2 }); // 전체 상한에 안 걸림
});
