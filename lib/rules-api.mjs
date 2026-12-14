// 「이 세션이 읽는 규칙」 입구: GET /api/rules?key= (목록) · POST /api/rules/open?key= { i, app } (에디터로 열기) · POST /api/rules/peek?key= { i } (앞 40줄 보기).
// 셋 다 lock gate(KEYED_PATHS)를 거친다 — 잠긴 세션은 423.
// GET /api/rules/map — 조직도 「규칙 보기」: 지금 세션들이 읽는 것을 한 번에. key 하나짜리가 아니라 lock gate 를 못 쓰니, 잠긴 세션은 여기서 isLocked 로 빼고 계산한다
// (그 세션 key · 그 세션만 읽는 파일이 응답에 남지 않게 — 세션 이름은 아예 보내지 않는다).
// 열 때만 읽는다(틱 밖) — 어댑터가 세션마다 어디까지 읽었는지 기억해 새로 붙은 줄만. 목록 · 묶음엔 파일 내용이 없다(경로 · 종류 · 글자 수 · 어림 토큰 · 고친 날).
// 에디터로 열기 · 앞부분 보기는 화면이 경로를 보내지 않는다 — { key, 번호 } 로 서버가 목록을 다시 만들어 그 번호의 파일만, 진짜 경로가 홈 안(또는 관리 정책 파일)인 보통 파일일 때만(open-dir 과 같은 꼴).
// 앞부분 보기는 앞 64KB 만 읽어 40줄까지, 비밀 꼴은 가려서(lib/secret-mask.mjs)
import fs from 'node:fs';
import { estimateRules, ruleItems, managedPath } from './rules.mjs';
import { jsonBody } from './body.mjs';
import { sendJson, sendText, friendly } from './respond.mjs';
import { isObject, KEY_RE } from './validate.mjs';
import path from 'node:path';
import { HOME, CLAUDE_DIR, isInside, tildify } from './paths.mjs';
import { maskLines } from './secret-mask.mjs';

const MAP_TTL = 10_000; // 「규칙 보기」 묶음은 같은 세션들이면 이만큼 앞 결과(조직도가 다시 그릴 때마다 묻지 않게 — 화면도 30초에 한 번)
const PEEK_BYTES = 64 * 1024, PEEK_LINES = 40; // 앞부분 보기: 읽는 양 · 보내는 줄 상한(큰 파일도 이만큼만)
const APPS = new Set(['vscode', 'cursor', 'finder']); // 폴더 열기 메뉴와 같은 표(lib/open-dir.mjs EDITORS + finder) — 설치 여부는 openFile 이 본다

/**
 * deps:
 *   demo, demoRules(key) · demoRulesMap() · demoRulePeek(key, i)   데모 모드면 lib/demo.mjs 의 지어낸 목록 · 묶음 · 앞부분(파일을 읽지 않음)
 *   adapters                    rules(s) 가 있는 어댑터는 그 기록 목록, 없으면 문서 규칙 어림
 *   sessions()                  지금 목록(세션 폴더)
 *   isLocked(s)                 잠긴 세션 — 조직도 묶음에서 뺀다(key 하나짜리 경로는 lock gate 가 423)
 *   openFile(file, app)         에디터로 열기(lib/open-dir.mjs — 앱 id 는 거기 표에 있는 것만)
 * 돌려줌 { route }
 */
export function createRulesApi({ demo, demoRules = () => ({ source: 'record', items: [] }), demoRulesMap = () => ({ user: [], sessions: [] }), demoRulePeek = () => ({ lines: [], more: false }), now = Date.now, adapters, sessions = () => [], isLocked = () => false, openFile, home = HOME, claudeDir = CLAUDE_DIR }) {
  const byId = Object.fromEntries(adapters.map((a) => [a.id, a]));

  // 세션 하나의 목록 { source: 'record' | 'estimate', at, items } — 기록이 있으면 그것, 없으면 그 세션 폴더로 어림
  async function listOf(s) {
    const a = byId[s.tool];
    if (!a?.rules) return { source: 'unsupported', at: null, items: [] }; // 문서 규칙 어림은 Claude Code 규칙이라 다른 도구(Codex — AGENTS.md)에 쓰면 틀린다
    const scanned = a?.rules ? (await a.scan()).find((x) => `${a.id}:${x.id}` === s.key) : null;
    const rec = scanned ? await a.rules(scanned) : null;
    if (rec?.files) return { source: 'record', at: rec.at, items: ruleItems(rec) };
    const files = s.cwd ? estimateRules(s.cwd, { home, claudeDir }) : [];
    return { source: 'estimate', at: null, items: ruleItems({ files }).map((x) => ({ ...x, changed: false })) };
  }

  async function getList(req, res, url) {
    const key = url.searchParams.get('key') ?? '';
    if (demo) return void sendJson(res, 200, demoRules(key));
    const s = KEY_RE.test(key) && sessions().find((x) => x.key === key);
    if (!s) return void sendText(res, 404, '목록에 없는 세션이에요');
    try {
      // 「같이 읽는 세션」(다른 세션 목록을 모두 다시 읽던 것)은 12-11 창 정돈에서 뺐다 — 이 세션 목록만
      const mine = await listOf(s);
      sendJson(res, 200, { source: mine.source, at: mine.at, items: mine.items.map((it) => ({ ...it, path: tildify(it.path) })) });
    } catch (e) {
      sendText(res, ...friendly(e, '읽는 규칙을 읽지 못했어요'));
    }
  }

  // { key, 번호 } → 그 세션 목록의 그 번호 파일의 진짜 경로 — 홈 안(또는 관리 정책 파일)인 보통 파일일 때만, 아니면 null. 링크가 홈 밖을 가리키면 거절(홈도 진짜 경로로 견줌)
  async function ruleFile(s, i) {
    const item = (await listOf(s)).items[i];
    let real = null;
    try { real = item && fs.realpathSync(item.path); } catch { /* 없어짐 */ }
    const realHome = (() => { try { return fs.realpathSync(home); } catch { return home; } })();
    return real && fs.statSync(real).isFile() && (isInside(realHome, real) || real === managedPath()) ? real : null;
  }

  async function open(req, res, url) {
    const body = await jsonBody(req, res);
    if (body === undefined) return;
    const key = url.searchParams.get('key') ?? '';
    const s = KEY_RE.test(key) && sessions().find((x) => x.key === key);
    if (!isObject(body) || !Number.isInteger(body.i) || !APPS.has(body.app)) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    if (demo) return void sendJson(res, 200, { ok: true });
    if (!s) return void sendText(res, 404, '목록에 없는 세션이에요');
    const real = await ruleFile(s, body.i);
    if (!real) return void sendText(res, 400, '열 수 없는 파일이에요');
    try {
      await openFile(real, body.app);
      sendJson(res, 200, { ok: true });
    } catch (e) {
      sendText(res, ...friendly(e, '파일을 열지 못했어요'));
    }
  }

  // 앞부분 보기: 앞 64KB 만 읽어(큰 파일도 이만큼) 40줄까지 · 비밀 꼴 가림 · 고치기는 에디터에서. more = 뒤에 더 있음
  async function peek(req, res, url) {
    const body = await jsonBody(req, res);
    if (body === undefined) return;
    const key = url.searchParams.get('key') ?? '';
    if (!isObject(body) || !Number.isInteger(body.i) || body.i < 0) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    if (demo) return void sendJson(res, 200, demoRulePeek(key, body.i));
    const s = KEY_RE.test(key) && sessions().find((x) => x.key === key);
    if (!s) return void sendText(res, 404, '목록에 없는 세션이에요');
    const real = await ruleFile(s, body.i);
    if (!real) return void sendText(res, 400, '열 수 없는 파일이에요');
    try {
      const buf = Buffer.alloc(PEEK_BYTES), fd = fs.openSync(real, 'r');
      let n = 0;
      try { n = fs.readSync(fd, buf, 0, PEEK_BYTES, 0); } finally { fs.closeSync(fd); }
      const lines = buf.subarray(0, n).toString('utf8').split(/\r?\n/);
      const cut = n === PEEK_BYTES; // 64KB 를 다 채웠으면 마지막 줄은 잘렸을 수 있다 → 버림
      if (cut) lines.pop();
      sendJson(res, 200, { lines: maskLines(lines.slice(0, PEEK_LINES)), more: cut || lines.length > PEEK_LINES });
    } catch (e) {
      sendText(res, ...friendly(e, '파일을 읽지 못했어요'));
    }
  }

  // 묶음: { user: [{ path, tokens }](나 · 관리 정책 — 여럿이 같이), sessions: [{ key, own(세션 폴더 안 파일), up(폴더 밖 — 위 폴더 · 가져옴), memory }] }
  // 끝난 세션 · 잠긴 세션은 빼고 계산 — 잠긴 세션만 읽는 파일은 어디에도 안 남는다. 내용 없이 경로(~ 줄임) · 어림 토큰 · 읽은 뒤 바뀜만
  let mapCache = null;
  async function getMap(req, res) {
    if (demo) return void sendJson(res, 200, demoRulesMap());
    const live = sessions().filter((s) => s.status !== 'ended' && !isLocked(s));
    const sig = live.map((s) => s.key).sort().join('|');
    if (mapCache?.sig === sig && now() - mapCache.at < MAP_TTL) return void sendJson(res, 200, mapCache.body);
    try {
      const user = new Map(), out = [];
      for (const s of live) {
        const own = [], up = [], cwd = s.cwd ? path.resolve(s.cwd) : null;
        let memory = null;
        for (const it of (await listOf(s)).items) {
          if (it.kind === 'user' || it.kind === 'managed') user.set(tildify(it.path), it.tokens);
          else if (it.kind === 'memory') memory ??= { tokens: it.tokens, changed: it.changed };
          else if (cwd && isInside(cwd, it.path)) own.push({ path: tildify(it.path), tokens: it.tokens, changed: it.changed });
          else up.push(tildify(it.path));
        }
        out.push({ key: s.key, own, up: [...new Set(up)], memory });
      }
      const body = { user: [...user].map(([p, tokens]) => ({ path: p, tokens })), sessions: out };
      mapCache = { sig, at: now(), body };
      sendJson(res, 200, body);
    } catch (e) {
      sendText(res, ...friendly(e, '읽는 규칙을 읽지 못했어요'));
    }
  }

  async function route(req, res, url) {
    if (url.pathname === '/api/rules/map' && req.method === 'GET') return getMap(req, res);
    if (url.pathname === '/api/rules' && req.method === 'GET') return getList(req, res, url);
    if (url.pathname === '/api/rules/open' && req.method === 'POST') return open(req, res, url);
    if (url.pathname === '/api/rules/peek' && req.method === 'POST') return peek(req, res, url);
    sendText(res, 404, '없는 파일이에요');
  }
  return { route, listOf };
}
