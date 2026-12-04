// 누르는 것 · 입력 한 높이(점검 2026-12-04 묶음 B): 넓은 화면 34(--ctl-h, 이미 가장 많던 값), 휴대폰(≤600) 40 — 머리 단추 · 창 단추 · 입력 칸 · select 가
// 같은 토큰을 쓴다. 높이가 정해진 창 글자 단추는 한 줄(nowrap) · 단추 줄은 가운데 맞춤(옆 글이 두 줄이면 단추가 57 · 102px 로 늘었다). 실측은 보고 표
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = (f) => fs.readFileSync(new URL(`../public/css/${f}`, import.meta.url), 'utf8');
const rule = (f, sel) => { const s = css(f); const i = s.indexOf(`${sel} {`); assert.ok(i >= 0, `${f} ${sel}`); return s.slice(i, s.indexOf('}', i)); };

test('토큰: 00-base --ctl-h 34 · 12-narrow(≤600) 40', () => {
  assert.match(css('00-base.css'), /--ctl-h: 34px;/);
  const narrow = css('12-narrow.css'), i = narrow.indexOf('@media (max-width: 600px)');
  assert.match(narrow.slice(i, narrow.indexOf('\n}', i)), /:root \{ --ctl-h: 40px; \}/);
});

test('같은 토큰을 쓰는 자리: 아이콘 단추 · 승인 대기 칩 · 새 작업 · 검색 칸 · 패널 모델 · 창 입력 · select · 글자 단추 · 날짜 · 잠금 칸', () => {
  for (const [f, sel] of [['05-approval.css', '.icon-btn'], ['04-drawer.css', '.icon-btn.sm'], ['01-header.css', '.appr-count'], ['01-header.css', '#new-session'], ['09-search.css', '.gs-field'], ['04-drawer.css', '#d-model'], ['06-dialog.css', 'dialog input'], ['10-day.css', '#day-date'], ['08-lock.css', '.lock-screen button.primary'], ['08-lock.css', '.lock-screen input, .lock-rm input']]) {
    assert.match(rule(f, sel), /height: var\(--ctl-h\)/, `${f} ${sel}`);
  }
  assert.match(rule('06-dialog.css', 'dialog select, dialog button:not(.link):not(.icon-btn)'), /height: var\(--ctl-h\); white-space: nowrap;/);
  assert.match(rule('06-dialog.css', 'dialog .row'), /flex-wrap: wrap;.*align-items: center;/);
});

test('오늘 한 일 카드: 휴대폰(≤600)에서만 이름 한 줄 → 폴더 · 시간 → 숫자 줄로 쌓기, 이름 단추는 왼쪽 정렬(어디서나)', () => {
  const narrow = css('12-narrow.css'), i = narrow.indexOf('@media (max-width: 600px)'), block = narrow.slice(i, narrow.indexOf('\n}', i));
  assert.match(block, /\.day-head \{ flex-wrap: wrap;/);
  assert.match(block, /\.day-head > \.link, \.day-head > b \{ flex-basis: 100%; \}/);
  assert.match(block, /\.day-head > \.grow \{ flex-basis: 100%; height: 0; \}/);
  assert.doesNotMatch(css('10-day.css'), /flex-wrap: wrap;[^}]*\.day-head|\.day-head \{[^}]*flex-wrap/); // 넓은 화면은 그대로 한 줄
  assert.match(rule('10-day.css', '.day-head .link'), /text-align: left;/);
});
