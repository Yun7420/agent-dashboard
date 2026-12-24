// 세션 기록을 화면에 주는 일: 요청 · 답변 전체(읽기 창 · 마지막 자동 요약 시각) · 전체 기록 검색 · 하루 동안 한 일.
// 줄을 읽는 것은 어댑터(adapters/ · lib/history-core.mjs)이고, 여기서는 세션 열쇠로 어댑터 · 파일을 찾고 캐시 · 줄이기 · 찾기만 한다.
// 경로 /api/history · day · search 의 처리 함수(요청 값 검사 · 응답)도 여기 — 서버의 경로 표가 이 함수들을 가리킨다
import { createLru } from './lru.mjs';
import { validDate, KEY_RE } from './validate.mjs';
import { pageHistory, pageParams } from './paging.mjs';
import { sendJson, sendText, friendly } from './respond.mjs';
import { langOf, tr } from './i18n.mjs';

const SEARCH_Q_MAX = 200; // 검색어 상한 — 글자마다 모든 기록과 견주므로

/**
 * deps:
 *   demo, demoData                          데모 모드면 lib/demo.mjs 의 가짜 기록(DEMO_HISTORY · DEMO_DAY)
 *   adapters                                도구별 어댑터 목록
 *   sessions()                              지금 목록(마지막 상태) — 검색 · 오늘 한 일이 제목 · 프로젝트를 빌려 쓴다
 *   projectName(cwd, s)                     목록에 없는 세션의 프로젝트 이름(lib/state.mjs)
 *   hidden(s, req)                          잠긴 세션인지 — req 가 있으면 그 브라우저가 풀었는지까지(lib/lock-api.mjs) — 검색 · 오늘 한 일 결과에서 뺀다(기록 경로는 server 의 gate 가 막음)
 * 돌려줌 { promptHistory, searchHistory, daySummary, keepCaches } + 경로 처리 함수 { getHistory, getDay, getSearch } (req, res, url)
 */
export function createHistoryApi({ demo, demoData, adapters, sessions, projectName, hidden = () => false, stateAt = () => Date.now(), nextState = async () => {} }) {
  const byId = Object.fromEntries(adapters.map((a) => [a.id, a]));

  // 어댑터가 따로 기억하지 않는 도구(Codex)도 매번 다시 읽지 않게. Claude 는 어댑터 배열을 그대로 가리켜 메모리를 두 번 쓰지 않는다.
  // 상한 · 만료는 어댑터 기록 캐시와 같게(최근 30개 · 30분)
  const historyCache = createLru({ max: 30, ttlMs: 30 * 60_000 }); // file → { size, items }

  // 세션 열쇠(「도구:ID」) → 그 도구의 어댑터와 기록 파일. 없으면 null
  async function findScanned(key) {
    const [tool, ...rest] = String(key).split(':');
    const adapter = byId[tool];
    if (!adapter) return null;
    const id = rest.join(':');
    const s = (await adapter.scan()).find((x) => x.id === id);
    return s ? { adapter, s } : { adapter, s: null };
  }

  // 세션의 요청 · 답변 전체(오래된 것부터). 화면에는 pageHistory 로 나눠 보낸다
  // 데모 데이터의 언어 판(영어 요청이면 lib/demo.mjs 의 en)
  const demoIn = (lang) => (lang === 'en' && demoData.en) || demoData;

  async function promptHistory(key, lang = 'ko') {
    if (demo) return [...(demoIn(lang).DEMO_HISTORY[key] ?? [])].reverse(); // 데모 데이터는 최신이 위
    const { adapter, s } = (await findScanned(key)) ?? {};
    if (!s) return [];
    const hit = historyCache.get(s.file);
    if (hit && hit.size === s.size) return hit.items;
    const items = await adapter.history(s); // 어댑터는 새로 붙은 부분만 읽는다
    historyCache.set(s.file, { size: s.size, items });
    return items;
  }

  // 목록에 없는 세션의 이름(24시간 지난 끝난 세션 · 이어 하기 전 옛 id) — 이름으로 잠긴 옛 대화를 key 로 꺼내지 못하게(lib/lock-api.mjs, 보안 검토 4)
  async function titleOf(key) {
    if (demo) return null;
    const { adapter, s } = (await findScanned(key)) ?? {};
    if (!s) return null;
    return (await adapter.describe(s).catch(() => ({}))).title ?? null;
  }

  // 목록(마지막 상태)보다 새로 쓰였는데 떠 있는 것으로 보이지 않는 기록 — 잠긴 터미널에서 막 켠 것일 수 있다. 다음 상태를 기다려 다시 보고,
  // 그래도 모르는 것만 true. 이 브라우저에 잠긴 터미널이 없으면 아무것도 하지 않는다(기다림 · 연산 0)
  async function unsettled(req) {
    if (demo || !hidden({ unplaced: true }, req)) return () => false;
    const late = async () => {
      const at = stateAt(), live = new Set(sessions().filter((s) => s.status !== 'ended').map((s) => s.key));
      const all = (await Promise.all(adapters.map(async (a) => (await a.scan()).filter((s) => s.mtimeMs >= at).map((s) => `${a.id}:${s.id}`)))).flat();
      return new Set(all.filter((k) => !live.has(k)));
    };
    let keys = await late();
    for (let i = 0; keys.size && i < 2; i += 1) { await nextState(); keys = await late(); } // 두 번: 이미 만들던 상태는 그 기록보다 먼저 시작했을 수 있다
    return (key) => keys.has(key);
  }

  // 전체 기록 검색: 목록에 있는 세션(켜져 있는 것 + 기간 안에 끝난 것)의 프롬프트 · 답변에서 찾는다. 최신순 100개.
  // 한 번에 하나만(점검 G1): 기간이 길면 세션이 기록 캐시(30개)를 넘어 검색마다 처음부터 다시 읽는데(실측 7일 1.1GB), 글자를 칠 때마다
  // 검색이 겹쳐 쌓였다 → 새 검색이 오면 하던 검색은 다음 세션을 읽기 전에 멈추고(null — 화면도 늦은 답은 버림), 새 검색은 그 뒤에 시작
  let searchGen = 0;
  let searchTail = Promise.resolve();
  async function searchHistory(q, lang = 'ko', req = null) {
    const needle = String(q ?? '').trim().toLowerCase();
    if (needle.length < 2) return [];
    const my = ++searchGen;
    const prev = searchTail;
    let done;
    searchTail = new Promise((r) => (done = r));
    try {
      await prev;
      return await searchOnce(needle, () => my !== searchGen, lang, req);
    } finally {
      done();
    }
  }
  async function searchOnce(needle, stale, lang, req) {
    const snippet = (text, i) => {
      const from = Math.max(0, i - 40);
      return (from ? '…' : '') + text.slice(from, i + needle.length + 80).replace(/\s+/g, ' ').trim() + (i + needle.length + 80 < text.length ? '…' : '');
    };
    const out = [];
    for (const s of sessions()) {
      if (stale()) return null;
      if (s.orphan || hidden(s, req)) continue;
      const items = await promptHistory(s.key, lang).catch(() => []);
      for (const h of items) {
        const ip = h.prompt.toLowerCase().indexOf(needle);
        const ir = (h.reply || '').toLowerCase().indexOf(needle);
        if (ip < 0 && ir < 0) continue;
        out.push({ key: s.key, title: s.title, project: tr(s.project, lang), at: h.at, where: ip >= 0 ? 'prompt' : 'reply', from: h.from ?? null, snippet: ip >= 0 ? snippet(h.prompt, ip) : snippet(h.reply, ir) });
      }
    }
    const late = await unsettled(req), now = new Map(sessions().map((s) => [s.key, s])); // 읽은 뒤에 다시 본다 — 읽는 사이 잠긴 터미널에서 이어 연 것
    return out.filter((x) => !late(x.key) && !(now.has(x.key) && hidden(now.get(x.key), req))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 100);
  }

  // 하루 동안 한 일: 그날 기록이 남은 세션마다 요청 수 · 고친 파일 · 명령 수 · 커밋 · 토큰 (daySummary 가 있는 도구 — Claude Code · Codex)
  const dayCache = createLru({ max: 500, ttlMs: 30 * 60_000 }); // `${file}|${date}` → { size, summary } — 요약은 작지만 날짜를 넘겨 볼수록 쌓여서
  async function daySummary(date, lang = 'ko', req = null) {
    if (!validDate(date)) return [];
    if (demo) return demoIn(lang).DEMO_DAY.filter((x) => !hidden(x, req));
    const fromMs = new Date(`${date}T00:00:00`).getTime();
    const toMs = fromMs + 86400_000;
    const rows = [];
    for (const adapter of adapters.filter((a) => a.daySummary)) for (const s of (await adapter.scan()).filter((x) => x.mtimeMs >= fromMs && (x.birthtimeMs || 0) < toMs)) {
      const ck = `${s.file}|${date}`;
      const hitDay = dayCache.get(ck);
      let summary = hitDay?.size === s.size ? hitDay.summary : null;
      if (!summary) {
        summary = await adapter.daySummary(s, fromMs, toMs).catch(() => null);
        dayCache.set(ck, { size: s.size, summary });
      }
      if (!summary || (!summary.prompts && !summary.files.length && !summary.commands && !summary.tokens?.total)) continue;
      const key = `${adapter.id}:${s.id}`;
      const live = sessions().find((x) => x.key === key);
      const d = live ?? (await adapter.describe(s).catch(() => ({})));
      rows.push({ s: { ...live, key, title: live?.title ?? d.title }, out: { key, tool: adapter.id, title: live?.title ?? d.title ?? s.id.slice(0, 8), project: live?.project ?? projectName(d.cwd, s), ...summary } });
    }
    const late = await unsettled(req), now = new Map(sessions().map((s) => [s.key, s])); // 다 읽은 뒤에 본다(위 검색과 같은 까닭)
    const out = rows.filter((r) => !late(r.out.key) && !hidden(now.get(r.out.key) ?? r.s, req)).map((r) => r.out);
    return out.sort((a, b) => Date.parse(b.lastAt ?? 0) - Date.parse(a.lastAt ?? 0));
  }

  // ---------- 경로 처리 함수 ----------
  // 기록 전체가 아니라 80개씩(최대 200), 검색어가 있으면 서버에서 거른 뒤 → { items, total, nextOffset }
  async function getHistory(req, res, url) {
    try {
      const key = url.searchParams.get('key') ?? '';
      if (!KEY_RE.test(key)) return void sendText(res, 400, '세션을 고르지 않았어요');
      const items = await promptHistory(key, langOf(req));
      sendJson(res, 200, pageHistory(items, pageParams(url.searchParams)));
    } catch (e) {
      sendText(res, ...friendly(e, '기록을 읽지 못했어요'));
    }
  }

  async function getDay(req, res, url) {
    const date = url.searchParams.get('date') ?? '';
    if (!validDate(date)) return void sendText(res, 400, '날짜는 2026-11-13 처럼 YYYY-MM-DD 로 보내 주세요');
    sendJson(res, 200, await daySummary(date, langOf(req), req));
  }

  async function getSearch(req, res, url) {
    const q = url.searchParams.get('q') ?? '';
    if (q.length > SEARCH_Q_MAX) return void sendText(res, 400, `검색어는 ${SEARCH_Q_MAX}자까지예요`);
    const r = await searchHistory(q, langOf(req), req);
    if (r === null) return void sendText(res, 409, '새 검색으로 바뀌었어요');
    sendJson(res, 200, r);
  }

  return {
    promptHistory,
    titleOf,
    unsettled,
    searchHistory,
    daySummary,
    getHistory,
    getDay,
    getSearch,
    keepCaches: (listed) => historyCache.keep(listed, 5 * 60_000), // 목록에 없고 5분 넘게 안 쓴 기록은 비운다(상태 조립이 틱마다 부름)
  };
}
