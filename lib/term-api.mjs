// 터미널 창(시험)의 입구. 화면은 상태 연결(/events)에 「term」 이벤트로 싣는다 — 터미널마다 끝나지 않는 응답을 따로 두면
// 브라우저의 주소당 연결 6개를 금방 다 써서 셋째 탭부터 입력이 멈췄다. 연결이 열리면 번호(hello)를 주고, 나머지는 그 번호를 단 POST:
//   /api/term/open · close(보기 시작 · 끝) · input(키 · 붙여넣기) · size(칸 · 줄) · away(탭이 가려짐 · 돌아옴 — 세션이 아니라 그 연결의 일)
// 여기 오기 전에 server.mjs 가 Host · 출처 · 로그인 · 잠금을 요청마다 본다. 열어 둔 터미널은 여기서 1초마다 다시 본다.
// 화면은 key 만 보낸다 — tmux 대상은 지금 목록의 세션에서만 온다. 입력 · 화면 글은 로그에 남기지 않는다.
import crypto from 'node:crypto';
import { openControl } from './term-control.mjs';
import { pasteText, cleanText, inLine } from './tmux.mjs';
import { jsonBody } from './body.mjs';
import { createSerial } from './serial.mjs';
import { sendJson, sendText, friendly, PANE_GONE } from './respond.mjs';
import { isObject } from './validate.mjs';

export const MAX_SESSIONS = 10; // 동시에 여는 tmux 연결(서버 전체 — 탭 둘이 한 페이지씩)
export const MAX_TERMS = 5; // 탭 하나가 동시에 보는 터미널 — 화면의 칸 수(29-term-split.js)
export const MAX_VIEWERS = 4; // 한 세션을 같이 보는 탭
const INPUT_MAX = 64 * 1024;
const BACKLOG_MAX = 1024 * 1024; // 탭이 이만큼 못 따라오면 그 터미널만 쉰다
const inRange = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const sizeOk = (b) => inRange(b.cols, 20, 500) && inRange(b.rows, 5, 200);

/** deps: findSession(key) · loggedIn(req) · loginOf(req) 로그인 쿠키 값 · deniedFor(req)(s) 잠김 · demo · open(데모 · 시험용) · checkMs */
export function createTermApi({ demo = false, findSession, loggedIn, loginOf, deniedFor, open = openControl, checkMs = 1000 }) {
  const links = new Map(); // 번호 → 상태 연결 { req, res, login: 연 로그인, terms: key → 끝내기 함수, away: 가려진 탭 }
  const conns = new Map(); // key → { target, ctl: Promise, viewers: Set(끝내기 함수) }
  const closing = new Set(); // 닫는 중인 연결
  const serial = createSerial();
  let stopping = false; // 서버를 끄는 중 — 세션이 끝난 게 아니니 「끝」이라고 하지 않는다(화면이 다시 붙는다)
  const findTerm = (key) => { const s = findSession(key); return s?.tmux && s.status !== 'ended' ? s : null; };

  function connect(key, target) {
    const c = { target, viewers: new Set() };
    conns.set(key, c);
    const drop = () => { if (conns.get(key) === c) conns.delete(key); };
    // 붙기 · 끊기는 한 줄로(inLine). 새로고침이면 닫기가 먼저 줄을 서 있어, 크기를 되돌린 뒤에 다시 붙는다. 기다리는 사이 볼 사람이 없어졌으면 붙지 않는다
    c.ctl = inLine(target, () => {
      if (stopping || !c.viewers.size) throw new Error('볼 사람이 없음');
      return open({ target, onEnd: () => { drop(); for (const end of [...c.viewers]) end(stopping ? null : 'gone'); } });
    });
    c.ctl.catch(drop);
    return c;
  }

  // 붙기보다 늦게 줄을 서니 줄 안에서 붙기를 기다려도 막히지 않는다
  function shut(c) {
    const done = inLine(c.target, () => c.ctl.then((ctl) => ctl.close())).catch(() => {}).then(() => { closing.delete(done); });
    closing.add(done);
    return done;
  }

  // 상태 연결(/events)이 열리면: 추측할 수 없는 번호를 그 연결에만 알려 준다. 끊기면 그 연결로 보던 터미널을 모두 정리한다
  function link(req, res) {
    if (res.destroyed) return;
    const id = crypto.randomBytes(16).toString('hex');
    const l = { req, res, login: loginOf(req), terms: new Map() };
    links.set(id, l);
    res.on('close', () => { links.delete(id); for (const end of [...l.terms.values()]) end(); });
    res.write(`event: hello\ndata: ${JSON.stringify({ id })}\n\n`);
  }

  // 가려진 탭은 5분 동안 보기를 이어 간다(28-term.js) — 자리가 모자라면 그 탭 것부터 비운다. 그 탭은 전 화면을 그대로 두었다가 돌아올 때 다시 연다
  function makeRoom(key, full) {
    for (const o of links.values()) for (const [k, end] of o.away ? [...o.terms] : []) {
      if (!full()) return;
      if (!conns.has(key) || k === key) end('away');
    }
  }

  async function openTerm(req, res, key, l, size) {
    const s = findTerm(key);
    if (!s) return sendText(res, 404, 'tmux 로 띄운 세션만 화면을 볼 수 있어요');
    l.terms.get(key)?.(); // 같은 연결이 또 열면 처음부터
    l.away = false; // 보이는 탭만 연다
    const { target } = s.tmux;
    const full = () => (conns.has(key) ? conns.get(key).viewers.size >= MAX_VIEWERS : conns.size >= MAX_SESSIONS);
    if (l.terms.size < MAX_TERMS) makeRoom(key, full);
    if (l.terms.size >= MAX_TERMS || full()) return sendText(res, 429, '열어 둔 터미널이 너무 많아요 — 다른 탭의 터미널을 닫고 다시 열어 주세요');
    const c = conns.get(key) ?? connect(key, target);
    let remove = null, timer = null, room = BACKLOG_MAX;
    const say = (msg) => l.res.write(`event: term\ndata: ${JSON.stringify({ key, ...msg })}\n\n`);
    const end = (why) => {
      if (!c.viewers.delete(end)) return;
      if (l.terms.get(key) === end) l.terms.delete(key);
      clearInterval(timer);
      remove?.();
      if (why && remove) say({ t: 'end', why });
      // 마지막 탭이 닫히면 우리 연결만 닫는다
      if (c.viewers.size) return;
      if (conns.get(key) === c) conns.delete(key);
      shut(c);
    };
    c.viewers.add(end); // 붙는 동안 들어온 다른 탭도 세도록 기다리기 전에
    l.terms.set(key, end);
    let ctl;
    try {
      ctl = await c.ctl;
      if (size && c.viewers.has(end)) await inLine(target, () => ctl.size(size.cols, size.rows)); // 첫 화면부터 이 칸의 크기로
    } catch (e) {
      if (!c.viewers.has(end)) return sendText(res, 409, PANE_GONE); // 붙기 전에 닫았다
      end();
      if (e?.refuse) return sendText(res, 409, 'tmux 설정(destroy-unattached · exit-unattached) 때문에 여기서 열면 닫을 때 세션이 꺼질 수 있어 열지 않았어요');
      return sendText(res, ...friendly(e, '세션 화면을 읽지 못했어요'));
    }
    if (!c.viewers.has(end)) return sendText(res, 409, PANE_GONE);
    // 탭이 못 따라오면 이 터미널만 쉬고, 밀린 것이 빠지면 새 화면부터 — 같은 연결의 상태 소식까지 끊지 않는다
    const watch = () => {
      if (!c.viewers.has(end)) return;
      remove = ctl.add((msg) => {
        if (msg.t === 'snap') room = BACKLOG_MAX + msg.d.length; // 새 화면은 커도 보낸다 — 여기서 쉬면 끝없이 새 화면만 다시 받는다
        say(msg);
        if (l.res.writableLength > room) { remove(); l.res.once('drain', watch); }
      }, l.req);
    };
    watch();
    timer = setInterval(() => {
      const now = findTerm(key);
      if (!loggedIn(l.req)) end('login');
      else if (now && deniedFor(l.req)(now)) end('locked');
      else if (now?.tmux.target !== target) end('gone');
    }, checkMs);
    sendJson(res, 200, { ok: true });
  }

  // 입력 · 크기는 그 연결에서 그 세션을 열어 둔 동안만 — 아니면 409
  async function change(res, key, kind, l, body) {
    const ok = kind === 'size' ? sizeOk(body) : typeof body.d === 'string' && body.d;
    if (!ok) return sendText(res, 400, '요청 형식이 잘못됐어요');
    if (kind === 'input' && Buffer.byteLength(body.d) > INPUT_MAX) return sendText(res, 413, '요청이 너무 커요');
    if (demo) return sendJson(res, 200, { ok: true });
    const c = conns.get(key);
    if (!c || !l.terms.has(key) || findTerm(key)?.tmux.target !== c.target) return sendText(res, 409, PANE_GONE);
    try {
      // 받은 차례대로 한 번에 하나 — 붙여넣기(따로 도는 tmux 명령)를 뒤에 친 키가 앞지르지 않게
      if (kind === 'size') { const ctl = await c.ctl; await inLine(c.target, () => ctl.size(body.cols, body.rows)); }
      else await serial(key, async () => {
        const ctl = await c.ctl;
        if (body.paste === true) { await ctl.settle(); await pasteText(c.target, cleanText(body.d)); }
        else ctl.keys(body.d);
      });
    } catch (e) { return sendText(res, ...friendly(e, '명령을 처리하지 못했어요')); }
    sendJson(res, 200, { ok: true });
  }

  async function route(req, res, url) {
    const key = url.searchParams.get('key'), kind = url.pathname.slice('/api/term/'.length);
    if (req.method !== 'POST' || !['open', 'close', 'input', 'size', 'away'].includes(kind)) return sendText(res, 404, '없는 파일이에요');
    const body = await jsonBody(req, res);
    if (body === undefined) return;
    // 없는 번호 · 끊긴 번호 · 다른 로그인의 번호는 구별되지 않게 같은 답
    const l = isObject(body) ? links.get(body.id) : null;
    if (!l || l.login !== loginOf(req)) return sendText(res, 410, '연결이 바뀌었어요 — 다시 연결한 뒤 열어 주세요');
    if (kind === 'away') { l.away = body.away === true; return sendJson(res, 200, { ok: true }); }
    if (kind === 'open') {
      const sized = body.cols !== undefined || body.rows !== undefined;
      if (sized && !sizeOk(body)) return sendText(res, 400, '요청 형식이 잘못됐어요');
      return openTerm(req, res, key, l, sized && !demo ? body : null);
    }
    if (kind !== 'close') return change(res, key, kind, l, body);
    l.terms.get(key)?.();
    sendJson(res, 200, { ok: true });
  }

  // 서버를 끌 때: 줄 선 붙기는 하지 않고, 창 크기를 되돌리며 우리 연결을 하나씩 닫는다. 오래 걸려도 0.5초만 기다린다
  const closeAll = () => { stopping = true; return Promise.race([
    Promise.all([...[...conns.values()].map(shut), ...closing]),
    new Promise((r) => setTimeout(r, 500)),
  ]); };
  return { link, route, closeAll, count: () => conns.size };
}
