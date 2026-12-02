// 공유의 「링크 + PIN」 입장 — 공유 서버에 처음 생긴 받는 길(POST /s/<토큰>/enter)이라 작고 단단하게 한곳에 둔다.
// 보는 사람이 보기 페이지의 입장 화면에서 6자리 PIN 과 닉네임(선택)을 넣으면, 맞을 때만 이 공유 전용 난수 쿠키를 준다(피드는 그 쿠키가 있어야).
// 받는 것: 같은 출처(Origin · Sec-Fetch-Site) · application/json · 200바이트 이하 · { pin, name } 만. 틀리면 IP 당 5번에 10분 잠금,
// 전체 30번이면 그 공유를 끈다(onLockout). PIN 은 timingSafeEqual 로 견주고, 링크 · 페이지 · 로그 어디에도 싣지 않는다.
// 이 파일도 fs · child_process 를 부르지 않는다(test/share-server.test.mjs 의 import 검사)
import crypto from 'node:crypto';

export const PIN_LIMITS = { body: 200, failsPerIp: 5, lockMs: 10 * 60_000, failsTotal: 30, sessions: 200 };
export const COOKIE = 'ad_share';
// 닉네임: 20글자 이하 · 글자 · 숫자 · 공백 · 몇몇 기호(. _ - ( ) ' @ & +) — 화면에 넣을 때도 늘 이스케이프한다
export const NAME_RE = /^[\p{L}\p{N} ._\-()'@&+]{1,20}$/u;

// 6자리 숫자 PIN(crypto 난수, 앞자리 0 포함)
export const newPin = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

// 닉네임 검사: 비우면 null(익명), 꼴이 아니면 error
export function checkName(raw) {
  const name = String(raw ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!name) return { name: null };
  return NAME_RE.test(name) ? { name } : { error: 'name' };
}

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// 본문: 상한을 넘으면 더 쌓지 않고 거절(too-big). 끊기면 aborted
function readSmall(req, max) {
  return new Promise((resolve) => {
    let size = 0, done = false;
    const chunks = [];
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    req.on('data', (c) => { size += c.length; if (size > max) { finish({ error: 'too-big' }); req.removeAllListeners('data'); req.resume(); return; } chunks.push(c); });
    req.on('end', () => finish({ text: Buffer.concat(chunks).toString('utf8') }));
    req.on('error', () => finish({ error: 'aborted' }));
    req.on('aborted', () => finish({ error: 'aborted' }));
  });
}

/**
 * pin        이 공유의 6자리 PIN
 * expiresAt  공유 끝나는 시각(쿠키 만료도 같게)
 * onLockout  전체로 너무 많이 틀렸을 때(그 공유를 끈다 — 본체가 넘김)
 * 돌려줌 { enter(req, { ip, origin, secure, path }) → { code, body, cookie? }, session(req), clear() }
 */
export function createPinGate({ pin, expiresAt, now = Date.now, onLockout = () => {}, limits = PIN_LIMITS }) {
  if (!/^\d{6}$/.test(String(pin))) throw new Error('PIN 은 6자리 숫자여야 해요');
  const sessions = new Map(); // 쿠키 값 → { name, anon }
  const fails = new Map(); // IP → { n, until }
  let total = 0, anonN = 0, locked = false;

  const session = (req) => {
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) { const s = sessions.get(v.join('=')); if (s) return s; }
    }
    return null;
  };

  async function enter(req, { ip, origin, secure, path }) {
    const reply = (code, body, cookie) => ({ code, body, cookie });
    if (locked) return reply(404, { gone: true });
    // 같은 출처만: 브라우저의 fetch POST 는 Origin 을 붙인다(없거나 다르면 다른 사이트 · 도구)
    const site = req.headers['sec-fetch-site'];
    if (req.headers.origin !== origin || (site && site !== 'same-origin')) return reply(403, { origin: false });
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return reply(415, { type: false });
    const f = fails.get(ip);
    if (f?.until > now()) return reply(429, { locked: Math.ceil((f.until - now()) / 1000) });
    const r = await readSmall(req, limits.body);
    if (r.error === 'too-big') return reply(413, { big: true });
    if (r.error) return reply(400, { bad: true });
    let body;
    try { body = JSON.parse(r.text); } catch { return reply(400, { bad: true }); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((k) => k !== 'pin' && k !== 'name')) return reply(400, { bad: true });
    if (typeof body.pin !== 'string' || !/^\d{6}$/.test(body.pin)) return reply(400, { bad: true });
    const n = checkName(body.name);
    if (n.error || (body.name != null && typeof body.name !== 'string')) return reply(400, { name: false });
    if (!same(body.pin, pin)) {
      const x = f && f.until <= now() && f.n >= limits.failsPerIp ? { n: 0, until: 0 } : (f ?? { n: 0, until: 0 });
      x.n++;
      if (x.n >= limits.failsPerIp) x.until = now() + limits.lockMs;
      fails.set(ip, x);
      if (++total >= limits.failsTotal) { locked = true; sessions.clear(); onLockout(); return reply(404, { gone: true }); }
      return x.until > now() ? reply(429, { locked: Math.ceil(limits.lockMs / 1000) }) : reply(403, { wrong: true, left: limits.failsPerIp - x.n });
    }
    fails.delete(ip);
    if (sessions.size >= limits.sessions) return reply(429, { busy: 'sessions' });
    const id = crypto.randomBytes(24).toString('base64url');
    const s = n.name ? { name: n.name, anon: false } : { name: null, anon: ++anonN };
    sessions.set(id, s);
    const maxAge = Math.max(1, Math.floor((expiresAt - now()) / 1000));
    return reply(200, { ok: true }, `${COOKIE}=${id}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
  }

  return { enter, session, clear: () => { sessions.clear(); fails.clear(); } };
}
