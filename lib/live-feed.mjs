// 2초 틱과 SSE: 상태를 만들어(buildState) 바뀐 것만 열린 탭(/events)에 보낸다. 마지막 상태(latest)도 여기서 든다.
// 경로 /events · /api/perf 를 처리한다. 명령 · 복구는 latest() 로 지금 상태를 보고, invalidate() 로 「다음 틱에 다시 보내기」를 건다
import { performance } from 'node:perf_hooks';
import { sendJson, logTime } from './respond.mjs';
import { langOf, trSession } from './i18n.mjs';

/**
 * deps:
 *   buildState()               상태 한 장(lib/state.mjs — 종료된 세션은 최근 24시간)
 *   afterBuild(state)          만든 직후 · 보내기 전에(알림 · 복구 목록). 여기서 던지면 이번 틱은 보내지 않는다
 *   scanMs                     틱 간격(기본 2초)
 *   view(state)                밖으로(SSE) 보낼 판 — 잠긴 세션은 이름 · 상태 · CPU 만(lib/session-lock.mjs). latest 는 명령용으로 그대로 둔다
 *   onOpen(req, res)          새 연결에 첫 상태를 보낸 뒤 — 터미널 글이 같은 연결을 쓴다(lib/term-api.mjs)
 * 돌려줌 { start, stop, latest, invalidate, openEvents, getPerf }
 */
export function createLiveFeed({ buildState, afterBuild = () => {}, scanMs = 2000, view = (st) => st, onOpen = () => {} }) {
  const clients = new Map(); // 열린 탭 → 언어(?lang=, lib/i18n.mjs) — 세션 카드의 서버 문구를 그 언어로 보낸다
  let latest = null; // 마지막으로 만든 상태 — 명령은 이 기준으로 대상 · 상태를 확인한다(서버를 켠 직후엔 null)
  let lastJson = '';
  let last = null; // 마지막으로 보낸 조각 { head, sess: key → JSON, lJ, uJ, rJ } — 다음 틱은 이것과 견줘 바뀐 세션만(patch) 보낸다
  const tickMs = []; // 최근 상태 계산 시간(ms) — /api/perf 로 확인
  let timer = null;
  let building = null; // 지금 만드는 중인 상태(Promise) — 첫 틱 전에 연 탭이 상태를 따로 한 번 더 만들지 않고 같이 기다리게(점검 2026-12-04)
  let stopped = false;
  const waiting = []; // nextState 를 기다리는 곳

  async function tick() {
    try {
      const t0 = performance.now();
      building = buildState();
      latest = await building;
      tickMs.push(Math.round(performance.now() - t0));
      if (tickMs.length > 30) tickMs.shift();
      afterBuild(latest);
      // 바뀐 게 있을 때만 보낸다. 보통은 바뀐 세션 · 부분만 담은 patch(점검 P3 — 2초마다 세션 전부를 다시 보내던 것),
      // 처음 · invalidate(lastJson 비움) · 머리(host · tools)가 바뀐 때는 전체. 새로 연 탭은 openEvents 가 전체를 준다
      const pub = view(latest); // 이 아래는 모두 밖으로 보내는 판으로(모든 탭에 같게 — 잠긴 세션 내용은 SSE 로 나가지 않는다)
      const sl = pub.sessions, sess = new Map(sl.map((x) => [x.key, JSON.stringify(x)]));
      const head = JSON.stringify([latest.host, latest.home, latest.tools, latest.models]); // models: 고를 수 있는 모델 별칭(lib/models.mjs) — 바뀌면 전체
      const lJ = JSON.stringify(pub.links), uJ = JSON.stringify(latest.usage), rJ = JSON.stringify(latest.restore), fJ = JSON.stringify(pub.firstPrompts ?? []);
      const sJ = JSON.stringify(latest.sysload ?? null); // 머리 칩 CPU · 메모리(lib/sysload.mjs) — 예전엔 틱 메시지에 없어 켠 직후(null) 연 탭은 칩이 끝내 안 보였다
      const json = head + [...sess.values()].join(',') + lJ + uJ + rJ + fJ + sJ;
      if (json !== lastJson) {
        const full = !lastJson || !last || head !== last.head;
        const changed = full ? sl : sl.filter((x) => last.sess.get(x.key) !== sess.get(x.key));
        // links · usage · restore · firstPrompts(넣지 못한 첫 프롬프트 — 없으면 열린 탭이 못 받아 글이 사라졌다) 는 바뀐 것만 싣는다(patch 에 없으면 화면이 지난 값을 그대로 쓴다). order = 세션 순서 전체(빠진 것 = 사라진 세션)
        const has = { links: full || lJ !== last.lJ, usage: full || uJ !== last.uJ, restore: full || rJ !== last.rJ, first: full || fJ !== last.fJ, sys: full || sJ !== last.sJ };
        const msg = (sessions, links) => `data: {${full ? '' : '"patch":true,'}"generatedAt":${JSON.stringify(latest.generatedAt)},"host":${JSON.stringify(latest.host)},"home":${JSON.stringify(latest.home)},"tools":${JSON.stringify(latest.tools)},"models":${JSON.stringify(latest.models ?? [])},${full ? `"modelIds":${JSON.stringify(latest.modelIds ?? {})},` : ''}"order":${JSON.stringify(sl.map((x) => x.key))},"sessions":${sessions}${has.links ? `,"links":${links}` : ''}${has.usage ? `,"usage":${uJ}` : ''}${has.restore ? `,"restore":${rJ}` : ''}${has.first ? `,"firstPrompts":${fJ}` : ''}${has.sys ? `,"sysload":${sJ}` : ''}}\n\n`;
        const ko = msg(`[${changed.map((x) => sess.get(x.key)).join(',')}]`, lJ);
        let en = '';
        if ([...clients.values()].includes('en')) { // 영어 탭이 있을 때만 한 번 더
          const E = pub.en; // 데모만: 대화 글까지 영어로 바꾼 판(lib/demo.mjs)
          const enBy = new Map((E?.sessions ?? pub.sessions).map((x) => [x.key, x]));
          en = msg(JSON.stringify(changed.map((x) => trSession(enBy.get(x.key) ?? x, 'en'))), E ? JSON.stringify(E.links) : lJ);
        }
        lastJson = json;
        last = { head, sess, lJ, uJ, rJ, fJ, sJ };
        for (const [res, lang] of clients) res.write(lang === 'en' ? en : ko);
      }
    } catch (e) {
      building = null; // 실패한 Promise 를 새 탭이 다시 기다리지 않게(다음 탭은 따로 만든다)
      lastJson = ''; // 만든 상태를 못 보냈으면 latest 와 탭의 상태가 어긋날 수 있다 → 다음 틱은 전체
      console.error(logTime(), '[scan]', e.message);
    } finally {
      for (const go of waiting.splice(0)) go();
      if (!stopped) timer = setTimeout(tick, scanMs);
    }
  }

  // SSE: 처음 한 번 지금 상태 전체, 그 뒤로는 tick() 이 바뀐 것만 보낸다
  async function openEvents(req, res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const lang = langOf(req);
    clients.set(res, lang);
    req.on('close', () => clients.delete(res));
    const { en, ...st } = view(latest ?? (await (building ?? buildState())));
    const pick = lang === 'en' && en ? { ...st, ...en } : st;
    res.write(`data: ${JSON.stringify({ ...pick, sessions: pick.sessions.map((x) => trSession(x, lang)) })}\n\n`);
    onOpen(req, res);
  }

  async function getPerf(req, res) {
    const sorted = [...tickMs].sort((a, b) => a - b);
    sendJson(res, 200, { ticks: tickMs.length, medianMs: sorted[sorted.length >> 1] ?? null, maxMs: sorted.at(-1) ?? null, payloadKB: Math.round(lastJson.length / 1024), heapMB: Math.round(process.memoryUsage().heapUsed / 1048576), rssMB: Math.round(process.memoryUsage().rss / 1048576) });
  }

  return {
    start: tick, // 첫 틱을 바로 하고, 그 뒤 scanMs 마다(끝난 뒤에 다음을 잡아 겹치지 않는다)
    stop: () => { stopped = true; clearTimeout(timer); }, // 시험에서 틱을 멈춘다
    latest: () => latest,
    nextState: () => new Promise((go) => { waiting.push(go); setTimeout(go, 5000).unref(); }), // 다음 틱이 끝날 때까지(상태를 못 만들어도 5초면 돌아온다)
    invalidate: () => (lastJson = ''), // 바뀐 게 없어 보여도 다음 틱에 다시 보낸다(명령 뒤)
    openEvents,
    getPerf,
  };
}
