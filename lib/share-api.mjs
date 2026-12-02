// 실시간 읽기 공유(본체 쪽): 세션 패널 「공유…」 → 공유 서버(lib/share/server.mjs)를 127.0.0.1:<빈 포트> 에 띄우고
// cloudflared 터널(lib/share-tunnel.mjs)을 이어 https://<이름>.trycloudflare.com/s/<토큰>/ 링크를 만든다.
// 4545 본체는 아무것도 바뀌지 않는다(127.0.0.1 · Host · Origin · 쿠키 그대로) — 바깥 요청은 공유 서버만 만나고,
// 공유 서버는 여기서 넘기는 snapshot()(고른 세션의 가림 처리된 대화) 하나만 쓴다. 동시에 공유는 하나만.
// 끝나는 때: 「공유 끄기」 · 만료 · 터널이 끝남 · 공유 서버 오류 · 본체 종료(종료 훅) — 언제나 자기가 띄운 자식만 끈다
// 경로: GET /api/share(지금 상태 · cloudflared 있는지) · POST /api/share/start · /stop · /new-pin(링크 + PIN 의 새 PIN) (본체 로그인 · 출처 검사를 거친 뒤)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createShareHandler } from './share/server.mjs';
import { buildSnapshot } from './share/snapshot.mjs';
import { buildDashSnapshot } from './share/dash.mjs';
import { PRESENCE_LIMITS } from './share/presence.mjs';
import { newPin } from './share/pin.mjs';
import { startTunnel, demoTunnel, checkEmails, cloudflaredVersion, INSTALL_CMD, INSTALL_URL, USAGE_RE } from './share-tunnel.mjs';
import { jsonBody } from './body.mjs';
import { isObject, KEY_RE } from './validate.mjs';
import { sendJson, logTime } from './respond.mjs';
import { langOf, tr } from './i18n.mjs';
import { termLog } from './lang-pref.mjs';

export const SHARE_MINUTES = [15, 60, 240];
// 방식: 「링크 + PIN」(기본 — 보는 사람이 우리 입장 화면에서 6자리 PIN) · 「이메일 초대」(Cloudflare Access 이메일 인증).
// 인증 없는 「게시」는 잠갔다(사용자 결정 2026-12-02) — 화면에 없고 서버도 거절
export const SHARE_MODES = ['pin', 'invite'];
// 끈 뒤 이만큼은 공유 서버 · 터널을 남겨 모든 요청에 404 만 준다(내용은 이미 막힘) — 2초마다 묻는 보기 페이지가 「공유가 끝났어요」로
// 바뀌고 받은 내용을 지우게. 바로 닫으면 페이지는 연결 끊김으로만 보고 마지막 내용을 띄운 채 다시 시도했다(데모 확인 2026-12-02)
export const STOP_GRACE_MS = 2500;
// Cloudflare 의 빠른 터널 만들기가 잠깐 거절될 때(429 · Tunnelstore — 몇 초 뒤 다시 누르면 되던 것, 2026-12-02 실사용): 3초 → 8초 → 15초 뒤 최대 3번 다시
export const RETRY_MS = [3000, 8000, 15000];
// 실패 종류: Cloudflare 가 바쁨(429) · 정말 연결 문제(이름 찾기 · 연결 거부 등) · 그 밖 — 문구를 나눈다(인터넷 문구는 연결 문제일 때만)
export function tunnelFailKind(msg) {
  const m = String(msg ?? '');
  if (USAGE_RE.test(m)) return 'usage'; // 이 cloudflared 가 우리 인자를 모름 — 다시 시도하지 않는다
  if (/status 429|Tunnelstore request failed/i.test(m)) return 'busy';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|no such host|network is unreachable|connection refused|dial tcp|i\/o timeout/i.test(m)) return 'network';
  return 'other';
}
// 보기 페이지 파일: public/share 의 셋 + 본체와 같이 쓰는 색 토큰 · 마크다운(본체 화면 js 는 싣지 않는다)
const ASSETS = { 'index.html': 'share/index.html', 'share.js': 'share/share.js', 'dash.js': 'share/dash.js', 'wide.js': 'share/wide.js', 'wide.css': 'share/wide.css', 'org.js': 'share/org.js', 'together.js': 'share/together.js', 'together.css': 'share/together.css', 'org.css': 'share/org.css', 'dict.js': 'share/dict.js', 'share.css': 'share/share.css', 'base.css': 'css/00-base.css', 'md.js': 'js/00-md.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
// 가림에 더할 이 Mac 의 이름(사용자 · 호스트 — 셸 프롬프트 user@Hostname). 공유 구역(lib/share/)은 os 를 부르지 않아 여기서 읽어 넘긴다
export const machineNames = () => { const h = os.hostname(); let u = ''; try { u = os.userInfo().username; } catch { /* 없는 계정 */ } return [...new Set([u, h, h.split('.')[0]].filter(Boolean))]; };
export const readAssets = (publicDir) => Object.fromEntries(Object.entries(ASSETS).map(([name, rel]) => [name, { type: TYPES[path.extname(rel)], body: fs.readFileSync(path.join(publicDir, rel)) }]));

/**
 * deps:
 *   findSession(key)            지금 목록의 세션(없으면 null)
 *   promptHistory(key, lang)    세션 기록(lib/history-api.mjs)
 *   listen(handler)             공유 서버를 127.0.0.1:<빈 포트> 에 연다 → { port, close(), onError(fn) } (서버를 여는 곳은 server.mjs 하나라 거기서 받는다)
 *   cloudflared()               cloudflared 경로(없으면 null) — 누를 때마다 다시 찾는다(설치 뒤 「다시 확인」)
 *   publicDir                   보기 페이지 파일 폴더
 *   sessions() · usage() · links() · sysload()   대시보드 보기 공유의 목록 · 사용 한도 · 세션 사이 메시지 · 컴퓨터 전체 CPU/메모리(본체의 지금 상태)
 *   isLocked(s)                 잠긴 세션인지(lib/session-lock.mjs) — 공유 시작을 거절하고, 스냅샷도 매번 다시 본다
 *   demo, realTunnel            데모 모드면 기본이 가짜 터널(demoTunnel — 바깥 연결 없음). realTunnel(DASHBOARD_DEMO_REAL_TUNNEL=1)일 때만 진짜 cloudflared
 *   names                       가림에 더할 낱말(기본 machineNames())
 *   retryMs                     Cloudflare 가 바쁠 때 다시 시도 간격(RETRY_MS, 시험은 짧게)
 *   graceMs                     끈 뒤 404 만 주며 기다리는 시간(STOP_GRACE_MS, 시험은 0)
 *   tunnel, now, log, hooks     시험용 — 가짜 터널 · 시계 · 로그(기본 터미널 언어 termLog) · 종료 훅 등록(기본 process)
 */
export function createShareApi({ findSession, promptHistory, listen, cloudflared, publicDir, isLocked = () => false, sessions = () => [], usage = () => null, links = () => [], sysload = () => null, demo = false, realTunnel = false, tunnel, names = machineNames(), now = Date.now, log = termLog, hooks = process, graceMs = STOP_GRACE_MS, retryMs = RETRY_MS }) {
  const fake = demo && !realTunnel && !tunnel; // 데모의 스크린샷 · 시험이 실수로 인터넷에 나가지 않게
  tunnel ??= fake ? demoTunnel : startTunnel;
  let cur = null; // { token, key, title, mode, emails, minutes, expiresAt, link, handler, server, tun, timer }
  let starting = false;
  let startingKey = null; // 켜는 중인 세션(터널 대기 · 429 재시도 중에 그 세션을 잠그면 취소하려고)
  let retry = null; // 다시 시도 중이면 { n, of } — 공유 창이 「다시 시도하는 중(n/of)」
  let cancelled = false; // 켜는 중에 「공유 끄기」 — 터널이 뜨자마자 정리한다(끈 줄 알았는데 켜지는 일이 없게)
  const alive = new Set(); // 아직 터널이 살아 있는 공유(켜진 것 + 끄는 중 404 만 주며 기다리는 것)

  // 본체가 끝날 때(정상 종료 · 신호 · 처리 안 된 오류) 자식 cloudflared 를 남기지 않는다 — 터널이 살아 있을 때만 걸고, 다 끝나면 뗀다
  const onExit = () => { for (const c of alive) try { c.tun?.stop(); } catch { /* 끝나는 중 */ } };
  const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
  const onSignal = (sig) => { onExit(); hooks.exit(SIGNALS[sig]); };
  const armHooks = (on) => {
    hooks[on ? 'on' : 'removeListener']('exit', onExit);
    for (const sig of Object.keys(SIGNALS)) hooks[on ? 'on' : 'removeListener'](sig, onSignal);
  };

  async function stop(why = '끄기') {
    const c = cur;
    if (!c) return;
    cur = null;
    clearTimeout(c.timer);
    c.handler.close(); // 먼저 모든 요청을 404 로 — 기다리는 동안에도 내용이 나가지 않게
    log(logTime(), `[공유] 껐어요 — ${why}`);
    if (graceMs && why !== '터널이 끝남') await new Promise((r) => setTimeout(r, graceMs).unref?.());
    await Promise.allSettled([c.tun?.stop(), c.server?.close()]);
    alive.delete(c);
    if (!alive.size) armHooks(false);
  }

  // kind: 'session'(세션 하나, 기본) · 'dash'(대시보드 보기 — 떠 있는 세션 목록 + 고른 세션 대화, 보기 전용)
  async function start({ kind = 'session', key, mode, emails, minutes }, lang) {
    const dash = kind === 'dash';
    if (!dash && kind !== 'session') return [400, { error: '공유 종류가 잘못됐어요' }];
    if (!dash && !KEY_RE.test(String(key))) return [400, { error: '세션을 고르지 않았어요' }]; // 꼴 검사가 먼저(찾기 전에)
    const s = dash ? null : findSession(key);
    if (!dash) {
      if (!s) return [404, { error: '목록에 없는 세션이에요' }];
      if (isLocked(s)) return [423, { code: 'locked', error: '잠긴 세션은 공유할 수 없어요' }];
    }
    if (mode === 'public') return [400, { code: 'public-locked', error: '인증 없는 게시는 쓸 수 없어요 — 링크 + PIN 이나 이메일 초대를 골라 주세요' }];
    if (!SHARE_MODES.includes(mode)) return [400, { error: '공유 방식을 골라 주세요' }];
    if (!SHARE_MINUTES.includes(minutes)) return [400, { error: '공유 시간은 15분 · 1시간 · 4시간 중 하나예요' }];
    let invite = [];
    if (mode === 'invite') {
      const r = checkEmails(emails);
      if (r.error) return [400, { error: r.error }];
      invite = r.emails;
    }
    const bin = fake ? 'demo' : cloudflared();
    if (!bin) return [409, { code: 'no-cloudflared', error: 'cloudflared 가 없어요 — brew install cloudflared 로 설치해 주세요' }];
    const token = crypto.randomBytes(32).toString('base64url'); // 43글자 — 주소에 실리는 유일한 열쇠
    const pin = mode === 'pin' ? newPin() : null; // 공유 창에만 보인다(링크 · 보기 페이지 · 로그에는 싣지 않음)
    const expiresAt = now() + minutes * 60_000;
    let c = null;
    // 대시보드 보기: 세션은 공유마다 새로 만든 불투명 id 로만(진짜 key 와의 짝은 이 메모리에만). 잠긴 · 끝난 · 모르는 세션의 대화는 null(→ 404)
    const ids = new Map(), keys = new Map();
    const idOf = (k) => { let id = ids.get(k); if (!id) { id = crypto.randomBytes(12).toString('base64url'); ids.set(k, id); keys.set(id, k); } return id; };
    const dropId = (k) => { const id = ids.get(k); if (id) { ids.delete(k); keys.delete(id); } }; // 잠기면 짝을 지운다 — 풀리면 새 id
    const viewable = (k) => { const ss = k ? findSession(k) : null; return ss && ss.status !== 'ended' && !isLocked(ss) ? ss : null; };
    const sessionSnapshot = async (id) => {
      const ss = viewable(keys.get(id));
      if (!ss) return null;
      const items = await promptHistory(ss.key, lang).catch(() => []);
      const again = viewable(keys.get(id)); // 기록을 읽는 사이 잠겼으면 내보내지 않는다(보안 검토 3)
      return again ? buildSnapshot({ session: again, items, names }) : null;
    };
    const handler = createShareHandler({ names,
      token, expiresAt, now, assets: readAssets(publicDir), pin, sessionSnapshot: dash ? sessionSnapshot : null, knownSession: (id) => Boolean(viewable(keys.get(id))), // 잠긴 · 끝난 세션의 id 는 바로 모름
      // 전체로 많이 틀리면 새 입장만 얼린다(공유 · 이미 들어온 사람은 그대로) — 주인이 공유 창에서 「새 PIN 발급」 또는 「공유 끄기」
      onFrozen: () => { if (cur === c) log(logTime(), '[공유] PIN 을 여러 번 틀려 새 입장을 막았어요'); },
      // 공유 중에 잠기면(그 순간 공유는 꺼지지만) 혹시라도 내용이 나가지 않게 스냅샷마다 다시 본다 — 잠겼으면 빈 판
      snapshot: dash ? async () => buildDashSnapshot({ sessions: sessions(), usage: usage(), links: links(), sys: sysload(), idOf, dropId, isLocked, names }) : async () => (isLocked(findSession(key) ?? { key, title: s.title }) ? buildSnapshot({ session: null, items: [] }) : buildSnapshot({ session: findSession(key), items: await promptHistory(key, lang).catch(() => []), names })),
    });
    c = { idOfKey: (k) => (viewable(k) ? ids.get(k) : null), keyOfId: (id) => (viewable(keys.get(id)) ? keys.get(id) : null), token, kind: dash ? 'dash' : 'session', key: dash ? null : key, title: dash ? '' : s.title, mode, emails: invite, pin, minutes, expiresAt, handler, server: null, tun: null, timer: null, link: null };
    try {
      c.server = await listen((req, res) => handler.handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); else res.destroy(); }));
      handler.allowHost(`127.0.0.1:${c.server.port}`); // 이 Mac 에서 미리 보기
      // Cloudflare 가 바쁘면(429) 새 자식으로 다시 — 앞 자식은 끝난 뒤에만 거절이 오므로 겹치지 않는다. 켜는 중 끄기는 기다리는 사이에도 본다
      for (let i = 0; !cancelled; i++) {
        try { c.tun = await tunnel({ bin, port: c.server.port, emails: invite }); break; } catch (e) {
          if (tunnelFailKind(e.message) !== 'busy' || i >= retryMs.length) throw e;
          retry = { n: i + 1, of: retryMs.length };
          log(logTime(), `[공유] Cloudflare 가 바빠 다시 시도해요(${retry.n}/${retry.of})`);
          await new Promise((r) => setTimeout(r, retryMs[i]));
        }
      }
      if (cancelled) throw Object.assign(new Error('켜는 중에 껐어요'), { cancelled: true }); // 터널이 뜬 직후에도 다시 본다
      if (!dash && isLocked(findSession(key) ?? { key, title: s.title })) throw Object.assign(new Error('켜는 중에 잠김'), { locked: true }); // 켜는 사이 잠겼으면 켜지 않는다
      handler.allowHost(c.tun.host, { tunnel: true }); // 이 Host 로 온 요청만 CF-Connecting-IP 로 IP 별 상한
    } catch (e) {
      handler.close();
      await Promise.allSettled([c.tun?.stop(), c.server?.close()]);
      if (e.locked) { log(logTime(), '[공유] 켜는 중에 세션이 잠겨 정리했어요'); return [423, { code: 'locked', error: '잠긴 세션은 공유할 수 없어요' }]; }
      if (e.cancelled) { log(logTime(), '[공유] 켜는 중에 꺼서 정리했어요'); return [409, { code: 'cancelled', error: '켜는 중에 공유를 껐어요' }]; }
      log(logTime(), '[공유] 켜지 못했어요:', e.message);
      const kind = tunnelFailKind(e.message);
      if (kind === 'usage') return [502, { code: 'cloudflared-usage', error: 'cloudflared 가 대시보드가 쓰는 옵션을 몰라요 — cloudflared 를 업데이트하거나 대시보드를 업데이트해 주세요(브루: brew upgrade cloudflared)' }];
      if (kind === 'busy') return [503, { code: 'cloudflare-busy', error: 'Cloudflare 가 지금 새 링크 만들기를 막고 있어요 — 1분쯤 뒤 다시 해 주세요' }];
      if (kind === 'network') return [502, { code: 'network', error: '공유 링크를 만들지 못했어요 — 인터넷 연결을 확인하고 다시 해 주세요' }];
      return [502, { code: 'tunnel', error: '공유 링크를 만들지 못했어요 — 잠시 뒤 다시 해 주세요' }];
    }
    c.link = `${c.tun.url}/s/${token}/`;
    c.startedAt = now(); // 링크가 나온 때 — 화면이 「준비 중 · N초 뒤」를 센다(빠른 터널 주소가 퍼지는 시간, 바깥 확인 요청은 하지 않음)
    cur = c;
    if (!alive.size) armHooks(true);
    alive.add(c);
    c.timer = setTimeout(() => stop('만료'), expiresAt - now());
    c.timer.unref?.();
    c.tun.done.then(() => { if (cur === c) stop('터널이 끝남'); });
    c.server.onError?.(() => { if (cur === c) stop('공유 서버 오류'); });
    log(logTime(), `[공유] 켰어요 — ${mode === 'invite' ? `초대 ${invite.length}명` : '링크 + PIN'} · ${minutes}분`);
    return [200, status()];
  }

  function status() {
    if (!cur) return { on: false, starting, ...(starting && retry ? { retry } : {}) };
    const { kind, key, title, mode, emails, pin, minutes, expiresAt, link, startedAt } = cur;
    return { on: true, starting, kind, key, title, mode, emails, pin, minutes, expiresAt, link, startedAt, together: cur.handler.together.on(), chatOn: cur.handler.together.chatOn(), frozen: cur.handler.frozen(), viewers: cur.handler.viewers(), viewerList: cur.handler.viewerList(), now: now() };
  }

  let cfCache = null; // { bin, version } — 상태를 물을 때마다 cloudflared 를 실행하지 않게(?refresh 면 다시)
  async function cfInfo(refresh) {
    if (fake) return { installed: true, version: 'demo', installCmd: INSTALL_CMD, installUrl: INSTALL_URL };
    const bin = cloudflared();
    if (refresh || !cfCache || cfCache.bin !== bin) cfCache = { bin, version: await cloudflaredVersion(bin) };
    return { installed: Boolean(cfCache.version), version: cfCache.version, installCmd: INSTALL_CMD, installUrl: INSTALL_URL };
  }

  async function route(req, res, url) {
    const lang = langOf(req);
    const reply = (code, obj) => sendJson(res, code, obj.error ? { ...obj, error: tr(obj.error, lang) } : obj);
    if (req.method === 'GET' && url.pathname === '/api/share') return reply(200, { ...status(), cloudflared: await cfInfo(url.searchParams.has('refresh')) });
    if (req.method !== 'POST') return reply(404, { error: '없는 파일이에요' });
    // 새 PIN 발급: 얼린 입장을 다시 열고 셈을 처음부터(이미 들어온 사람은 그대로) — 링크 + PIN 공유일 때만
    if (url.pathname === '/api/share/new-pin') {
      if (cur?.mode !== 'pin') return reply(409, { error: '링크 + PIN 공유가 켜져 있지 않아요' });
      cur.pin = newPin();
      cur.handler.resetPin(cur.pin);
      log(logTime(), '[공유] 새 PIN 을 발급했어요');
      return reply(200, status());
    }
    // 함께 보기(대시보드 보기만): 켜기 · 끄기(끄면 공유 서버의 presence · chat 이 본문 전에 404) · 채팅 끄기(위치는 그대로) ·
    // 주인 위치 알리고 보는 위치 · 채팅 받기(세션 key ↔ 불투명 id 는 여기서만) · 주인 채팅(「공유한 사람」) · 내보내기
    if (['/api/share/together', '/api/share/chat-off', '/api/share/presence', '/api/share/chat', '/api/share/kick'].includes(url.pathname)) {
      const body = await jsonBody(req, res);
      if (body === undefined) return;
      if (!isObject(body)) return reply(400, { error: '요청 형식이 잘못됐어요' });
      if (!cur) return reply(409, { error: '공유가 켜져 있지 않아요' });
      if (url.pathname === '/api/share/kick') {
        if (typeof body.h !== 'string' || !cur.handler.knows(body.h)) return reply(404, { error: '그 보는 사람이 없어요' });
        // PIN 이 같으면 다른 곳(IP)에서 다시 들어올 수 있어서 — 주인이 고르면 새 PIN 도(이미 들어온 다른 사람은 그대로).
        // 새 PIN 을 먼저, 내보내기는 그 뒤에 — 내보내기가 거는 IP 잠금을 새 PIN 이 지우지 않게(resetPin 은 IP 잠금을 건드리지 않지만 순서로도 지킨다)
        if (body.newPin === true && cur.mode === 'pin') { cur.pin = newPin(); cur.handler.resetPin(cur.pin); }
        cur.handler.kick(body.h);
        log(logTime(), `[공유] 보는 사람을 내보냈어요${body.newPin === true && cur.mode === 'pin' ? ' · 새 PIN 발급' : ''}`);
        return reply(200, status());
      }
      if (cur.kind !== 'dash') return reply(409, { error: '대시보드 보기 공유에서만 쓸 수 있어요' });
      const tg = cur.handler.together;
      // 함께 보기는 보는 사람 10명까지(요청량) — 이미 넘게 보고 있으면 켜지 않는다
      if (url.pathname === '/api/share/together') {
        if (body.on === true && cur.handler.viewers() > PRESENCE_LIMITS.viewers) return reply(409, { code: 'viewers-over', error: '보는 사람이 10명 이하일 때 켤 수 있어요' });
        tg.set(body.on === true);
        log(logTime(), `[공유] 함께 보기 ${body.on === true ? '켬' : '끔'}`);
        return reply(200, status());
      }
      if (!tg.on()) return reply(409, { error: '함께 보기가 꺼져 있어요' });
      if (url.pathname === '/api/share/chat-off') { tg.setChat(body.off !== true); log(logTime(), `[공유] 채팅 ${body.off === true ? '끔' : '켬'}`); return reply(200, status()); }
      if (url.pathname === '/api/share/chat') {
        const r = tg.say(body.text);
        if (r.off) return reply(409, { code: 'chat-off', error: '채팅이 꺼져 있어요' });
        if (r.busy) return reply(429, { code: 'busy', error: '조금 천천히 보내 주세요' });
        if (r.bad) return reply(400, { code: 'bad', error: '글은 1~120자예요' });
        return reply(200, { n: r.n });
      }
      // 주인 위치: { s: 세션 key | null, cs } — key → 불투명 id(잠긴 · 짝 없는 세션이면 null). 응답의 보는 위치는 id → key(잠긴 건 뺌)
      const id = typeof body.s === 'string' ? cur.idOfKey(body.s) : null;
      tg.owner(id);
      const views = tg.views().map((v) => { const key = cur.keyOfId(v.s); return key ? { ...v, s: key } : null; }).filter(Boolean);
      const cs = Number.isInteger(body.cs) && body.cs >= 0 ? body.cs : 0;
      return reply(200, { views, chat: tg.since(cs), chatOn: tg.chatOn() });
    }
    if (url.pathname === '/api/share/stop') { if (starting) cancelled = true; void stop(); return reply(200, status()); } // 404 로 기다리는 것은 뒤에서(응답은 바로)
    if (url.pathname !== '/api/share/start') return reply(404, { error: '없는 파일이에요' });
    const body = await jsonBody(req, res);
    if (body === undefined) return;
    if (!isObject(body)) return reply(400, { error: '요청 형식이 잘못됐어요' });
    if (starting) return reply(409, { code: 'starting', error: '공유를 켜는 중이에요' });
    if (cur && body.replace !== true) return reply(409, { code: 'busy', error: '이미 다른 공유가 켜져 있어요' });
    starting = true;
    cancelled = false;
    retry = null;
    startingKey = body.kind !== 'dash' && typeof body.key === 'string' ? body.key : null; // 대시보드 보기는 세션 하나가 아니라 남기지 않는다
    try {
      if (cur) void stop('새 공유'); // 앞 공유는 404 로 기다렸다 닫히고, 새 공유는 새 서버 · 새 터널로 바로
      return reply(...(await start(body, lang)));
    } finally {
      starting = false;
    }
  }

  // 세션을 막 잠갔을 때: 그 세션을 공유 중이면 바로 끈다
  const stopIfKey = (key) => {
    if (cur?.key === key) stop('세션 잠금');
    if (starting && startingKey === key) cancelled = true; // 켜는 중이면 터널이 뜨자마자(또는 재시도 사이에) 정리
  };
  // 잠금 · 풀기 때(lib/lock-api.mjs): 세션 공유면 그 세션이면 끄고, 대시보드 보기면 목록 · 대화 캐시를 버려 다음 요청부터 바로 반영
  const lockChanged = (key) => {
    if (key) stopIfKey(key);
    if (cur?.kind === 'dash') cur.handler.invalidate();
  };
  return { route, stop, status, stopIfKey, lockChanged };
}
