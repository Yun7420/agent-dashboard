// 공유의 「링크 + PIN」 입장 — 공유 서버에 처음 생긴 받는 길(POST /s/<토큰>/enter)이라 작고 단단하게 한곳에 둔다.
// 보는 사람이 보기 페이지의 입장 화면에서 6자리 PIN 과 닉네임(선택)을 넣으면, 맞을 때만 이 공유 전용 난수 쿠키를 준다(피드는 그 쿠키가 있어야).
// 받는 것: 같은 출처(Origin · Sec-Fetch-Site) · application/json · 200바이트 이하(5초 안에) · { pin, name } 만.
// 틀리면 IP 당 5번에 10분 잠금 — 시도는 본문을 기다리기 전에 센다(같은 IP 의 동시 요청으로 잠금을 넘지 못하게, 보안 검토 2026-12-02).
// 전체로 30번 틀리면 공유를 끄지 않고 「새 입장」만 얼린다(이미 들어온 사람 · 피드는 그대로) — 링크만 가진 사람이 모두를 내보내지 못하게.
// 주인이 공유 창에서 「새 PIN 발급」(resetPin)으로 다시 열거나 끈다. /enter 는 따로 작은 동시 한도(전체 5 · IP 당 1)를 쓴다.
// PIN 은 timingSafeEqual 로 견주고, 링크 · 페이지 · 로그 어디에도 싣지 않는다. 이 파일도 fs · child_process 를 부르지 않는다
import crypto from 'node:crypto';
import { visible } from './chat.mjs';

export const PIN_LIMITS = { body: 200, bodyMs: 5_000, failsPerIp: 5, lockMs: 10 * 60_000, failsTotal: 30, sessions: 200, sessionsPerIp: 5, idleMs: 10 * 60_000, active: 5, activePerIp: 1 };
export const COOKIE = 'ad_share';
// 닉네임: 20글자 이하 · 글자 · 숫자 · 공백 · 몇몇 기호(. _ - ( ) ' & +) — @ 는 빼서 이메일 초대의 ✓ 이메일처럼 보이지 않게. 화면에 넣을 때도 늘 글자로만
export const NAME_RE = /^[\p{L}\p{N} ._\-()'&+]{1,20}$/u;

// 6자리 숫자 PIN(crypto 난수, 앞자리 0 포함)
export const newPin = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

// 닉네임 검사: 비우면 null(익명), 꼴이 아니면 error. 보이는 글자로 정리(보이지 않는 글자 · 한글 채움 빼기 — chat.mjs 와 같은 정리)한 뒤 비면 거절,
// 주인 · 관리자처럼 보이는 예약 이름도 거절(채팅에서 주인인 척 못 하게 — NFKC · 대소문자 · 공백 · 기호 무시하고 견줌, 보안 검토 M2)
const RESERVED = new Set(['공유한사람', '공유자', 'sharer', 'owner', 'host', '주인', '관리자', 'admin', 'administrator', 'agentdashboard', '대시보드', 'dashboard']);
const reservedKey = (n) => n.normalize('NFKC').toLowerCase().replace(/[\s._\-()'&+✓]/g, '');
export function checkName(raw) {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return { name: null };
  const name = visible(String(raw));
  if (!name || !NAME_RE.test(name) || RESERVED.has(reservedKey(name))) return { error: 'name' };
  return { name };
}

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// 본문: 상한을 넘거나(too-big) 시간 안에 다 오지 않으면(slow — 연결을 끊는다) 거절. 끊기면 aborted
export function readSmall(req, max, ms) {
  return new Promise((resolve) => {
    let size = 0, done = false;
    const chunks = [];
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { finish({ error: 'slow' }); req.destroy(); }, ms); // 느린 본문으로 자리를 묶어 두지 못하게
    req.on('data', (c) => { size += c.length; if (size > max) { finish({ error: 'too-big' }); req.removeAllListeners('data'); req.resume(); return; } chunks.push(c); });
    req.on('end', () => finish({ text: Buffer.concat(chunks).toString('utf8') }));
    req.on('error', () => finish({ error: 'aborted' }));
    req.on('aborted', () => finish({ error: 'aborted' }));
  });
}

/**
 * pin        이 공유의 6자리 PIN(resetPin 으로 바꿀 수 있다)
 * expiresAt  공유 끝나는 시각(쿠키 만료도 같게)
 * onFrozen   전체로 너무 많이 틀려 새 입장을 얼렸을 때(본체가 공유 창 · 로그에 알린다)
 * 돌려줌 { enter(req, { ip, origin, secure, path }) → { code, body, cookie? }, session(req), resetPin(pin), frozen(), kick(key, ip), clear() }
 *   session(req) → { key, view } | null — key 는 세션마다 달라 같은 닉네임 · 숫자 닉네임이 겹치거나 익명을 사칭하지 못한다
 */
export function createPinGate({ pin, expiresAt, now = Date.now, onFrozen = () => {}, limits = PIN_LIMITS }) {
  if (!/^\d{6}$/.test(String(pin))) throw new Error('PIN 은 6자리 숫자여야 해요');
  const sessions = new Map(); // 쿠키 값 → { key, view, ip, seen }
  const fails = new Map(); // IP → { n: 이번 창의 시도(기다리는 것 포함), until: 잠금 끝 }
  const activeIp = new Map(); // IP → 처리 중인 /enter 수
  let total = 0, anonN = 0, sessionN = 0, active = 0, isFrozen = false;

  const session = (req) => {
    for (const part of String(req.headers.cookie ?? '').split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k !== COOKIE) continue;
      const s = sessions.get(v.join('='));
      if (s) { s.seen = now(); return { key: s.key, view: s.view }; }
    }
    return null;
  };

  // 자리 만들기: 오래(10분) 피드를 묻지 않은 세션부터 비우고, 같은 IP 가 5개를 넘으면 그 IP 의 가장 오래된 것을 비운다
  function makeRoom(ip) {
    for (const [id, s] of sessions) if (now() - s.seen > limits.idleMs) sessions.delete(id);
    const mine = [...sessions].filter(([, s]) => s.ip === ip).sort((a, b) => a[1].seen - b[1].seen);
    while (mine.length >= limits.sessionsPerIp) sessions.delete(mine.shift()[0]);
    return sessions.size < limits.sessions;
  }

  async function enter(req, { ip, origin, secure, path }) {
    const reply = (code, body, cookie) => ({ code, body, cookie });
    // 같은 출처만: 브라우저의 fetch POST 는 Origin 을 붙인다(없거나 다르면 다른 사이트 · 도구)
    const site = req.headers['sec-fetch-site'];
    if (req.headers.origin !== origin || (site && site !== 'same-origin')) return reply(403, { origin: false });
    if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return reply(415, { type: false });
    if (isFrozen) return reply(423, { frozen: true });
    // /enter 만의 동시 한도(공용 요청 자리를 쓰지 않음)
    if (active >= limits.active || (activeIp.get(ip) ?? 0) >= limits.activePerIp) return reply(429, { busy: 'enter' });
    let f = fails.get(ip);
    if (f && f.until && f.until <= now()) f = null; // 잠금이 풀렸으면 새로
    if (f?.until > now() || (f?.n ?? 0) >= limits.failsPerIp) return reply(429, { locked: Math.ceil(((f.until || now() + limits.lockMs) - now()) / 1000) });
    // 시도를 기다리기 전에 센다 — 같은 IP 의 동시 요청이 저마다 「남은 4번」을 보지 못하게
    f ??= { n: 0, until: 0 };
    f.n++;
    fails.set(ip, f);
    active++;
    activeIp.set(ip, (activeIp.get(ip) ?? 0) + 1);
    try {
      const r = await readSmall(req, limits.body, limits.bodyMs);
      if (isFrozen) return reply(423, { frozen: true }); // 기다리는 사이 얼었으면
      if (r.error === 'too-big') return reply(413, { big: true });
      if (r.error) return reply(400, { bad: true });
      let body;
      try { body = JSON.parse(r.text); } catch { return reply(400, { bad: true }); }
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((k) => k !== 'pin' && k !== 'name')) return reply(400, { bad: true });
      if (typeof body.pin !== 'string' || !/^\d{6}$/.test(body.pin)) return reply(400, { bad: true });
      const n = checkName(body.name);
      if (n.error || (body.name != null && typeof body.name !== 'string')) return reply(400, { name: false });
      if (!same(body.pin, pin)) {
        if (f.n >= limits.failsPerIp) f.until = now() + limits.lockMs;
        if (++total >= limits.failsTotal && !isFrozen) { isFrozen = true; onFrozen(); return reply(423, { frozen: true }); }
        return f.until > now() ? reply(429, { locked: Math.ceil(limits.lockMs / 1000) }) : reply(403, { wrong: true, left: limits.failsPerIp - f.n });
      }
      fails.delete(ip);
      if (!makeRoom(ip)) return reply(429, { busy: 'sessions' });
      const id = crypto.randomBytes(24).toString('base64url');
      const sid = ++sessionN; // 목록 키는 세션마다 — 같은 닉네임이 여럿이어도 따로, 익명 번호와 닉네임은 다른 키 공간
      const view = n.name ? { name: n.name, kind: 'typed' } : { anon: ++anonN, kind: 'anon' };
      sessions.set(id, { key: `${view.kind}:${sid}`, view, ip, seen: now() });
      const maxAge = Math.max(1, Math.floor((expiresAt - now()) / 1000));
      return reply(200, { ok: true }, `${COOKIE}=${id}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
    } finally {
      active--;
      const left = (activeIp.get(ip) ?? 1) - 1;
      if (left) activeIp.set(ip, left); else activeIp.delete(ip);
    }
  }

  // 새 PIN 발급(주인이 공유 창에서): 얼린 입장을 다시 열고 전체 셈을 처음부터 — 이미 들어온 사람의 쿠키 · IP 잠금은 그대로
  function resetPin(next) {
    if (!/^\d{6}$/.test(String(next))) throw new Error('PIN 은 6자리 숫자여야 해요');
    pin = next;
    total = 0; // 전체 오답 셈 · 얼림만 처음부터 — IP 잠금(fails)은 그대로(무차별 대입 중인 IP · 방금 내보낸 IP 를 풀지 않게)
    isFrozen = false;
  }

  // 주인이 「내보내기」: 그 입장 세션(쿠키)을 없애고 그 IP 는 10분 동안 다시 들어오지 못하게(잠금과 같은 자리)
  function kick(key, ip) {
    for (const [id, s] of sessions) if (s.key === key) sessions.delete(id);
    if (ip) fails.set(ip, { n: limits.failsPerIp, until: now() + limits.lockMs });
  }

  const alive = (key) => [...sessions.values()].some((s) => s.key === key); // 그 입장 세션이 아직 있나(손잡이 표 정리용)
  return { enter, session, resetPin, kick, alive, frozen: () => isFrozen, clear: () => { sessions.clear(); fails.clear(); } };
}
