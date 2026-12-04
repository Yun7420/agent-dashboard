// 모양은 css 에서 · 같은 값은 토큰으로(점검 2026-12-04): index.html 인라인 style 0, 모서리 12px 는 --radius 로(00-base 정의 한 곳만)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dir = new URL('../public/css/', import.meta.url);

test('index.html 에 인라인 style 없음(모양은 그 구역 css)', () => {
  assert.equal((fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').match(/\sstyle="/g) ?? []).length, 0);
});

test('border-radius: 12px 는 --radius 토큰으로 — css 어디에도 12px 모서리 글자가 없음', () => {
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.css'))) assert.doesNotMatch(fs.readFileSync(new URL(f, dir), 'utf8'), /border-radius: 12px/, f);
  assert.match(fs.readFileSync(new URL('00-base.css', dir), 'utf8'), /--radius: 12px;/);
});
