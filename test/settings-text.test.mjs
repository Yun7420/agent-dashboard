// 설정 창 · 잠금 창 글자(점검 2026-12-04): 터미널 명령 agent-dashboard lock reset 은 어디서나 code 꼴(말풍선만 글자 그대로),
// 화면 전체가 낱말 단위 줄바꿈(「밝음」의 「음」 한 글자만 다음 줄로 가던 것)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('lock reset 안내: 잠그기 창은 <code>, 설정 · 비밀번호 창은 같은 「잊으셨나요?」 말풍선 · 명령(code)은 한 덩어리로 줄바꿈', () => {
  const html = read('public/index.html');
  assert.equal((html.match(/agent-dashboard lock reset/g) ?? []).length, 1);
  assert.match(html, /<code>agent-dashboard lock reset<\/code>/);
  assert.equal((html.match(/class="lock-forgot"/g) ?? []).length, 2);
  assert.match(html, /<details id="lock-some" hidden>[\s\S]*<ul id="lock-list"><\/ul><\/details><div class="row lock-foot"><button type="button" class="lock-forgot">[^<]*<\/button><span class="lock-btns"><button type="button" id="lock-all"/); // 목록 아래 한 줄 — 「모두 다시 잠그기」는 접혀 있어도
  assert.match(read('public/css/00-base.css'), /^code:not\(\.md code\) \{ display: inline-block; max-width: 100%; \}/m);
});

test('줄바꿈 규칙은 body 한 곳: 한국어는 낱말 단위, 긴 경로만 칸 끝에서', () => {
  assert.match(read('public/css/00-base.css'), /^body \{ word-break: keep-all; overflow-wrap: break-word; \}$/m);
  const css = fs.readdirSync(new URL('../public/css/', import.meta.url)).map((f) => read(`public/css/${f}`)).join('\n');
  assert.equal(css.match(/word-break: keep-all/g).length, 1);
});

test('단추 모양: 테두리 없는 ghost 는 아이콘 단추에만 — 글자 단추는 올리지 않아도 단추로 보이게(사용자 지적 2026-12-24)', () => {
  const files = ['index.html', ...fs.readdirSync(new URL('../public/js/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`)];
  const ghosts = files.flatMap((f) => read(`public/${f}`).match(/class="[^"]*\bghost\b[^"]*"/g) ?? []);
  assert.ok(ghosts.length > 10);
  assert.deepEqual(ghosts.filter((c) => !c.includes('icon-btn')), []);
});
