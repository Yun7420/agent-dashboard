import { test } from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { hasDialog, inputReady, detectDialog, dialogMismatch } from '../lib/dialog.mjs';
const PANE = `⏺ Bash(npm test -- filter)
  ⎿  Running…

──────────────────────────────────────────────────────────────
 Bash command

   npm test -- filter
   Run filter component tests

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for npm test commands in this project
   3. No, and tell Claude what to do differently (esc)
`;

const approval = `${PANE}
 Esc to cancel · Tab to amend`;

test('승인 창: 맨 아래 안내 문구가 있으면 선택창으로 본다', () => {
  assert.equal(hasDialog(approval), true);
});

test('대화 내용에 같은 문구가 섞여 있어도, 맨 아래가 아니면 선택창이 아니다', () => {
  const chat = ['Esc to cancel 이라는 문구는 선택창 하단에 나와요', ...Array.from({ length: 15 }, (_, i) => `작업 로그 ${i}`), '> '].join('\n');
  assert.equal(hasDialog(chat), false);
});

test('줄 맨 앞이 아니면(문장 중간) 선택창으로 보지 않는다', () => {
  assert.equal(hasDialog('설명: 창을 닫으려면 Esc to cancel 을 누르세요'), false);
});

test('빈 화면 · 없는 값은 선택창이 아니다', () => {
  assert.equal(hasDialog(''), false);
  assert.equal(hasDialog(undefined), false);
});

test('미리보기 상자가 붙은 선택창을 알아본다', () => {
  const screen = [' ❯ 1. 버튼 A      │ 미리보기', '   2. 버튼 B      │', ' Enter to select'].join('\n');
  assert.equal(hasDialog(screen), true);
});

test('어느 신호로 잡았는지 돌려준다: 안내 문구가 있으면 hint', () => {
  assert.deepEqual(detectDialog(approval), { dialog: true, by: 'hint', hint: true, options: true, transcript: false, known: false });
});

test('안내 문구가 다른 말로 바뀌어도 커서 있는 번호 선택지로 잡는다', () => {
  const changed = `${PANE}\n Press Return to choose · Escape to dismiss`;
  assert.equal(hasDialog(changed), true);
  assert.deepEqual(detectDialog(changed), { dialog: true, by: 'options', hint: false, options: true, transcript: false, known: false });
});

test('대화 속 번호 목록은 선택창이 아니다: 커서가 없거나, 맨 아래가 아니거나, 하나뿐이면', () => {
  // 커서 없는 번호 목록
  assert.equal(hasDialog('다음 순서로 할게요:\n1. 테스트\n2. 커밋\n3. 푸시\n> '), false);
  // 커서 있는 선택지가 위로 밀려 맨 아래 10줄 밖
  const old = [' ❯ 1. Yes', '   2. No', ...Array.from({ length: 12 }, (_, i) => `로그 ${i}`)].join('\n');
  assert.equal(hasDialog(old), false);
  // 커서는 있지만 번호가 하나뿐 · 번호가 이어지지 않음
  assert.equal(hasDialog(' ❯ 1. 하나뿐'), false);
  assert.equal(hasDialog(' ❯ 1. 처음\n   3. 건너뜀'), false);
});

test('엇갈림 판별: 공식 상태만 승인 필요 / 선택지만 있고 문구 없음 / 맞으면 null', () => {
  assert.equal(dialogMismatch({ official: true, hint: false, options: false }), 'official-only');
  assert.equal(dialogMismatch({ official: false, hint: false, options: true }), 'options-only');
  assert.equal(dialogMismatch({ official: true, hint: false, options: true }), 'options-only');
  assert.equal(dialogMismatch({ official: true, hint: true, options: true }), null);
  assert.equal(dialogMismatch({ official: false, hint: false, options: false }), null);
  assert.equal(dialogMismatch({ official: false, hint: true, options: false }), null); // 번호 없는 확인 창(입력 칸 등)은 정상
});

// 쉬는 세션: 답변 끝에 선택창 문구 · 커서 있는 번호 목록이 있어도, 그 아래 입력칸(가로줄 + 「> 」)이 있으면 선택창이 아니다(2026-11-17 점검 B4)
const idle = (reply) => [...reply, '', '─'.repeat(60), '> ', '─'.repeat(60), '  ? for shortcuts'].join('\n');
test('답변 끝의 「Enter to …」 · 「❯ 1. 2.」 는 입력칸 위라서 선택창이 아니다 — 입력칸이 없는 진짜 선택창은 그대로', () => {
  assert.deepEqual(detectDialog(idle(['⏺ 정리했어요.', '  Enter to continue reading'])), { dialog: false, by: null, hint: false, options: false, transcript: false, known: false });
  assert.equal(hasDialog(idle(['⏺ 고를 것:', ' ❯ 1. foo', '   2. bar'])), false);
  assert.equal(hasDialog(idle(['Esc to cancel'])), false);
  assert.equal(hasDialog(`${idle(['이전 답변'])}\n${PANE}\n Esc to cancel · Tab to amend`), true); // 입력칸 아래에 뜬 선택창
  assert.equal(hasDialog(['╭' + '─'.repeat(40) + '╮', '│ > 입력 중인 글', '╰' + '─'.repeat(40) + '╯', '  Enter to continue'].join('\n')), true); // 입력칸 아래의 안내는 선택창 쪽
  assert.equal(hasDialog(approval), true);
});

// 아주 긴 한 줄(capture-pane -J 로 이어 붙은 줄)도 금방 — 줄마다 앞 500자만 본다(점검 B7, 예전 5만 칸 1.5초)
test('긴 줄: 공백 5만 칸 · 「1.」 뒤 긴 줄도 감지가 금방 끝난다', () => {
  const t0 = performance.now();
  for (const line of [' '.repeat(50_000) + 'x', '❯ 1. a' + ' '.repeat(50_000) + 'x', '│'.repeat(50_000)]) {
    detectDialog(`${line}\n${line}`);
  }
  assert.ok(performance.now() - t0 < 100, `${Math.round(performance.now() - t0)}ms`);
});

// 새 세션 첫 프롬프트를 붙여 넣어도 되는 때(lib/spawn.mjs): 입력칸이 보이고 선택창이 없을 때만
test('inputReady: 입력칸(가로줄 + 「❯ 」)만 참 — 뜨는 중 · 폴더 신뢰 확인(번호 없는 ❯) · 승인 창 · 대화 속 「> 」는 거짓', () => {
  const RULE = '─'.repeat(40);
  assert.equal(inputReady(`✻ Welcome\n\n${RULE}\n❯ \n${RULE}\n  ? for shortcuts`), true);
  assert.equal(inputReady(`답변\n${RULE}\n> \n${RULE}`), true);
  assert.equal(inputReady('✻ Welcome to Claude Code'), false);
  assert.equal(inputReady(' Is this a project you trust?\n ❯ No, exit\n   Yes, I trust this folder\n Enter to confirm · Esc to cancel'), false);
  assert.equal(inputReady(` Do you want to proceed?\n ❯ 1. Yes\n   2. No\n Esc to cancel`), false);
  assert.equal(inputReady('> 인용문\n> 둘째 줄'), false);
  assert.equal(inputReady(`${RULE}\n❯ \n${RULE}\n ❯ 1. Yes\n   2. No\n Esc to cancel`), false); // 입력칸 아래에 선택창이 붙어 떠도 넣지 않는다 // 가로줄 없는 「> 」는 입력칸이 아님
});

// 창 오른쪽 테두리: Claude Code 가 모든 줄 끝에 「   │」를 그린 화면(2026-12-07 실제 질문 창과 같은 모양 · 글만 바꿈 — test/fixtures/ask/e-border-*).
// 줄 끝을 \s*$ 로 보던 탭 줄 · 넘어가기 줄을 못 알아봐 창을 놓칠 수 있었다
test('테두리(│) 붙은 질문 창도 안내 문구 · 선택지로 그대로 알아본다', () => {
  for (const n of ['e-border-q1', 'e-border-multi']) {
    const d = detectDialog(fs.readFileSync(new URL(`./fixtures/ask/${n}.txt`, import.meta.url), 'utf8'));
    assert.deepEqual(d, { dialog: true, by: 'hint', hint: true, options: true, transcript: false, known: false }, n);
  }
  // 웹 가져오기처럼 안내 문구가 원래 없는 창도 테두리가 붙으면 그대로 「아는 창」
  assert.equal(detectDialog(`${'Do you want to allow Claude to fetch this content?'.padEnd(110)}│\n${'❯ 1. Yes'.padEnd(110)}│\n${'  2. No'.padEnd(110)}│`).known, true);
});

// Claude Code 2.1.323 실측(시험 tmux · haiku, 2026-11-25 — test/fixtures/dialog-2.1.323, 경로만 /Users/me 로 바꿈)
// 실제 로그의 「공식 상태는 승인 필요인데 화면에서 선택창을 못 찾음」 재현: 승인 창이 떠 있을 때 터미널에서 ctrl+o(기록 자세히 보기)를 누르면
// 선택창이 화면에서 빠지고 맨 아래에 「dialog waiting · Showing detailed transcript」만 남는다 — 공식 상태는 계속 waiting
const fx = (n) => fs.readFileSync(new URL(`./fixtures/dialog-2.1.323/${n}.txt`, import.meta.url), 'utf8');
test('2.1.323 기록 보기(ctrl+o) 중의 승인 대기: 화면엔 선택창이 없지만 transcript 로 알아보고 엇갈림으로 세지 않는다', () => {
  const d = detectDialog(fx('transcript-view'));
  assert.deepEqual([d.dialog, d.transcript], [false, true]);
  assert.equal(dialogMismatch({ official: true, ...d }), null);
  assert.equal(dialogMismatch({ official: true, ...d, transcript: false }), 'official-only'); // 기록 보기가 아니면 여전히 경고
  // 같은 글자가 대화 속(맨 아래 10줄 밖)에 있으면 기록 보기가 아니다
  const quoted = `⏺ 터미널에 「Showing detailed transcript · ctrl+o to toggle」 이 보였어요\n${'  줄\n'.repeat(12)}`;
  assert.equal(detectDialog(quoted).transcript, false);
  assert.equal(detectDialog(fx('webfetch')).transcript, false);
});
test('2.1.323 웹 가져오기 · 계획 끝 승인 창: 안내 문구 없이 번호 선택지로 잡고, 원래 그런 아는 창이라 options-only 경고를 내지 않는다', () => {
  for (const n of ['webfetch', 'plan-exit']) {
    const d = detectDialog(fx(n));
    assert.deepEqual([d.dialog, d.by, d.hint, d.known], [true, 'options', false, true], n);
    assert.equal(dialogMismatch({ official: true, ...d }), null, n);
  }
  // 모르는 창(문구가 바뀐 낌새)은 여전히 options-only — 아는 창의 질문 줄이 달라진 경우 · 안내 문구가 빠진 승인 창
  const changed = fx('webfetch').replace('Do you want to allow Claude to fetch this content?', 'Allow fetching this page?');
  assert.equal(dialogMismatch({ official: true, ...detectDialog(changed) }), 'options-only');
  const noHint = fs.readFileSync(new URL('./fixtures/approve-2.1.323.txt', import.meta.url), 'utf8').replace(/^.*Esc to cancel.*$/m, '');
  assert.equal(dialogMismatch({ official: true, ...detectDialog(noHint) }), 'options-only');
});

// Claude Code 2.1.356 실측(시험 tmux · haiku, 2026-12-23 — test/fixtures/dialog-2.1.356, 경로만 /Users/me 로 바꿈): 안내 문구가 소문자가 되고
// 「esc to cancel」이 줄 끝으로 감 · 폴더 신뢰 확인은 번호가 없어짐 · 질문 창의 탭 줄 · 글 칸 이름이 바뀜
const f356 = (n) => fs.readFileSync(new URL(`./fixtures/dialog-2.1.356/${n}.txt`, import.meta.url), 'utf8');
test('2.1.356 선택창: 신뢰 · 명령 · 수정 · 쓰기 · 웹 · 질문 · 계획 창을 모두 안내 문구로 알아보고 엇갈림이 없다', () => {
  for (const n of ['trust', 'trust-yes', 'bash', 'edit', 'write', 'webfetch', 'exit', 'plan', 'plan-typing', 'ask', 'ask-typed', 'ask-typing', 'ask-multi-typed', 'ask-multi-typed-up', 'ask-multi', 'ask-q2', 'ask-review', 'ask-multi1', 'ask-multi1-right']) {
    const d = detectDialog(f356(n));
    assert.deepEqual([d.dialog, d.by, dialogMismatch({ official: true, ...d })], [true, 'hint', null], n);
  }
  assert.deepEqual([detectDialog(f356('transcript')).dialog, detectDialog(f356('transcript')).transcript], [false, true]);
  // 대화 속 같은 글자: 뒤에 다른 줄이 있거나 입력칸이 살아 있으면 선택창이 아니다
  const LINE = '─'.repeat(40);
  const quoted = f356('trust').trimEnd();
  assert.equal(detectDialog(`${quoted}\n\n⏺ 위 창에서 고르면 돼요`).dialog, false);
  assert.equal(detectDialog(`${quoted}\n${LINE}\n❯ \n${LINE}\n  ? for shortcuts`).dialog, false);
});
