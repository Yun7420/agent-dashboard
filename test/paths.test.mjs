import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HOME, DATA_DIR, dirOf, isInside, isInsideReal, allInside, tildify, expandHome } from '../lib/paths.mjs';
import { relPath } from '../lib/approval.mjs';
import { tmpDir } from './_helpers/tmp.mjs';
import { request } from './_helpers/http.mjs';
import { ROOT, demoEnv, startServer } from './_helpers/server.mjs';

test('dirOf: 공백 · 한글 폴더도 실제 경로로(new URL().pathname 은 %20 · %ED… 로 남는다)', () => {
  const url = 'file:///Users/a%20b/%ED%95%9C%EA%B8%80/server.mjs';
  assert.equal(dirOf(url), '/Users/a b/한글');
  assert.notEqual(path.dirname(new URL(url).pathname), '/Users/a b/한글'); // 예전 방식은 틀린다
});

test('isInsideReal: 링크를 풀어 본다 — 안의 링크가 밖을 가리키면 밖, 안을 가리키면 안, 없는 경로는 밖, 부모가 링크여도 같게', () => {
  const T = tmpDir('ad-real-');
  const home = path.join(T, 'home'), out = path.join(T, 'out');
  fs.mkdirSync(path.join(home, 'proj'), { recursive: true });
  fs.mkdirSync(out);
  fs.symlinkSync(out, path.join(home, 'to-out'));
  fs.symlinkSync(path.join(home, 'proj'), path.join(home, 'to-proj'));
  fs.symlinkSync(home, path.join(T, 'home-link'));
  assert.equal(isInside(home, path.join(home, 'to-out')), true); // 글자로는 안
  assert.equal(isInsideReal(home, path.join(home, 'to-out')), false);
  assert.equal(isInsideReal(home, path.join(home, 'to-proj')), true);
  assert.equal(isInsideReal(home, path.join(home, 'proj')), true);
  assert.equal(isInsideReal(home, path.join(home, '없는-폴더')), false);
  assert.equal(isInsideReal(path.join(T, 'home-link'), path.join(home, 'proj')), true); // 홈 자체가 링크
  assert.equal(isInsideReal(home, path.join(T, 'home-link', 'proj')), true);
});

test('isInside: 자기 자신 · 아래는 안, 옆 폴더 · 부모 · .. 로 빠져나간 것은 밖', () => {
  const up = path.join(DATA_DIR, 'uploads');
  assert.equal(isInside(up, up), true);
  assert.equal(isInside(up, path.join(up, '2026-11-13', 'a.png')), true);
  assert.equal(isInside(up, `${up}-x/a.png`), false);
  assert.equal(isInside(up, DATA_DIR), false);
  assert.equal(isInside(up, path.join(up, '..', 'notify.json')), false);
  assert.equal(isInside(up, path.join(up, 'a', '..', '..', 'uploads', 'b')), true); // 돌아 들어와도 결국 안이면 안
  assert.equal(isInside('/Users/me', '/Users/me-other/p'), false);
  assert.equal(isInside('/Users/me', '/Users/me/p'), true);
  assert.equal(isInside('/', '/etc'), true);
});

test('allInside: 첨부 경로 — uploads-x · 배열 아님 · 없는 파일 · 밖을 가리키는 링크는 거절', () => {
  const T = tmpDir('ad-up-');
  const up = path.join(T, 'uploads'), d = path.join(up, 'd');
  fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(`${up}-x`);
  for (const f of [path.join(d, 'a.png'), path.join(d, 'b.txt'), `${up}-x/b.png`, path.join(T, 'secret.txt')]) fs.writeFileSync(f, 'x');
  fs.symlinkSync(path.join(T, 'secret.txt'), path.join(d, 'out.txt'));
  fs.symlinkSync(path.join(d, 'a.png'), path.join(d, 'in.png'));
  assert.equal(allInside(up, [path.join(d, 'a.png'), path.join(d, 'b.txt')]), true);
  assert.equal(allInside(up, [path.join(d, 'a.png'), `${up}-x/b.png`]), false);
  assert.equal(allInside(up, [path.join(d, '없는.png')]), false);
  assert.equal(allInside(up, [path.join(d, 'out.txt')]), false); // 글자로는 uploads 안, 링크를 풀면 밖
  assert.equal(allInside(up, [path.join(d, 'in.png')]), true);
  assert.equal(allInside(up, path.join(d, 'a.png')), false); // 문자열 하나
  assert.equal(allInside(up, 5), false);
  assert.equal(allInside(up, []), true);
});

test('tildify · relPath: 홈 아래만 ~ 로, 옆 폴더와 「..foo」 파일 이름은 그대로', () => {
  assert.equal(tildify(path.join(HOME, 'p')), '~/p');
  assert.equal(tildify(HOME), '~');
  assert.equal(tildify(`${HOME}-other/p`), `${HOME}-other/p`);
  assert.deepEqual(relPath('/p/app/..foo', '/p/app'), { path: '..foo', outside: false });
});

// 저장소를 공백 · 한글이 들어간 임시 폴더에 복사해 데모로 띄우고 화면 파일이 열리는지(예전엔 404)
test('공백 · 한글 폴더에서 띄워도 화면 파일이 열린다', async () => {
  const base = tmpDir('ad paths '); // 이름에 공백이 들어간 임시 폴더(tmpDir 이 프로세스 끝에 지움)
  const dir = path.join(base, '대시 보드');
  const home = path.join(base, 'home'); // 데모도 demo-token 을 만들어서 실제 홈 대신
  fs.mkdirSync(dir);
  fs.mkdirSync(home);
  for (const x of ['server.mjs', 'package.json', 'lib', 'adapters', 'public', 'bin']) fs.cpSync(path.join(ROOT, x), path.join(dir, x), { recursive: true });
  const PORT = 4698;
  const get = async (p) => (await request(PORT, p, { statusOnly: true })).status;
  const srv = await startServer({ cwd: dir, env: demoEnv({ home, port: PORT }), name: '복사본 데모 서버', ready: async () => (await get('/')) === 200 });
  try {
    assert.equal(await get('/js/01-core.js'), 200);
    assert.ok(!fs.existsSync(path.join(dir, '.dashboard-token'))); // 토큰은 이제 저장소 폴더가 아니라 ~/.agent-dashboard(데모는 demo-token)
    assert.ok(fs.existsSync(path.join(home, '.agent-dashboard', 'demo-token')));
  } finally {
    await srv.stop(); // 이 테스트가 띄운 서버만, 끝날 때까지 기다린다
  }
});

test('expandHome: 맨 앞 ~ 혼자 · ~/… 만 홈으로, ~user · 가운데 ~ · 빈 값은 그대로(환경 변수 · 설정 목록 · 새 세션 폴더가 같이 씀)', () => {
  assert.equal(expandHome('~'), HOME);
  assert.equal(expandHome('~/p/q'), `${HOME}/p/q`);
  assert.equal(expandHome('~/p', '/h'), '/h/p');
  assert.equal(expandHome('~other/p'), '~other/p');
  assert.equal(expandHome('/a/~/b'), '/a/~/b');
  assert.equal(expandHome(''), '');
});
