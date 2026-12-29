// 세션 잠금의 4545 쪽 입구(lib/session-lock.mjs 를 감싼다): 경로 /api/lock(상태 · 풀기 · 지금 잠그기 · 잠그기 · 빼기 · 풀린 세션 내용)과,
// key 로 한 세션에 닿는 경로(기록 · 규칙 · 터미널)를 handle 이 경로 표로 보내기 전에 막는 gate.
// 브라우저 구분은 로그인 쿠키(값의 sha256) — 해제 표식은 그 브라우저에만 20분. 이 경로들도 server.mjs 의 로그인 · 출처 검사를 먼저 거친다
import { createSessionLock, browserId, LOCK_BROKEN } from './session-lock.mjs';
import { parseCookies } from './auth.mjs';
import { jsonBody } from './body.mjs';
import { isObject } from './validate.mjs';
import { sendJson, logTime } from './respond.mjs';
import { langOf, tr, trSession } from './i18n.mjs';
import { termLog } from './lang-pref.mjs';

// 한 세션의 내용을 주거나 그 세션에 쓰는 경로(?key=) — 잠겼고 풀지 않았으면 423
export const KEYED_PATHS = ['/api/history', '/api/rules', '/api/rules/open', '/api/rules/peek', '/api/term/open', '/api/term/close', '/api/term/input', '/api/term/size'];
const LOCKED_TEXT = '잠긴 세션이에요 — 잠금을 풀어 주세요';

/**
 * deps:
 *   cookieName       로그인 쿠키 이름(lib/auth.mjs)
 *   findSession(key) 지금 목록의 세션(없으면 null)
 *   titleOf(key)     목록에 없는 세션의 이름(기록 파일에서, lib/history-api.mjs) — 이름으로만 잠긴 옛 대화도 막게
 *   sessions()       지금 목록 — 상태에 「이 브라우저가 푼 세션 key → 만료」를 싣는다(화면의 열린 자물쇠 · 남은 분)
 *   lock             시험용 — createSessionLock 결과(기본은 ~/.agent-dashboard/lock.json)
 * 돌려줌 { route, blocked(req, res, url), deniedFor(req), view, forNotify, isLocked, renamed(s, title) }
 */
export function createLockApi({ cookieName, findSession, sessions = () => [], titleOf = async () => null, unsettled = async () => () => false, lock = createSessionLock({ log: (m) => termLog(logTime(), `[잠금] ${m}`) }) }) {
  const bid = (req) => browserId(parseCookies(req.headers.cookie)[cookieName]);
  // 목록에 없으면 기록 파일에서 이름을 찾아 key 와 함께 견준다(이름으로만 잠긴 옛 id 도 잡히게)
  async function target(key, req) {
    const live = findSession(key);
    if (live && live.status !== 'ended') return live;
    const s = live ?? { key: String(key ?? ''), title: (await titleOf(String(key ?? '')).catch(() => null)) ?? undefined };
    // 막 켠 것이라 어느 창인지 모르면(lib/history-api.mjs unsettled) 그사이 나온 목록에서 다시 찾고, 그래도 모르면 잠긴 쪽으로
    return (await unsettled(req))(s.key) ? { ...s, unplaced: true } : findSession(key) ?? s;
  }

  async function blocked(req, res, url) {
    if (!KEYED_PATHS.includes(url.pathname)) return false;
    if (!lock.denied(bid(req), await target(url.searchParams.get('key'), req))) return false;
    sendJson(res, 423, { locked: true, error: tr(LOCKED_TEXT, langOf(req)) });
    return true;
  }

  // 결과 → 응답: 맞음 · 틀림(남은 횟수) · 막힘(초) · 비밀번호 꼴 — 비밀번호는 응답 · 로그 어디에도 싣지 않는다
  const answer = (res, req, r) => {
    const lang = langOf(req);
    if (r.ok) return sendJson(res, 200, { ok: true });
    if (r.blocked) return sendJson(res, 429, { blocked: r.blocked, error: tr('여러 번 틀려서 잠시 막았어요', lang) });
    if (r.wrong) return sendJson(res, 401, { wrong: true, left: r.left, error: tr('비밀번호가 맞지 않아요', lang) }); // 403 은 화면이 「로그인 필요」로 읽어서(01-core apiFetch) 401
    if (r.error === 'new-password') return sendJson(res, 400, { code: 'new-password', error: tr('비밀번호는 8자 이상, 두 번 똑같이 넣어 주세요', lang) });
    if (r.error === 'no-password') return sendJson(res, 409, { code: 'no-password', error: tr('아직 잠금 비밀번호가 없어요', lang) });
    if (r.error === 'broken') return sendJson(res, 409, { code: 'broken', error: tr(LOCK_BROKEN, lang) });
    if (r.error === 'unplaced') return sendJson(res, 409, { code: 'unplaced', error: tr('어느 터미널의 세션인지 확인하는 중이에요 — 잠시 뒤에 다시 해 주세요', lang) });
    return sendJson(res, 400, { error: tr('요청 형식이 잘못됐어요', lang) });
  };

  async function route(req, res, url) {
    const lang = langOf(req);
    const b = bid(req);
    // 상태 + open: 이 브라우저가 푼 세션(지금 목록) key → 만료(서버 시계) — 세션마다 따로 풀리니까
    const status = () => ({ ...lock.status(b), open: Object.fromEntries(sessions().filter((s) => lock.isLocked(s)).map((s) => [s.key, lock.untilFor(b, s)]).filter(([, u]) => u)) });
    if (req.method === 'GET' && url.pathname === '/api/lock') return sendJson(res, 200, status());
    // 풀린 세션의 내용(읽기 창이 2초마다): SSE 는 잠긴 세션의 내용을 누구에게도 보내지 않아서, 푼 브라우저만 여기서 받는다
    if (req.method === 'GET' && url.pathname === '/api/lock/session') {
      const s = findSession(url.searchParams.get('key'));
      if (!s) return sendJson(res, 404, { error: tr('목록에 없는 세션이에요', lang) });
      if (lock.denied(b, s)) return sendJson(res, 423, { locked: true, error: tr(LOCKED_TEXT, lang) });
      return sendJson(res, 200, trSession({ ...s, locked: lock.isLocked(s) }, lang));
    }
    if (req.method !== 'POST') return sendJson(res, 404, { error: tr('없는 파일이에요', lang) });
    const body = await jsonBody(req, res);
    if (body === undefined) return;
    if (!isObject(body)) return sendJson(res, 400, { error: tr('요청 형식이 잘못됐어요', lang) });
    const pw = typeof body.password === 'string' ? body.password : '';
    // 다시 잠그기: { key } 는 그 세션의 항목만, { all: true } 는 이 브라우저의 풀림 모두
    if (url.pathname === '/api/lock/relock') {
      if (body.all === true) lock.relockAll(b); else if (typeof body.key === 'string') lock.relock(b, await target(body.key, req)); else return sendJson(res, 400, { error: tr('요청 형식이 잘못됐어요', lang) });
      return sendJson(res, 200, status());
    }
    // 풀기: { key, password } — 그 세션이 속한 항목만 20분(잠긴 세션이 아니면 400)
    if (url.pathname === '/api/lock/unlock') {
      if (typeof body.key !== 'string') return sendJson(res, 400, { error: tr('요청 형식이 잘못됐어요', lang) });
      return answer(res, req, await lock.unlock(b, pw, await target(body.key, req)));
    }
    if (url.pathname === '/api/lock/add') {
      const s = findSession(body.key);
      if (!s) return sendJson(res, 404, { error: tr('목록에 없는 세션이에요', lang) });
      const r = await lock.add(s, pw, typeof body.confirm === 'string' ? body.confirm : undefined);
      if (r.ok) lock.relock(b, s); // 잠근 브라우저도 그 세션은 바로 잠긴 화면
      return answer(res, req, r);
    }
    if (url.pathname === '/api/lock/remove') {
      const r = typeof body.title === 'string' ? await lock.remove(body.title, pw) : { error: 'bad' };
      return answer(res, req, r);
    }
    return sendJson(res, 404, { error: tr('없는 파일이에요', lang) });
  }

  return { route, blocked, deniedFor: (req) => (s) => lock.denied(bid(req), s), view: lock.view, forNotify: lock.forNotify, isLocked: lock.isLocked, renamed: lock.renamed };
}
