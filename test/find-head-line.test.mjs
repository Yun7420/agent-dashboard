// findHeadLine: 앞에서부터 덩어리로 이어 읽다 첫 맞는 줄에서 멈추기(덩어리보다 긴 줄 · 상한 · 끝 줄바꿈 없음)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findHeadLine } from '../lib/util.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const file = (text) => {
  const f = path.join(tmpDir('ad-head-'), 'a.jsonl');
  fs.writeFileSync(f, text);
  return f;
};
const hit = (l) => (l.startsWith('hit') ? l : null);

test('덩어리보다 긴 줄을 이어 붙여 본 뒤 다음 줄에서 찾는다', async () => {
  const f = file(`${'x'.repeat(10_000)}\nhit 1\nhit 2\n`);
  assert.deepEqual(await findHeadLine(f, hit, { chunk: 1024 }), { value: 'hit 1', capped: false });
  assert.deepEqual(await findHeadLine(f, (l) => (l.length > 5000 ? l.length : null), { chunk: 1024 }), { value: 10_000, capped: false });
});

test('상한까지 없으면 capped: true, 파일 끝이면 false · 끝 줄바꿈 없는 마지막 줄도 본다', async () => {
  const f = file(`${'x'.repeat(10_000)}\nhit\n`);
  assert.deepEqual(await findHeadLine(f, hit, { chunk: 1024, limit: 4096 }), { value: null, capped: true });
  assert.deepEqual(await findHeadLine(file('a\nb\n'), hit), { value: null, capped: false });
  assert.deepEqual(await findHeadLine(file('a\nhit end'), hit, { chunk: 2 }), { value: 'hit end', capped: false });
});
