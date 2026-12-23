// 저장소에 넣은 남의 배포 파일(public/vendor)은 적어 둔 해시 그대로 — 모르는 사이에 바뀌거나 늘지 않게
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

test('public/vendor: xterm 하나 · 파일마다 README 에 적은 sha256 과 같다 · npm 의존성은 그대로 0', () => {
  assert.deepEqual(fs.readdirSync('public/vendor'), ['xterm']);
  const dir = 'public/vendor/xterm';
  const want = Object.fromEntries([...fs.readFileSync(`${dir}/README.md`, 'utf8').matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map(([, h, f]) => [f, h]));
  assert.deepEqual(fs.readdirSync(dir).sort(), [...Object.keys(want), 'README.md'].sort());
  for (const [f, h] of Object.entries(want)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(`${dir}/${f}`)).digest('hex'), h, f);
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.deepEqual([pkg.dependencies, pkg.devDependencies], [undefined, undefined]);
});
