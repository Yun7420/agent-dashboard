// 공유 서버의 요청 처리 — 터널(cloudflared)로 바깥에서 들어오는 요청은 4545 본체가 아니라 이 처리 함수만 만난다.
// 일부러 좁게: 파일 · 프로세스에 닿는 모듈(fs · child_process)을 불러오지 않고(test/share-server.test.mjs 가 import 를 검사),
// 본체가 넘겨준 함수 snapshot()(고른 세션의 가림 처리된 대화) 과 화면 파일 내용(assets)만 쓴다.
// 경로: 보기 페이지 /s/<토큰>/ · 그 화면 파일 /s/<토큰>/<이름> · 2초 폴링 피드 /s/<토큰>/feed?since=(빠른 터널은 SSE 를 지원하지 않아 폴링)
// + 「링크 + PIN」 공유일 때만 입장 POST /s/<토큰>/enter(lib/share/pin.mjs — 피드는 입장 쿠키가 있어야)
// + 대시보드 보기에서 주인이 「커서 함께 보기」를 켰을 때만 POST /s/<토큰>/presence(표시 전용 커서 — lib/share/presence.mjs). 명령 · /api 는 없다 — 그 밖의 방식 · 경로는 모두 404.
// 틀린 토큰 · 끝난 공유 · 모르는 Host · 모르는 경로는 모두 같은 404(무엇이 틀렸는지 알려 주지 않는다)
import crypto from 'node:crypto';
import { createPinGate, readSmall } from './pin.mjs';
import { createPresence, parseCursor, PRESENCE_LIMITS } from './presence.mjs';

// 상한: 빠른 터널은 동시 요청 200 이 넘으면 429(Cloudflare 문서) — 그보다 한참 아래로.
// 보는 사람 20명 × 2초 폴링 = 초당 10번이 보통, 10초 300번(초당 30)은 새로 고침이 몰려도 넉넉하고 그 이상은 429.
// 한 사람이 자리를 독차지하지 않게 IP 하나당도 따로: 보는 사람 3(탭 · 기기 몇 개) · 10초 60번(페이지 파일 6개 + 폴링 5번 × 탭 3개 넉넉히).
// IP 는 터널 호스트로 온 요청의 CF-Connecting-IP 만 믿는다(Cloudflare 가 붙임). 로컬 미리보기(127.0.0.1)는 머리글을 믿지 않고 한 묶음
export const SHARE_LIMITS = { viewers: 20, viewerIdleMs: 8_000, windowMs: 10_000, requests: 300, inflight: 40, viewersPerIp: 3, requestsPerIp: 60 };
const IP_RE = /^[0-9A-Fa-f:.]{2,45}$/; // IPv4 · IPv6 꼴만(그 밖은 한 묶음 'unknown')
const SNAP_MS = 1_500; // 보는 사람이 여럿이어도 스냅샷은 1.5초에 한 번만 만든다

// 엄격한 CSP: 스크립트 · 모양은 같은 곳 파일만(인라인 없음), 다른 곳으로 연결 · 틀(iframe) 안 띄우기 없음, 폼은 같은 곳(PIN 입장)으로만
export const SHARE_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
// 손잡이 표가 넘칠 때 지울 키: 지금 만든 것 · 살아 있는(보는 중 · 입장 세션 있는) 것은 건너뛰고 가장 오래된 것, 다 살아 있으면 맨 앞(가장 오래된 것)
export const evictKey = (keys, live, keep) => keys.find((x) => x !== keep && !live(x)) ?? keys[0];
const SESSION_ID_RE = /^[A-Za-z0-9_-]{16}$/; // 대시보드 보기 공유의 불투명 세션 id(본체가 공유마다 만든 난수)
const VIEWER_RE = /^[a-f0-9]{16,32}$/; // 보기 페이지가 만든 난수(보는 사람 수 세기용 — 사람 · 기기를 알아내지 않는다)
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}$/; // 이메일 초대 모드에서 Cloudflare Access 가 붙이는 인증된 이메일(터널 Host 일 때만 믿음)

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/**
 * token      32바이트 이상 난수(base64url) — 주소 /s/<token>/ 의 열쇠
 * expiresAt  끝나는 시각(ms). 지나면 모든 요청 404
 * snapshot() 고른 세션의 가림 처리된 스냅샷(lib/share/snapshot.mjs 모양) — 본체가 넘긴다
 * assets     { 'index.html': { type, body }, 'share.js': … } — 본체가 켤 때 읽어 넘긴 보기 페이지 파일
 * sessionSnapshot(id)  대시보드 보기 공유면 그 세션의 대화(본체가 불투명 id 로 찾아 잠금 · 가림을 거쳐 준다 — 없거나 잠겼으면 null → 404)
 * knownSession(id)     본체가 준 id 인지 — 모르는 id 는 캐시를 건드리지 않고 바로 404(아무 id 로 캐시를 밀어내지 못하게)
 * pin        「링크 + PIN」 공유면 6자리 PIN(없으면 이메일 초대 — 입장 없이 Cloudflare Access 가 앞에서 인증)
 * onFrozen   PIN 을 전체로 너무 많이 틀려 새 입장을 얼렸을 때(본체가 공유 창 · 로그에 알린다 — 공유 · 이미 들어온 사람은 그대로)
 * 돌려줌 { handle(req, res), allowHost(host, { tunnel }), close(), viewers(), viewerList(), closed(), resetPin(pin), frozen(), invalidate(), presence, kick(h) }
 *   presence: { on(), set(on), owner(c), forOwner() } — 「커서 함께 보기」(본체 share-api 만 부른다) · kick(h): viewerList 의 손잡이로 내보내기
 *   allowHost: 받을 Host. tunnel: true 면 터널 호스트 — 그 Host 로 온 요청만 CF-Connecting-IP 를 IP 로 쓴다
 */
export function createShareHandler({ token, expiresAt, snapshot, sessionSnapshot = null, knownSession = () => false, assets, pin = null, onFrozen = () => {}, now = Date.now, limits = SHARE_LIMITS, pinLimits, presenceLimits = PRESENCE_LIMITS }) {
  if (!/^[A-Za-z0-9_-]{43,}$/.test(String(token))) throw new Error('공유 토큰은 32바이트 이상 난수여야 해요');
  const hosts = new Set(), tunnelHosts = new Set();
  const seen = new Map(); // 보는 사람 난수 → { at: 마지막 요청 시각, ip }
  const perIp = new Map(); // IP → 이번 10초 요청 수(전체 창과 같이 비운다)
  let isClosed = false, inflight = 0, windowAt = 0, windowCount = 0, cache = null, making = null;
  const presence = createPresence({ known: knownSession, now, limits: presenceLimits });
  const banned = new Map(); // 주인이 내보낸 IP → 끝 시각(10분 — 모든 경로 404). 'local'(미리보기) · 'unknown' 묶음은 막지 않는다(주인 · 여러 사람이 한 묶음이라)
  // 「내보내기」 손잡이: 보는 사람(입장 세션 · 이메일 · v)마다 난수 하나를 그 사람의 수명 동안 — seen(8초 쉬면 지워짐)과 따로 두어 잠깐 쉰 사람도 내보낼 수 있게
  const handles = new Map(); // 손잡이 키(who.key 또는 v:…) → { h, ip, firstIp }
  const bannedKeys = new Set(); // 내보낸 이메일 초대 보는 사람(email:<주소>) — 이 공유가 끝날 때까지(다른 IP 로 다시 와도). 메모리에만, 로그 · 응답에 안 남김
  const byHandle = new Map(); // h → 손잡이 키
  const handleOf = (hk, ip) => {
    let r = handles.get(hk);
    if (!r) {
      r = { h: crypto.randomBytes(8).toString('hex'), ip, firstIp: ip }; // firstIp: 이메일 초대 presence 묶음(공유 수명 — 8초 쉬어도 풀리지 않게)
      handles.set(hk, r);
      byHandle.set(r.h, hk);
      // 상한: 지금 보지도 않고 입장 세션도 없는 손잡이부터 지우고, 그래도 넘치면 가장 오래된 것 — 살아 있는 보는 사람 손잡이를 먼저 밀어내지 않게
      while (handles.size > 300) {
        const live = (k) => gate?.alive(k) || [...seen].some(([id, x]) => id === k || x.who?.key === k);
        const k = evictKey([...handles.keys()], live, hk);
        byHandle.delete(handles.get(k).h);
        handles.delete(k);
      }
    }
    r.ip = ip;
    return r.h;
  };
  let presActive = 0;
  const presActiveId = new Set(); // presence 본문을 기다리는 보는 사람(동시 1)
  let gen = 0; // invalidate() 마다 올린다 — 그 전에 만들기 시작한 스냅샷은 캐시에 넣지 않는다(잠그기 직전 판이 1.5초 더 나가지 않게)
  const gate = pin ? createPinGate({ pin, expiresAt, now, onFrozen, ...(pinLimits ? { limits: pinLimits } : {}) }) : null;

  const send = (res, code, type, body, extra = {}) => {
    res.writeHead(code, { ...SHARE_HEADERS, 'Content-Type': type, ...extra });
    res.end(body);
  };
  const notFound = (res) => send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  const busy = (res, why) => send(res, 429, 'application/json; charset=utf-8', JSON.stringify({ busy: why }), { 'Retry-After': '5' });

  function viewers() {
    const t = now();
    for (const [v, x] of seen) if (t - x.at > limits.viewerIdleMs) seen.delete(v);
    return seen.size;
  }
  const viewersOf = (ip) => { let n = 0; for (const x of seen.values()) if (x.ip === ip) n++; return n; };
  // 요청의 IP: 터널 호스트로 왔을 때만 Cloudflare 가 붙인 CF-Connecting-IP, 로컬 미리보기는 'local' 한 묶음
  const ipOf = (req, host) => {
    if (!tunnelHosts.has(host)) return 'local';
    const ip = String(req.headers['cf-connecting-ip'] ?? '');
    return IP_RE.test(ip) ? ip.toLowerCase() : 'unknown';
  };

  // 스냅샷: 낡았으면 하나만 만들고 그 사이 들어온 요청은 같은 Promise 를 기다린다(동시 요청이 저마다 기록을 읽지 않게)
  async function fresh() {
    while (!isClosed && !(cache && now() - cache.at <= SNAP_MS)) {
      if (!making) {
        const g = gen;
        const p = (async () => {
          try {
            const json = JSON.stringify(await snapshot());
            if (g === gen) cache = { at: now(), v: crypto.createHash('sha256').update(json).digest('hex').slice(0, 16), json };
          } finally { if (making === p) making = null; }
        })();
        making = p;
      }
      await making;
    }
  }

  // 공유 창의 보는 사람 목록: PIN 입장 이름(직접 입력) · 익명 번호 · 이메일 초대의 인증된 이메일 — 다른 보는 사람에게는 보내지 않는다
  function viewerList() {
    viewers();
    const out = new Map();
    for (const x of seen.values()) if (x.who) out.set(x.who.key, { ...x.who.view, h: x.h }); // h: 「내보내기」 손잡이(사람마다 난수 — 세션 키 · IP 는 주인에게도 보내지 않음)
    return [...out.values()];
  }

  // 보기 페이지 머리의 명단: 링크 + PIN 은 닉네임 · 익명 번호 · 「나」 표시만, 이메일 초대는 인증된 사람 수만(이메일 · IP · 세션 id 는 보내지 않는다)
  function crowd(me) {
    viewers();
    if (!gate) return { count: seen.size };
    const list = [];
    for (const [id, x] of seen) if (x.who) list.push({ ...(x.who.view.kind === 'anon' ? { anon: x.who.view.anon } : { name: x.who.view.name }), ...(id === me ? { me: true } : {}) });
    return { count: seen.size, list };
  }

  // 세션 대화도 1.5초에 한 번만(보는 사람이 여럿이어도) — id 마다, 진행 중인 것은 같이 기다린다. 표는 최근 50개까지
  const sessCache = new Map(); // id → { at, v, json } | { at, none: true }
  const sessMaking = new Map();
  async function freshSession(sid) {
    for (;;) {
      const hit = sessCache.get(sid);
      if (isClosed) return null;
      if (hit && now() - hit.at <= SNAP_MS) return hit.none ? null : hit;
      if (!sessMaking.has(sid)) {
        const g = gen;
        const p = (async () => {
          try {
            const snap = await sessionSnapshot(sid);
            if (g !== gen) return; // 만드는 사이 잠금 · 풀기 — 버리고 다시
            const json = snap ? JSON.stringify(snap) : null;
            sessCache.delete(sid);
            sessCache.set(sid, json ? { at: now(), v: crypto.createHash('sha256').update(json).digest('hex').slice(0, 16), json } : { at: now(), none: true });
            while (sessCache.size > 50) sessCache.delete(sessCache.keys().next().value);
          } finally { if (sessMaking.get(sid) === p) sessMaking.delete(sid); }
        })();
        sessMaking.set(sid, p);
      }
      await sessMaking.get(sid);
    }
  }

  async function feed(req, res, url, ip, host) {
    const v = url.searchParams.get('v') ?? '';
    if (!VIEWER_RE.test(v)) return notFound(res);
    const s = gate?.session(req);
    if (gate && !s) return send(res, 401, 'application/json; charset=utf-8', '{"enter":true}'); // PIN 입장 전 — 보기 페이지가 입장 화면을 띄운다
    // 보는 사람 한 명 = 링크 + PIN 은 입장 세션(쿠키) 하나 — 새로고침 · 여러 탭이어도 1명(예전엔 새로고침마다 새 v 로 세어 IP 당 3 에 걸렸다, 2026-12-02 실사용).
    // 이메일 초대(우리 쿠키 없음)는 보기 페이지가 sessionStorage 에 둔 v
    const id = s ? s.key : `v:${v}`;
    if (!seen.has(id)) {
      if (viewers() >= (presence.on() ? Math.min(limits.viewers, presenceLimits.viewers) : limits.viewers)) return busy(res, 'viewers'); // 커서 모드는 10명(요청량)
      if (viewersOf(ip) >= limits.viewersPerIp) return busy(res, 'viewers-ip'); // 이유를 나눠 보기 페이지가 알맞은 문구로
    }
    const email = !gate && tunnelHosts.has(host) ? String(req.headers['cf-access-authenticated-user-email'] ?? '') : '';
    const who = s ?? (EMAIL_RE.test(email) ? { key: `email:${email.toLowerCase()}`, view: { name: email.toLowerCase(), kind: 'email' } } : null); // PIN 입장은 세션마다 다른 키
    if (who && bannedKeys.has(who.key)) return notFound(res); // 내보낸 이메일 — 다른 IP 로 와도
    seen.set(id, { at: now(), ip, who, h: handleOf(who?.key ?? id, ip) });
    // ?s=<불투명 id>: 대시보드 보기 공유에서 고른 세션의 대화(경로는 늘지 않는다). 모르는 id · 잠긴 세션은 같은 404
    const sid = url.searchParams.get('s');
    let c;
    if (sid != null) {
      if (!sessionSnapshot || !SESSION_ID_RE.test(sid) || !knownSession(sid)) return notFound(res);
      c = await freshSession(sid);
      if (!c) return notFound(res);
    } else {
      await fresh();
      c = cache;
    }
    if (isClosed || now() >= expiresAt) return notFound(res); // 스냅샷을 만드는 사이 꺼졌으면 보내지 않는다
    const head = `{"v":"${c.v}","expiresAt":${expiresAt},"now":${now()},"crowd":${JSON.stringify(crowd(id))}${presence.on() ? ',"cursors":true' : ''}`; // now: 보는 기기 시계가 달라도 남은 시간을 맞게
    send(res, 200, 'application/json; charset=utf-8', url.searchParams.get('since') === c.v ? `${head},"same":true}` : `${head},"snap":${c.json}}`);
  }

  // 커서 주고받기(보는 사람 → 공유 서버): /enter 와 같은 입구(Host · 토큰 · 상한)를 지난 뒤, 같은 출처 · json · 256바이트 · 입장 쿠키 · 이미 피드를 묻는 보는 사람만.
  // 꼴이 틀리거나 짝 없는 세션이면 조용히 버리고(204), 응답은 주인 커서 하나뿐(보는 사람끼리는 안 보인다)
  async function presenceReq(req, res, url, host, ip) {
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
    if (!gate && handles.get(x.who?.key ?? id)?.firstIp !== ip) return notFound(res); // 이메일 초대(입장 쿠키 없음): 그 v 를 처음 본 곳에서만 — 남의 v 로 커서를 덮어쓰지 못하게
    // 공용 요청 자리(inflight)를 쓰지 않는 작은 한도: 보는 사람마다 동시 1 · 전체 동시 10 · 본문 1초 — 느린 본문으로 피드 자리를 묶지 못하게
    if (presActive >= presenceLimits.active || presActiveId.has(id)) return busy(res, 'requests');
    presActive++;
    presActiveId.add(id);
    let r;
    try { r = await readSmall(req, presenceLimits.body, presenceLimits.bodyMs); } finally { presActive--; presActiveId.delete(id); }
    if (r.error === 'too-big') return send(res, 413, 'application/json; charset=utf-8', '{}', { Connection: 'close' });
    // 기다리는 사이 주인이 껐거나 · 내보냈거나 · 끝났으면 받지 않는다(커서 줄을 다시 만들지 않게)
    if (!presence.on() || isClosed || now() >= expiresAt || !seen.has(id) || (gate && !gate.session(req)) || (banned.get(ip) ?? 0) > now()) return notFound(res);
    const p = r.error ? null : parseCursor(r.text);
    if (!p) return send(res, 204, 'text/plain; charset=utf-8', '');
    const view = seen.get(id)?.who?.view;
    const label = view?.kind === 'typed' ? { name: view.name } : view?.kind === 'anon' ? { anon: view.anon } : null; // 이메일은 이름표로 쓰지 않는다
    const got = presence.viewer(id, label, p.c);
    if (got === 'busy') return busy(res, 'requests');
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ cursors: presence.forViewer() }));
  }

  // 주인이 「내보내기」: 그 보는 사람의 입장 세션을 없애고(잠깐 쉬어 seen 에 없어도) 그 IP 를 10분 막는다 — 미리보기('local') · 'unknown' 묶음은 IP 를 막지 않음
  function kick(h) {
    const hk = typeof h === 'string' ? byHandle.get(h) : null;
    if (!hk) return false;
    const { ip } = handles.get(hk);
    const blockIp = ip !== 'local' && ip !== 'unknown';
    gate?.kick(hk, blockIp ? ip : null); // PIN 입장 세션(없으면 아무 일 없음)
    if (blockIp) banned.set(ip, now() + 10 * 60_000);
    if (hk.startsWith('email:')) bannedKeys.add(hk); // 이메일 초대: IP 만 막으면 휴대폰 데이터 · VPN 으로 바로 다시 들어와서
    for (const [id, x] of seen) if (id === hk || x.who?.key === hk) { seen.delete(id); presence.drop(id); }
    handles.delete(hk);
    byHandle.delete(h);
    return true;
  }
  const knows = (h) => typeof h === 'string' && byHandle.has(h);

  async function handle(req, res) {
    const host = String(req.headers.host ?? '').toLowerCase();
    if (isClosed || now() >= expiresAt || !hosts.has(host) || !['GET', 'HEAD', 'POST'].includes(req.method)) return notFound(res);
    const url = new URL(req.url, 'http://share.invalid');
    const m = url.pathname.match(/^\/s\/([A-Za-z0-9_-]+)(\/[A-Za-z0-9._-]*)?$/);
    if (!m || !same(m[1], token)) return notFound(res);
    const t = now();
    if (t - windowAt > limits.windowMs) { windowAt = t; windowCount = 0; perIp.clear(); }
    const ip = ipOf(req, host);
    if ((banned.get(ip) ?? 0) > t) return notFound(res);
    const mine = (perIp.get(ip) ?? 0) + 1;
    perIp.set(ip, mine);
    if (++windowCount > limits.requests || mine > limits.requestsPerIp) return busy(res, 'requests');
    const rest = m[2] ?? '';
    const postOk = (rest === '/enter' && Boolean(gate)) || (rest === '/presence' && presence.on());
    if ((req.method === 'POST') !== postOk) return notFound(res); // POST 는 PIN 입장 · 커서(켰을 때만) 뿐(GET 으로는 없음)
    // PIN 입장은 공용 요청 자리(inflight)를 쓰지 않는다 — 느린 본문으로 피드 자리를 묶지 못하게(입장만의 작은 한도 · 5초 제한은 pin.mjs)
    if (req.method === 'POST' && rest === '/presence') return await presenceReq(req, res, url, host, ip); // 공용 자리(inflight) 대신 자기 작은 한도
    if (req.method === 'POST' && rest === '/enter') {
      const r = await gate.enter(req, { ip, origin: `${tunnelHosts.has(host) ? 'https' : 'http'}://${host}`, secure: tunnelHosts.has(host), path: `/s/${m[1]}/` });
      if (res.destroyed) return;
      return send(res, r.code, 'application/json; charset=utf-8', JSON.stringify(r.body), { ...(r.cookie ? { 'Set-Cookie': r.cookie } : {}), ...(r.code === 413 ? { Connection: 'close' } : {}) });
    }
    if (inflight >= limits.inflight) return busy(res, 'requests');
    inflight++;
    try {
      if (rest === '') return send(res, 302, 'text/plain; charset=utf-8', '', { Location: `${m[1]}/` }); // /s/<토큰> → /s/<토큰>/ (상대 주소라 파일 경로가 맞게)
      if (rest === '/feed') return await feed(req, res, url, ip, host);
      const name = rest === '/' ? 'index.html' : rest.slice(1);
      return Object.hasOwn(assets, name) ? send(res, 200, assets[name].type, assets[name].body) : notFound(res); // __proto__ 같은 이름에 속지 않게
    } finally {
      inflight--;
    }
  }

  return {
    handle,
    // 잠금 · 풀기 때(본체가 부름): 목록 · 대화 캐시를 모두 버린다 — 다음 요청은 새로 만든 판
    invalidate: () => { gen += 1; cache = null; sessCache.clear(); sessMaking.clear(); },
    allowHost: (h, { tunnel = false } = {}) => { const x = String(h).toLowerCase(); hosts.add(x); if (tunnel) tunnelHosts.add(x); },
    close: () => { isClosed = true; seen.clear(); perIp.clear(); cache = null; sessCache.clear(); gate?.clear(); presence.clear(); handles.clear(); byHandle.clear(); bannedKeys.clear(); },
    presence: { on: presence.on, set: presence.set, owner: presence.owner, forOwner: presence.forOwner },
    kick,
    knows, // 끄면 입장 쿠키도 모두 무효
    viewers,
    viewerList,
    closed: () => isClosed || now() >= expiresAt,
    resetPin: (next) => gate?.resetPin(next),
    frozen: () => Boolean(gate?.frozen()),
  };
}
