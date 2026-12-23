// 코드 규칙 중 기계로 확인할 수 있는 것(docs/CONVENTIONS.md 「기계로 지키는 규칙」).
// 지금 남아 있는 위반은 아래 허용 목록에 적어 두고 「줄어들기만」 한다:
//   새 위반이 생기면 실패 · 고쳐서 사라졌는데 목록에 남아 있어도 실패(목록에서 지워 달라는 뜻)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backRefs } from './_helpers/front-deps.mjs';
import { tmpDir } from './_helpers/tmp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const list = (dir, re) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => re.test(f)).sort().map((f) => `${dir}/${f}`);
// 아래 폴더까지(adapters/claude/ 처럼 어댑터 조각을 담는 폴더)
const listDeep = (dir, re) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? listDeep(`${dir}/${e.name}`, re) : re.test(e.name) ? [`${dir}/${e.name}`] : [])).sort();
const SERVER = ['server.mjs', ...listDeep('lib', /\.mjs$/), ...listDeep('adapters', /\.mjs$/), ...list('bin', /\.mjs$/)];
const FRONT = list('public/js', /^\d\d-.*\.js$/);
const STYLES = list('public/css', /^\d\d-.*\.css$/);

// 허용 목록과 실제를 견준다: 새로 생긴 것 · 이미 사라진 것을 따로 보여 준다
function sameAsAllowed(found, allowed, what) {
  const extra = found.filter((x) => !allowed.includes(x));
  const gone = allowed.filter((x) => !found.includes(x));
  assert.deepEqual(extra, [], `새 ${what}: 고치거나(docs/CONVENTIONS.md) 꼭 필요하면 허용 목록에`);
  assert.deepEqual(gone, [], `고쳐진 ${what}: 허용 목록에서 지워 주세요`);
}

// ---------- 화면 번호 순서: 뒤 파일이 앞 파일을 부른다 ----------
// let · const 는 예외 없음 — 선언한 줄이 실행되기 전에 쓰면 ReferenceError(TDZ)라, 여러 파일이 쓰는 상태는 01-core.js 에 둔다.
// function 은 끌어올려져(hoisting) 불러오기가 끝난 뒤 부르면 안전하다. 서로 부르는 파일(고리)이라 번호를 어떻게 바꿔도
// 한쪽은 앞→뒤가 되는 것만, 어느 고리인지 이유를 붙여 허용한다(줄어들기만)
const CYCLE_CALLS = {
  // 「되돌아오는 길」: 뒤 파일이 이 앞 파일을 다시 부르는 곳(그래서 번호를 바꿔도 풀리지 않음)
  '04-list.js → select': '목록 ↔ 서랍 고르기 — 06 이 04 renderList 를 부름',
  '06-history.js → setTab': '서랍 고르기 ↔ 지금 탭 — 08 이 06 askBubble 을 부름',
  '06-history.js → renderNow': '서랍 고르기 ↔ 지금 탭 — 08 이 06 askBubble 을 부름',
  '06-history.js → useDraft': '서랍 고르기 → 입력 칸 — 고리는 풀림(09 → 08 renderBusy 없앰, 2026-11-24). 09 를 06 앞으로 옮기면 지울 수 있다',
  '06-history.js → updateSendState': '서랍 고르기 → 입력 칸 — 고리는 풀림(09 → 08 renderBusy 없앰, 2026-11-24). 09 를 06 앞으로 옮기면 지울 수 있다',
  '06-history.js → renderHistory': '서랍 고르기 ↔ 기록 패널 — 12 가 06 select · loadHistory 를 부름',
  '08-now.js → renderHistory': '지금 탭 → 기록 패널 → 서랍 고르기 → 지금 탭 — 12 가 06 select, 06 이 08 setTab 을 부름',
};

test('화면 번호 순서: 앞 번호 파일이 뒤 번호 파일의 let · const 를 쓰는 곳은 0(예외 없음)', () => {
  const found = backRefs(path.join(ROOT, 'public', 'js')).filter((r) => r.kind !== 'function').map((r) => `${r.from} → ${r.name}(${r.to} 의 ${r.kind})`);
  assert.deepEqual(found, [], '여러 파일이 같이 쓰는 상태는 01-core.js 로 옮겨 주세요');
});

test('화면 번호 순서: 앞 번호 파일이 뒤 번호 파일의 function 을 부르는 곳은 서로 부르는 고리만(허용 목록, 줄어들기만)', () => {
  const found = backRefs(path.join(ROOT, 'public', 'js')).filter((r) => r.kind === 'function').map((r) => `${r.from} → ${r.name}`);
  sameAsAllowed(found, Object.keys(CYCLE_CALLS), '앞 번호 → 뒤 번호 function 부르기');
});

test('화면 불러오기: index.html 의 <script> 는 public/js 의 NN-*.js 전부를 번호 순서대로', () => {
  const tags = [...read('public/index.html').matchAll(/<script src="\/js\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(tags, FRONT.map((f) => path.basename(f)));
});

test('화면 모양 불러오기: index.html 의 <link> 는 public/css 의 NN-*.css 전부를 번호 순서대로, 번호 없는 css 는 없다', () => {
  const tags = [...read('public/index.html').matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(tags, STYLES.map((f) => `/${f.replace(/^public\//, '')}`));
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'public/css')).filter((f) => f.endsWith('.css')).sort(), STYLES.map((f) => path.basename(f)));
  assert.equal(fs.existsSync(path.join(ROOT, 'public/style.css')), false); // 예전 한 파일이 남아 있으면 어느 쪽을 고쳐야 할지 헷갈린다
});

// 덮어쓰기 순서: 좁은 창 · 동작 줄이기(@media)는 모든 구역의 기본 규칙을 덮으므로 맨 뒤 파일 하나에만 — 다른 파일에 두면 그 뒤 파일의 기본 규칙이 거꾸로 덮을 수 있다
test('화면 모양: @media 는 마지막 번호 css 에만', () => {
  const bad = STYLES.slice(0, -1).filter((f) => /@media\b/.test(read(f).replace(/\/\*[\s\S]*?\*\//g, '')));
  assert.deepEqual(bad, []);
});

// 색은 00-base.css 의 토큰만: 구역 파일에 색을 직접 쓰면 밝은 판 · 어두운 판을 바꿀 때 그 자리만 남는다(투명도는 color-mix 로)
test('화면 모양: 색은 토큰만 — 00-base.css 밖의 css 에 #hex · rgb() · rgba() 없음', () => {
  const bad = [];
  for (const f of STYLES.slice(1)) {
    read(f).replace(/\/\*[\s\S]*?\*\//g, '').split('\n').forEach((line, i) => {
      if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], '00-base.css 의 토큰(var(--…))을 쓰고, 새 색이 필요하면 00-base.css 에 토큰을 더해 주세요');
});

// 겹침 층도 00-base.css 의 토큰만: 숫자를 구역마다 따로 쓰면 머리 팝업이 패널 밑에 묻히는 일이 다시 생긴다(머리 층 --z-head)
test('화면 모양: z-index 는 토큰만 — 00-base.css 밖의 css 에 z-index 숫자 없음', () => {
  const bad = [];
  for (const f of STYLES.slice(1)) {
    read(f).replace(/\/\*[\s\S]*?\*\//g, '').split('\n').forEach((line, i) => {
      if (/z-index:(?!\s*var\(--z-)/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, [], '00-base.css 의 --z-* 토큰을 쓰고, 새 층이 필요하면 00-base.css 에 더해 주세요');
});

// 화면 글자는 영어로 쓰고 한국어 판은 사전(00-dict-*.js)에만 — 한글을 직접 쓰면 영어 화면에 한국어가 섞인다(주석은 상관없음)
test('화면 언어: 사전(00-dict-*.js) 밖의 화면 js · index.html 에 한글을 직접 쓰지 않는다(주석 제외)', () => {
  const bad = [];
  const strip = { js: (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''), html: (s) => s.replace(/<!--[\s\S]*?-->/g, '') };
  for (const f of [...FRONT.filter((x) => !/\/00-dict-/.test(x)), 'public/index.html']) {
    strip[f.endsWith('.html') ? 'html' : 'js'](read(f)).split('\n').forEach((l, i) => { if (/[\uAC00-\uD7A3\u3131-\u318E]/.test(l)) bad.push(`${f}: ${l.trim().slice(0, 60)}`); });
  }
  assert.deepEqual(bad, [], '글자는 영어로 쓰고 t(\'…\') + 00-dict-*.js 에 한국어를 넣어 주세요');
});

test('화면 번호 순서 검사기: 주석 · 글자 · 객체 키 · 지역 이름에 속지 않고, 진짜 부르기는 잡는다', async () => {
  const dir = tmpDir('ad-conv-');
  fs.writeFileSync(path.join(dir, '01-a.js'), [
    '// later() 는 주석', "const s = 'later()';", 'const o = { later: 1 };', 'function f(later) { return later; }',
    'const re = /later/;', 'const t = `${o.later} later`;', 'function g() { return later2(); }',
  ].join('\n'));
  fs.writeFileSync(path.join(dir, '02-b.js'), 'function later() {}\nfunction later2() {}\n');
  assert.deepEqual(backRefs(dir).map((r) => r.name), ['later2']);
});

// ---------- 파일 크기 ----------
// 서버 쪽(.mjs) 300줄 · 화면 js · css 200줄을 넘으면 나누기를 검토한다. 이미 넘은 파일은 지금 줄 수를 상한으로(늘지 않게)
const LINES = { server: 300, front: 200, css: 200 };
// server.mjs 는 648줄에서 lib 로 나누며 줄여 2026-11-18 300줄로 들어와 목록에서 뺐다(보안 고침 · 로그인 안내)
const OVER = {};

test('파일 크기: 서버 쪽 300줄 · 화면 js · css 200줄 이하, 이미 넘은 파일은 지금보다 늘지 않는다', () => {
  const lines = (rel) => read(rel).split('\n').length - (read(rel).endsWith('\n') ? 1 : 0);
  const over = [];
  for (const f of SERVER) if (lines(f) > LINES.server) over.push(f);
  for (const f of FRONT) if (lines(f) > LINES.front) over.push(f);
  for (const f of STYLES) if (lines(f) > LINES.css) over.push(f);
  sameAsAllowed(over, Object.keys(OVER), '크기 상한을 넘은 파일');
  for (const [f, max] of Object.entries(OVER)) assert.ok(lines(f) <= max, `${f}: ${lines(f)}줄 — 허용 목록의 ${max}줄보다 늘었어요(나누거나 줄여 주세요)`);
});

// ---------- 모듈 경계 ----------
// lib 는 서버 · 어댑터 · bin 을 모른다. 어댑터는 lib 만 쓴다. 화면은 서버 파일을 불러올 수 없다(브라우저)
test('모듈 경계: lib → lib 만, adapters → lib · adapters 만, 어댑터 조각은 그 입구만, 아무도 public · test 를 import 하지 않는다', () => {
  const bad = [];
  for (const f of SERVER) {
    for (const m of read(f).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s*)['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]));
      const area = target.includes('/') ? target.split('/')[0] : 'server.mjs';
      const from = f.includes('/') ? f.split('/')[0] : 'server.mjs';
      const ok = {
        lib: ['lib'],
        adapters: ['lib', 'adapters'],
        bin: ['lib', 'bin', 'server.mjs'],
        'server.mjs': ['lib', 'adapters'],
      }[from];
      if (!ok.includes(area)) bad.push(`${f} → ${target}`);
      // 어댑터 조각(adapters/<id>/…)은 그 어댑터 입구(adapters/<id>.mjs)와 같은 폴더 조각만 부른다 — 「어댑터 = 입구 파일 하나」
      const piece = target.match(/^adapters\/([^/]+)\//)?.[1];
      if (piece && f !== `adapters/${piece}.mjs` && !f.startsWith(`adapters/${piece}/`)) bad.push(`${f} → ${target}(어댑터 조각은 입구만 부름)`);
    }
  }
  assert.deepEqual(bad, []);
});

// ---------- 서버 입구는 하나 ----------
// 보안 검사(Host · Origin · 토큰)는 server.mjs 의 handle 한곳에 있다. 다른 파일이 서버를 열면 그 검사를 거치지 않는 입구가 생긴다
test('서버 입구: createServer · listen 은 server.mjs 에만', () => {
  const bad = [];
  for (const f of SERVER) {
    if (f === 'server.mjs') continue;
    const src = read(f).replace(/\/\/.*$/gm, '');
    if (/\bcreateServer\s*\(|\.listen\s*\(/.test(src)) bad.push(f);
  }
  assert.deepEqual(bad, []);
});

// ---------- 외부 명령: 셸을 거치지 않는다 ----------
test('외부 명령: child_process 는 execFile · spawn(+Sync) 만, shell 옵션 없음', () => {
  const bad = [];
  for (const f of SERVER) {
    const src = read(f);
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](?:node:)?child_process['"]/g)) {
      for (const name of m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
        if (!['execFile', 'execFileSync', 'spawn', 'spawnSync'].includes(name)) bad.push(`${f}: ${name}`);
      }
    }
    if (/\bshell\s*:\s*true/.test(src)) bad.push(`${f}: shell: true`);
  }
  assert.deepEqual(bad, []);
});

// lib · adapters 는 불러오기만 해서는 프로세스를 끝내거나 파일 · 화면에 쓰지 않는다 — 그런 일은 부르는 쪽(server.mjs · bin)이 함수를 불러서.
// 맨 앞(들여쓰기 없음) 줄의 process.exit · console.* · fs 쓰기를 찾는다(예전 node-check.mjs 는 import 만으로 exit 했다, 2026-11-17)
test('모듈 부수 효과: lib · adapters 의 맨 바깥에서 process.exit · console · fs 쓰기를 하지 않는다', () => {
  const TOP = /^(?:if \(.*\) )?(?:process\.(?:exit|on)\(|console\.|fsp?\.(?:write|append|mkdir|rm|unlink|rename|chmod|copy)\w*\(|writeAtomic(?:In)?\()/;
  const bad = [];
  for (const f of [...listDeep('lib', /\.mjs$/), ...listDeep('adapters', /\.mjs$/)]) {
    read(f).split('\n').forEach((l, i) => { if (TOP.test(l)) bad.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(bad, []);
});

// ---------- 화면: 서버 요청은 apiFetch 한곳 · 토큰은 index.html 에만 ----------
test('화면 파일: 서버 요청은 apiFetch 한곳으로 — 직접 fetch 는 01-core 와 실시간 연결 확인(17-live)뿐', () => {
  const direct = [];
  for (const f of FRONT) {
    read(f).split('\n').forEach((l, i) => { if (/(^|[^\w.])fetch\(/.test(l)) direct.push(`${path.basename(f)}:${i + 1}`); });
  }
  assert.deepEqual(direct.map((x) => x.split(':')[0]).sort(), ['01-core.js', '17-live.js']); // 각 한 줄씩
});

// 화면 파일은 로그인 없이 누구나 받는다(같은 Mac 의 다른 계정 포함) → 토큰을 끼워 넣을 자리도, 토큰을 주소 · 머리글에 싣는 코드도 없어야 한다.
// 로그인은 HttpOnly 쿠키(lib/auth.mjs). 예전엔 index.html 에 토큰을 넣었다(2026-11-17 점검 C1)
test('토큰 자리: public 어디에도 토큰 자리(__DASHBOARD_TOKEN__ · DASHBOARD_TOKEN) · 토큰 머리글 · ?token= 이 없다', () => {
  const where = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/DASHBOARD_TOKEN|X-Dashboard-Token|[?&]token=/i.test(read(rel))) where.push(rel);
    }
  };
  walk('public');
  assert.deepEqual(where, []);
  assert.doesNotMatch(read('server.mjs'), /__DASHBOARD_TOKEN__|searchParams\.get\('token'\)|x-dashboard-token/i); // 서버도 그 자리를 채우거나 읽지 않는다
});

// CSP 가 script-src 'self' 라 인라인 스크립트 · onclick 같은 속성 · javascript: 주소는 브라우저가 막는다(점검 A3) → 화면에 생기면 그 단추가 조용히 죽는다
test('CSP 와 맞는 화면: index.html · 화면 js 에 인라인 <script> 본문 · on…= 속성 · javascript: 주소가 없다', () => {
  const where = [];
  const html = read('public/index.html');
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) if (!/\bsrc=/.test(m[1]) || m[2].trim()) where.push(`index.html: ${m[0].slice(0, 60)}`);
  for (const f of ['public/index.html', ...FRONT]) {
    for (const m of read(f).matchAll(/<[a-z][^<>]*\son[a-z]+\s*=|javascript:/gi)) where.push(`${f}: ${m[0].slice(0, 60)}`);
  }
  assert.deepEqual(where, []);
});

// 링크를 따라 쓰지 않게(점검 C7): 서버 쪽 파일 쓰기는 lib/atomic-write.mjs(난수 임시 파일 'wx' → rename) 하나로. 첨부는 'wx' 스트림(lib/body)
test('파일 쓰기: lib · bin · adapters · server 에 writeFileSync · appendFileSync · fsp.writeFile 없음(writeAtomic 을 씀)', () => {
  const where = SERVER.filter((f) => /\b(writeFileSync|appendFileSync)\s*\(|\bfsp?\.(?:writeFile|appendFile)\s*\(|fs\.promises\.(?:writeFile|appendFile)\s*\(/.test(read(f)));
  assert.deepEqual(where, []);
});

// ---------- 머리 주석 ----------
test('머리 주석: 서버 · lib · 어댑터 · bin · 화면 js 파일은 맨 위에 「무엇을 · 왜」 주석', () => {
  const missing = [];
  for (const f of [...SERVER, ...FRONT]) {
    const first = read(f).split('\n').find((l) => !l.startsWith('#!'));
    if (!/^\s*(\/\/|\/\*)/.test(first ?? '')) missing.push(f);
  }
  assert.deepEqual(missing, []);
});

// ---------- 테스트 짝 ----------
// lib · 어댑터 파일은 적어도 한 테스트가 불러서 시험한다. 지금 테스트가 없는 파일(줄어들기만 — 2026-11-17 마지막 state 가 빠져 비었다):
const NO_TEST = [];

test('테스트 짝: lib · 어댑터 파일마다 그 파일을 불러오는 테스트가 있다(없는 곳은 허용 목록, 줄어들기만)', () => {
  // 테스트가 쓰는 도우미(_history-full 등) 포함, 허용 목록이 적힌 이 파일은 빼고
  const tests = [...list('test', /\.mjs$/), ...list('test/_helpers', /\.mjs$/)].filter((f) => f !== 'test/conventions.test.mjs').map(read).join('\n');
  const none = [...listDeep('lib', /\.mjs$/), ...listDeep('adapters', /\.mjs$/)].filter((f) => {
    return !tests.includes(f) && !tests.includes(f.split('/').map((x) => `'${x}'`).join(', ')); // '../lib/x.mjs' 또는 path.join(…, 'lib', 'x.mjs')
  });
  sameAsAllowed(none, NO_TEST, '테스트 없는 파일');
});

// ---------- 더 볼 게 있는 곳 ----------
// 숨은 설명은 data-tip 하나로 통일: 포커스가 가능해야(키보드 · 터치로도 열림) 하고, 표시(점선 · ⓘ · ▾)는 00-base.css 한 곳.
// 마우스 올림으로만 여는 팝업(:hover 로 display)을 두지 않는다 — 터치 기기에선 볼 수 없다
test('더 볼 게 있는 곳: data-tip 은 모두 tabindex="0"(또는 단추), 표시 규칙은 00-base 한 곳, :hover 로만 여는 팝업 없음', () => {
  const tags = [];
  for (const f of [...FRONT, 'public/index.html']) for (const m of read(f).matchAll(/<[a-z]+\b[^<>]*\bdata-tip=/g)) tags.push([f, m[0]]);
  assert.ok(tags.length >= 8, `data-tip ${tags.length}곳`);
  for (const [f, tag] of tags) assert.ok(/^<button\b/.test(tag) || /tabindex="0"/.test(tag), `${f}: ${tag.slice(0, 60)}`);
  const base = read('public/css/00-base.css');
  assert.match(base, /\[data-tip\] \{ text-decoration: underline dotted var\(--dim\) 1px;[^}]*cursor: help;/);
  assert.match(base, /\.badge\[data-tip\]::after \{ content: 'ⓘ'/);
  assert.match(base, /\.pops::after \{ content: '▾'/);
  for (const f of STYLES) {
    if (f.endsWith('00-base.css')) continue;
    assert.doesNotMatch(read(f), /data-tip|\.pops/, `${f}: 표시 규칙은 00-base 에만`);
    for (const m of read(f).matchAll(/([^{}]*:hover[^{}]*)\{([^}]*)\}/g)) assert.doesNotMatch(m[2], /display: (flex|block)|visibility: visible/, `${f}: ${m[1].trim()} — 마우스 올림으로만 여는 팝업`);
  }
  const tips = read('public/js/13-controls.js');
  for (const ev of ["'mouseover'", "'click'", "'keydown'"]) assert.ok(tips.includes(`document.addEventListener(${ev}`), ev);
  assert.match(read('public/js/15-notify.js'), /if \(tip\.el\) \{ tipHide\(\);/); // Esc 로 닫기
});

// ---------- 테마 대비 ----------
// 모든 테마(00-base.css 의 :root 와 :root[data-theme])가 눈 피로 규칙을 지키는지 — docs/CONVENTIONS.md 「화면 디자인 규칙」 색 · 대비.
// 본문 7~10:1(네 면 모두) · 보조 · 강조 · 상태 글자 4.5 이상 · 주 단추 글자 4.5 이상 · 점 · 강조 · 스위치(비텍스트) 3 이상
test('테마 대비: 초록 · 회색 · 푸른 밤 · 블랙 · 밝음 · 따뜻한 밝음 모두 본문 7~10(블랙만 약 13 · 제목 16까지) · 보조 4.5 · 비텍스트 3 이상', () => {
  const css = read('public/css/00-base.css');
  // 줄 첫머리에서 찾는다 — 예전엔 「:root[data-theme="warm"] {」가 공용 줄(light, warm)에서 먼저 잡혀 따뜻한 밝음 자기 토큰을 한 번도 안 봤다
  const block = (sel) => { const i = css.indexOf(`\n${sel} {`) + 1; assert.ok(i > 0, sel); return css.slice(i, css.indexOf('\n}', i)); };
  const tokens = (body) => Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const base = tokens(block(':root'));
  const lightBase = { ...base, ...tokens(block(':root[data-theme="light"], :root[data-theme="warm"]')) };
  const themes = {
    dark: base,
    gray: { ...base, ...tokens(block(':root[data-theme="gray"]')) },
    night: { ...base, ...tokens(block(':root[data-theme="night"]')) },
    black: { ...base, ...tokens(block(':root[data-theme="black"]')) },
    light: lightBase,
    warm: { ...lightBase, ...tokens(block(':root[data-theme="warm"]')) },
  };
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
  const bad = [];
  // 상한은 블랙만 예외(사용자 결정 2026-12-23: 터미널 앱과 같은 검정 · 흰색) — 본문 약 13(정한 두 값 #060606 · #d0d0d0 이 13.14) · 제목 16. 하한은 모두 같다
  const MAX = { text: 10.05, title: 10.05 }, MAX_BLACK = { text: 13.2, title: 16 };
  for (const [name, t] of Object.entries(themes)) {
    const max = name === 'black' ? MAX_BLACK : MAX;
    const hex = (k) => { let v = t[k]; for (let i = 0; i < 3 && /^var\(--/.test(v); i++) v = t[v.slice(6, -1)]; assert.match(v, /^#[0-9a-f]{6}$/, `${name} --${k}`); return v; };
    const ratio = (a, b) => { const [x, y] = [lum(hex(a)), lum(hex(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const need = (a, b, lo, hi = Infinity) => { const r = ratio(a, b); if (r < lo || r > hi) bad.push(`${name}: ${a}/${b} ${r.toFixed(2)}`); };
    for (const s of ['bg', 'surface', 'surface-2', 'surface-3']) {
      for (const k of ['text', 'title']) need(k, s, 7, max[k]);
      for (const k of ['dim', 'faint', 'accent-text', 'working-text', 'waiting-text']) need(k, s, 4.5);
    }
    // 승인 칸(waiting-bg) · 세션 사이 메시지(peer-bg) 바탕 위에서도 본문 7 · 보조 · 상태 4.5
    for (const s of ['waiting-bg', 'peer-bg']) {
      need('text', s, 7);
      for (const k of ['dim', 'faint', 'accent-text', 'working-text', 'waiting-text']) need(k, s, 4.5);
    }
    need('peer-text', 'peer-bg', 4.5);
    // 밝은 판 눈부심(2026-11-20): 바탕 상대 밝기 83% 이하 — 흰 종이처럼 밝으면 화면 대부분이 눈부시다
    if (name === 'light' || name === 'warm') for (const s of ['bg', 'surface']) if (lum(hex(s)) > 0.83) bad.push(`${name}: --${s} 상대 밝기 ${(lum(hex(s)) * 100).toFixed(1)}% > 83%`);
    // 목록 카드의 상태 글자(02-list.css: 작업 중 --working · 승인 필요 --waiting · 백그라운드 --working-text · 대기 --dim)는 고른 카드(surface-3) · 마우스 올림(surface-2) 바탕 위에서도(회귀 점검 G4)
    for (const s of ['surface', 'surface-2', 'surface-3']) for (const k of ['working', 'waiting', 'working-text', 'dim']) need(k, s, 4.5);
    need('on-primary', 'primary', 4.5);
    for (const k of ['accent', 'working', 'waiting', 'idle', 'ok']) need(k, 'bg', 3);
    for (const k of ['switch-on', 'switch-off']) need('switch-knob', k, 3);
    need('term-text', 'term-bg', 7, max.text); need('term-text', 'term-sel', 4.5);
    if (name === 'black') need('switch-on', 'switch-off', 3); // 색이 없으니 켜짐 · 꺼짐을 밝기로 가른다
  }
  assert.deepEqual(bad, []);
  // 블랙은 이 색들만: 승인 필요 · 작업 중 · 성공 · 도구 표식. 나머지는 모두 무채색(R = G = B) — :root 의 초록이 새 토큰으로 새면 여기서 걸린다
  const KEEP = /^(waiting|working|ok|claude|codex|kind-)/;
  const tinted = Object.entries(themes.black).filter(([k, v]) => /^#[0-9a-f]{6}$/.test(v) && !KEEP.test(k) && !/^#(..)\1\1$/.test(v)).map(([k, v]) => `${k} ${v}`);
  assert.deepEqual(tinted, []);
  assert.match(themes.black.level, /^#(..)\1\1$/); // 물결 · 채움 막대는 무채색(노랑 · 빨강 경고는 따로)
  for (const f of ['00-base.css', '03-graph.css']) assert.doesNotMatch(read(`public/css/${f}`), /^\.(ctx-bar|node \.water\S*) \{[^}]*var\(--ok\)/m);
});
