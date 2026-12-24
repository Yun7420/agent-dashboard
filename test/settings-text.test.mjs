// 설정 창 · 잠금 창 글자(점검 2026-12-04): 터미널 명령 agent-dashboard lock reset 은 어디서나 code 꼴(비밀번호 창의 말풍선만 글자 그대로),
// 화면 전체가 낱말 단위 줄바꿈(「밝음」의 「음」 한 글자만 다음 줄로 가던 것)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('lock reset 명령이 나오는 index.html 두 곳 모두 <code> 로 감쌈 · 그 code 는 같은 글꼴 규칙', () => {
  const html = read('public/index.html');
  assert.equal((html.match(/agent-dashboard lock reset/g) ?? []).length, 2);
  assert.equal((html.match(/<code>agent-dashboard lock reset<\/code>/g) ?? []).length, 2);
  assert.match(read('public/css/08-lock.css'), /:is\(\.lock-list small, #lock-first\) code \{ font: [^;]+ var\(--mono\)/);
});

test('줄바꿈 규칙은 body 한 곳: 한국어는 낱말 단위, 긴 경로만 칸 끝에서', () => {
  assert.match(read('public/css/00-base.css'), /^body \{ word-break: keep-all; overflow-wrap: break-word; \}$/m);
  const css = fs.readdirSync(new URL('../public/css/', import.meta.url)).map((f) => read(`public/css/${f}`)).join('\n');
  assert.equal(css.match(/word-break: keep-all/g).length, 1);
});
