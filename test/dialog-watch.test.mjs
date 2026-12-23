// lib/dialog-watch.mjs: 선택창 감시를 상태 조립 없이 바로 — 두 틱에 한 번 읽기, 화면을 못 읽은 건 엇갈림이 아님.
// buildState 를 거친 흐름은 test/state.test.mjs 에 있다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDialogWatch } from '../lib/dialog-watch.mjs';
import { MISMATCH_KO } from '../lib/dialog.mjs';
import { tr } from '../lib/i18n.mjs';
import { EN } from '../lib/i18n-en.mjs';

const fakeTmux = (screens) => ({ capture: async (t) => { if (screens[t] instanceof Error) throw screens[t]; return screens[t] ?? ''; } });

test('dialogPass: 첫 틱은 건너뛰고, 다음 틱에 선택창이면 대기 · 「선택 창」, 끝난(ended) · tmux 밖 세션은 보지 않는다', async () => {
  const screens = { '%1': '❯ 1. 예\n  2. 아니오\nEnter to confirm · Esc to cancel', '%2': '❯ 1. 예\n  2. 아니오\nEnter to confirm' };
  const w = createDialogWatch({ tmux: fakeTmux(screens) });
  const mk = () => [{ key: 'a', status: 'idle', tmux: { target: '%1' } }, { key: 'b', status: 'ended', tmux: { target: '%2' } }, { key: 'c', status: 'idle', tmux: null }];
  const s1 = mk();
  await w.dialogPass(s1);
  assert.deepEqual(s1.map((s) => s.status), ['idle', 'ended', 'idle']);
  const s2 = mk();
  await w.dialogPass(s2);
  assert.deepEqual(s2.map((s) => s.status), ['waiting', 'ended', 'idle']);
  assert.equal(s2[0].waitingFor, '선택 창');
});

test('엇갈림: 화면을 못 읽으면(capture 실패) 세지 않고, 승인 중인데 선택창이 없으면 두 번 연속일 때 한 번만 기록', async () => {
  const screens = { '%1': new Error('tmux 없음') };
  const logs = [];
  const w = createDialogWatch({ tmux: fakeTmux(screens), log: (...a) => logs.push(a) });
  const run = async () => { const s = [{ key: 'a', title: 'A', status: 'waiting', tmux: { target: '%1' } }]; await w.dialogPass(s); return s[0]; };
  for (let i = 0; i < 4; i++) await run();
  assert.equal(w.dialogIssues.size, 0);
  screens['%1'] = '> 입력 칸';
  await run();
  assert.equal(w.dialogIssues.size, 0);
  await run();
  assert.deepEqual([...w.dialogIssues.values()].map((x) => [x.key, x.kind]), [['a', 'official-only']]);
  const first = w.dialogIssues.get('a|official-only');
  await run();
  assert.equal(w.dialogIssues.size, 1);
  assert.equal(w.dialogIssues.get('a|official-only'), first); // 같은 종류는 한 번만(다시 적거나 로그를 또 찍지 않음)
  assert.equal(logs.length, 1);
  assert.match(logs[0][0], /^\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(logs[0][1], '[승인 감지] 공식 상태는 승인 필요인데 화면에서 선택창을 못 찾음 — A');
});

// 「[승인 감지]」 줄은 터미널 언어를 따른다(영어 설정에서 한국어로 나오던 것) — 첨부 정리 · 새 버전 줄과 같은 termLog 길
test('엇갈림 로그 줄: 기본은 termLog(터미널 언어), 영어 사전에 두 종류 모두 · 세션 이름 속 「: 」 · 「 — 」 에도 종류가 번역된다', () => {
  assert.match(fs.readFileSync(new URL('../lib/dialog-watch.mjs', import.meta.url), 'utf8'), /createDialogWatch\(\{ tmux, log = termLog \}\)/);
  for (const kind of Object.keys(MISMATCH_KO)) {
    for (const title of ['A', 'proj: fix — now', '승인 감지']) {
      const en = tr(`[승인 감지] ${MISMATCH_KO[kind]} — ${title}`, 'en');
      assert.ok(en.startsWith(`[Approval detection] ${EN[MISMATCH_KO[kind]]} — `), en);
      assert.doesNotMatch(en.split(' — ')[0], /[가-힣]/, en);
    }
  }
});

test('기록 보기(ctrl+o) 중인 승인 대기: 엇갈림으로 적지 않는다', async () => {
  const fs = await import('node:fs');
  const screens = { '%1': fs.readFileSync(new URL('./fixtures/dialog-2.1.323/transcript-view.txt', import.meta.url), 'utf8') };
  const w = createDialogWatch({ tmux: fakeTmux(screens) });
  const run = async () => { const s = [{ key: 'a', title: 'A', status: 'waiting', tmux: { target: '%1' } }]; await w.dialogPass(s); return s[0]; };
  await run(); // 첫 틱은 처음 보는 세션을 건너뛴다(두 틱에 한 번)
  for (let i = 0; i < 3; i++) await run();
  assert.equal(w.dialogIssues.size, 0);
});

test('엇갈림 기억: 해결돼도 세션이 떠 있는 동안 남고, 목록에서 사라진 세션의 기록 · 연속 횟수는 지운다', async () => {
  const screens = { '%1': '> 입력 칸' };
  const w = createDialogWatch({ tmux: fakeTmux(screens), log: () => {} });
  const run = async (status = 'waiting') => { const s = [{ key: 'a', title: 'A', status, tmux: { target: '%1' } }]; await w.dialogPass(s); return s[0]; };
  for (let i = 0; i < 3; i++) await run(); // 첫 틱은 건너뜀 → 두 번 연속 엇갈림
  assert.equal(w.dialogIssues.size, 1);
  screens['%1'] = '❯ 1. 예\n  2. 아니오\nEnter to confirm · Esc to cancel'; // 선택창이 보임 → 이제 맞음
  await run(); await run();
  assert.equal(w.dialogIssues.size, 1); // 기록(환경 점검)은 세션이 떠 있는 동안 남음
  await w.dialogPass([]); // 세션이 목록에서 사라짐
  assert.equal(w.dialogIssues.size, 0);
});

// 제보(2026-12-23): 새 세션이 폴더 신뢰 확인에서 멈췄는데 대시보드는 「대기 · 아직 답변이 없어요」만 보였다 — 공식 상태가 idle 이라 화면으로만 알 수 있다
test('2.1.356 폴더 신뢰 확인에서 멈춘 새 세션: 공식 상태가 idle 이어도 승인 필요(선택 창)로', async () => {
  const w = createDialogWatch({ tmux: fakeTmux({ '%1': fs.readFileSync(new URL('./fixtures/dialog-2.1.356/trust.txt', import.meta.url), 'utf8') }) });
  let s;
  for (let i = 0; i < 2; i++) await w.dialogPass(s = [{ key: 'a', status: 'idle', tmux: { target: '%1' } }]);
  assert.deepEqual([s[0].status, s[0].waitingFor], ['waiting', '선택 창']);
});
