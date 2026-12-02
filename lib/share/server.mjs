// 공유 서버의 요청 처리 — 터널(cloudflared)로 바깥에서 들어오는 요청은 4545 본체가 아니라 이 처리 함수만 만난다.
// 일부러 좁게: 파일 · 프로세스에 닿는 모듈(fs · child_process)을 불러오지 않고(test/share-server.test.mjs 가 import 를 검사),
// 본체가 넘겨준 함수 snapshot()(고른 세션의 가림 처리된 대화) 과 화면 파일 내용(assets)만 쓴다.
// 경로는 셋뿐: 보기 페이지 /s/<토큰>/ · 그 화면 파일 /s/<토큰>/<이름> · 2초 폴링 피드 /s/<토큰>/feed?since=
// (빠른 터널은 SSE 를 지원하지 않아 폴링). 쓰기 · 명령 · /api 는 없다 — GET · HEAD 밖은 모두 404.
// 틀린 토큰 · 끝난 공유 · 모르는 Host · 모르는 경로는 모두 같은 404(무엇이 틀렸는지 알려 주지 않는다)
import crypto from 'node:crypto';

// 상한: 빠른 터널은 동시 요청 200 이 넘으면 429(Cloudflare 문서) — 그보다 한참 아래로.
// 보는 사람 20명 × 2초 폴링 = 초당 10번이 보통, 10초 300번(초당 30)은 새로 고침이 몰려도 넉넉하고 그 이상은 429
export const SHARE_LIMITS = { viewers: 20, viewerIdleMs: 8_000, windowMs: 10_000, requests: 300, inflight: 40 };
const SNAP_MS = 1_500; // 보는 사람이 여럿이어도 스냅샷은 1.5초에 한 번만 만든다

// 엄격한 CSP: 스크립트 · 모양은 같은 곳 파일만(인라인 없음), 다른 곳으로 연결 · 폼 · 틀(iframe) 안 띄우기 없음
export const SHARE_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
const VIEWER_RE = /^[a-f0-9]{16,32}$/; // 보기 페이지가 만든 난수(보는 사람 수 세기용 — 사람 · 기기를 알아내지 않는다)

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/**
 * token      32바이트 이상 난수(base64url) — 주소 /s/<token>/ 의 열쇠
 * expiresAt  끝나는 시각(ms). 지나면 모든 요청 404
 * snapshot() 고른 세션의 가림 처리된 스냅샷(lib/share/snapshot.mjs 모양) — 본체가 넘긴다
 * assets     { 'index.html': { type, body }, 'share.js': … } — 본체가 켤 때 읽어 넘긴 보기 페이지 파일
 * 돌려줌 { handle(req, res), allowHost(host), close(), viewers(), closed() }
 */
export function createShareHandler({ token, expiresAt, snapshot, assets, now = Date.now, limits = SHARE_LIMITS }) {
  if (!/^[A-Za-z0-9_-]{43,}$/.test(String(token))) throw new Error('공유 토큰은 32바이트 이상 난수여야 해요');
  const hosts = new Set();
  const seen = new Map(); // 보는 사람 난수 → 마지막 요청 시각
  let isClosed = false, inflight = 0, windowAt = 0, windowCount = 0, cache = null;

  const send = (res, code, type, body, extra = {}) => {
    res.writeHead(code, { ...SHARE_HEADERS, 'Content-Type': type, ...extra });
    res.end(body);
  };
  const notFound = (res) => send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  const busy = (res, why) => send(res, 429, 'application/json; charset=utf-8', JSON.stringify({ busy: why }), { 'Retry-After': '5' });

  function viewers() {
    const t = now();
    for (const [v, at] of seen) if (t - at > limits.viewerIdleMs) seen.delete(v);
    return seen.size;
  }

  async function feed(res, url) {
    const v = url.searchParams.get('v') ?? '';
    if (!VIEWER_RE.test(v)) return notFound(res);
    if (!seen.has(v) && viewers() >= limits.viewers) return busy(res, 'viewers');
    seen.set(v, now());
    if (!cache || now() - cache.at > SNAP_MS) {
      const snap = await snapshot();
      const json = JSON.stringify(snap);
      cache = { at: now(), v: crypto.createHash('sha256').update(json).digest('hex').slice(0, 16), json };
    }
    if (isClosed || now() >= expiresAt) return notFound(res); // 스냅샷을 만드는 사이 꺼졌으면 보내지 않는다
    const head = `{"v":"${cache.v}","expiresAt":${expiresAt},"now":${now()}`; // now: 보는 기기 시계가 달라도 남은 시간을 맞게
    send(res, 200, 'application/json; charset=utf-8', url.searchParams.get('since') === cache.v ? `${head},"same":true}` : `${head},"snap":${cache.json}}`);
  }

  async function handle(req, res) {
    if (isClosed || now() >= expiresAt || !hosts.has(String(req.headers.host ?? '').toLowerCase()) || (req.method !== 'GET' && req.method !== 'HEAD')) return notFound(res);
    const url = new URL(req.url, 'http://share.invalid');
    const m = url.pathname.match(/^\/s\/([A-Za-z0-9_-]+)(\/[A-Za-z0-9._-]*)?$/);
    if (!m || !same(m[1], token)) return notFound(res);
    const t = now();
    if (t - windowAt > limits.windowMs) { windowAt = t; windowCount = 0; }
    if (++windowCount > limits.requests || inflight >= limits.inflight) return busy(res, 'requests');
    inflight++;
    try {
      const rest = m[2] ?? '';
      if (rest === '') return send(res, 302, 'text/plain; charset=utf-8', '', { Location: `${m[1]}/` }); // /s/<토큰> → /s/<토큰>/ (상대 주소라 파일 경로가 맞게)
      if (rest === '/feed') return await feed(res, url);
      const name = rest === '/' ? 'index.html' : rest.slice(1);
      return Object.hasOwn(assets, name) ? send(res, 200, assets[name].type, assets[name].body) : notFound(res); // __proto__ 같은 이름에 속지 않게
    } finally {
      inflight--;
    }
  }

  return {
    handle,
    allowHost: (h) => void hosts.add(String(h).toLowerCase()),
    close: () => { isClosed = true; seen.clear(); cache = null; },
    viewers,
    closed: () => isClosed || now() >= expiresAt,
  };
}
