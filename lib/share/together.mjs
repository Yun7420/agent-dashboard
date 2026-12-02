// 대시보드 보기 공유의 「함께 보기」 요청(공유 서버 처리기 lib/share/server.mjs 가 넘기는 표 · 입구 함수로): 위치 알리기 POST presence { s } ·
// 채팅 쓰기 POST chat { text } · 피드 머리의 together 판. 이 파일도 공유 구역 규칙(node:crypto · 같은 폴더만 import)을 따른다
import { readSmall } from './pin.mjs';
import { parseView } from './presence.mjs';
import { CHAT_LIMITS } from './chat.mjs';

const VIEWER_RE = /^[a-f0-9]{16,32}$/;

/**
 * presence · chat  lib/share/presence.mjs · chat.mjs
 * gate()           PIN 입장(없으면 이메일 초대) · seen · handles · bannedKeys · banned · tunnelHosts — 처리기의 표(읽기 · 그대로 씀)
 * closed()         공유가 끝났나 · send · notFound · busy — 처리기의 응답 함수
 * 돌려줌 { req(kind, req, res, url, host, ip), head(id, url) }
 */
export function createTogetherRoutes({ presence, chat, gate: getGate, seen, handles, bannedKeys, banned, tunnelHosts, closed, now, limits, send, notFound, busy }) {
  let presActive = 0;
  const presActiveId = new Set(); // 본문을 기다리는 보는 사람(동시 1)

  // 함께 보기(보는 사람 → 공유 서버): 위치 알리기 POST presence { s } · 채팅 쓰기 POST chat { text }. /enter 와 같은 입구(Host · 토큰 · 내보낸 IP)를 지난 뒤,
  // 같은 출처 · json · 입장 쿠키 · 이미 피드를 묻는 보는 사람만 · 본문 작게 · 짧게. 페이지 · 피드 요청 셈과 따로 센다(자기 셈 · 동시 한도)
  async function req_(kind, req, res, url, host, ip) {
    const gate = getGate();
    const site = req.headers['sec-fetch-site'];
    if (req.headers.origin !== `${tunnelHosts.has(host) ? 'https' : 'http'}://${host}` || (site && site !== 'same-origin')) return notFound(res);
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return notFound(res);
    const v = url.searchParams.get('v') ?? '';
    const s = gate?.session(req);
    if (!VIEWER_RE.test(v) || (gate && !s)) return notFound(res);
    const id = s ? s.key : `v:${v}`;
    if (!seen.has(id)) return notFound(res);
    const x = seen.get(id);
    if (x.who && bannedKeys.has(x.who.key)) return notFound(res);
    if (!gate && handles.get(x.who?.key ?? id)?.firstIp !== ip) return notFound(res); // 이메일 초대(입장 쿠키 없음): 그 v 를 처음 본 곳에서만 — 남의 v 로 덮어쓰지 못하게
    if (kind === 'chat') {
      // 채팅은 PIN 입장 + 닉네임이 있는 사람만(이메일 초대는 이번엔 읽기만) · 주인이 끈 동안은 못 씀
      if (!gate) return send(res, 403, 'application/json; charset=utf-8', '{"invite":true}');
      if (x.who?.view?.kind !== 'typed') return send(res, 403, 'application/json; charset=utf-8', '{"name":false}');
      if (!chat.on()) return send(res, 403, 'application/json; charset=utf-8', '{"off":true}');
    } else if (!presence.allow(id)) return busy(res, 'requests'); // presence 만의 셈(보는 사람마다 1초 3번 · 전체 10초 400번)
    // 본문을 기다리는 동시 한도: 보는 사람마다 1 · 전체 10 · 본문 1초 — 느린 본문으로 자리를 묶지 못하게
    if (presActive >= limits.active || presActiveId.has(id)) return busy(res, 'requests');
    presActive++;
    presActiveId.add(id);
    let r;
    try { r = await readSmall(req, kind === 'chat' ? CHAT_LIMITS.body : limits.body, limits.bodyMs); } finally { presActive--; presActiveId.delete(id); }
    if (r.error === 'too-big') return send(res, 413, 'application/json; charset=utf-8', '{}', { Connection: 'close' });
    // 기다리는 사이 주인이 껐거나 · 내보냈거나 · 끝났으면 받지 않는다
    if (!presence.on() || closed() || !seen.has(id) || (gate && !gate.session(req)) || (banned.get(ip) ?? 0) > now()) return notFound(res);
    const view = seen.get(id)?.who?.view;
    const label = view?.kind === 'typed' ? { name: view.name } : view?.kind === 'anon' ? { anon: view.anon } : presence.anonOf(id); // 이메일은 이름표로 쓰지 않는다
    if (kind === 'presence') {
      const p = r.error ? null : parseView(r.text);
      if (!p) return send(res, 204, 'text/plain; charset=utf-8', '');
      presence.viewer(id, label, p.s);
      return send(res, 200, 'application/json; charset=utf-8', '{"ok":true}');
    }
    let body;
    try { body = JSON.parse(r.error ? 'null' : r.text); } catch { body = null; }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || typeof body.text !== 'string') return send(res, 400, 'application/json; charset=utf-8', '{"bad":true}');
    const got = chat.add(id, label, body.text);
    if (got.busy) return busy(res, 'chat');
    if (got.bad) return send(res, 400, 'application/json; charset=utf-8', '{"bad":true}');
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ n: got.n }));
  }

  // 피드 머리의 「함께 보기」 판(켰을 때만): 보는 위치 · cs 뒤의 채팅 · 채팅 켬 · 이 사람이 쓸 수 있나 — 커져도 64KB 안(오래된 글부터 뺌, 피드 300KB 상한 안)
  function head(id, url) {
    const gate = getGate();
    const cs = Number(url.searchParams.get('cs'));
    const view = seen.get(id)?.who?.view;
    const t = { views: presence.views(id), chat: chat.since(Number.isInteger(cs) && cs >= 0 ? cs : 0), chatOn: chat.on(), canChat: Boolean(gate) && view?.kind === 'typed' && chat.on() };
    let json = JSON.stringify(t);
    while (json.length > 64_000 && t.chat.length) { t.chat.shift(); json = JSON.stringify(t); }
    return json;
  }

  return { req: req_, head };
}
