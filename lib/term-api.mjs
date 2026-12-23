// 터미널 창(시험)의 입구: GET /api/term/stream(화면, 한 줄에 JSON 하나) · POST /api/term/input(키 · 붙여넣기) · POST /api/term/size(칸 · 줄).
// 여기 오기 전에 server.mjs 가 Host · 출처 · 로그인 · 잠금을 요청마다 본다. 끝나지 않는 stream 은 여기서 1초마다 다시 본다.
// 화면은 key 만 보낸다 — tmux 대상은 지금 목록의 세션에서만 온다. 입력 · 화면 글은 로그에 남기지 않는다.
import { openControl } from './term-control.mjs';
import { pasteText, cleanText } from './tmux.mjs';
import { jsonBody } from './body.mjs';
import { createSerial } from './serial.mjs';
import { sendJson, sendText, friendly, PANE_GONE } from './respond.mjs';
import { isObject } from './validate.mjs';

export const MAX_SESSIONS = 4; // 동시에 여는 tmux 연결
export const MAX_VIEWERS = 4; // 한 세션을 같이 보는 탭
const INPUT_MAX = 64 * 1024;
const BACKLOG_MAX = 1024 * 1024; // 탭이 못 따라오면 끊는다 — 화면이 다시 붙어 새 화면부터 받는다
const inRange = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

/** deps: findSession(key) · loggedIn(req) · deniedFor(req)(s) 잠김 · demo · demoTerm(req) → { cols, rows, text } · open(시험용) · checkMs */
export function createTermApi({ demo = false, demoTerm, findSession, loggedIn, deniedFor, open = openControl, checkMs = 1000 }) {
  const conns = new Map(); // key → { target, ctl: Promise, viewers: Set(끝내기 함수) }
  const closing = new Map(); // key → 닫는 중인 연결. 새로고침이면 크기를 되돌린 뒤에 다시 붙어야 「열기 전 크기」를 바로 안다
  const serial = createSerial();
  let stopping = false; // 서버를 끄는 중 — 세션이 끝난 게 아니니 「끝」이라고 하지 않는다(화면이 다시 붙는다)
  const findTerm = (key) => { const s = findSession(key); return s?.tmux && s.status !== 'ended' ? s : null; };

  function connect(key, target) {
    const c = { target, viewers: new Set() };
    conns.set(key, c);
    const drop = () => { if (conns.get(key) === c) conns.delete(key); };
    c.ctl = Promise.resolve(closing.get(key)).then(() => open({ target, onEnd: () => { drop(); for (const end of [...c.viewers]) end(stopping ? null : 'gone'); } }));
    c.ctl.catch(drop);
    return c;
  }

  async function stream(req, res, key) {
    const s = findTerm(key);
    if (!s) return sendText(res, 404, 'tmux 로 띄운 세션만 화면을 볼 수 있어요');
    const { target } = s.tmux;
    let c = conns.get(key);
    if (c ? c.viewers.size >= MAX_VIEWERS : conns.size >= MAX_SESSIONS) return sendText(res, 429, '열어 둔 터미널이 너무 많아요 — 다른 탭의 터미널을 닫고 다시 열어 주세요');
    c ??= connect(key, target);
    let remove = null, timer = null;
    const end = (why) => {
      if (!c.viewers.delete(end)) return;
      clearInterval(timer);
      remove?.();
      if (why && res.headersSent) res.end(`${JSON.stringify({ t: 'end', why })}\n`);
      // 마지막 탭이 닫히면 우리 연결만 닫는다
      if (c.viewers.size) return;
      if (conns.get(key) === c) conns.delete(key);
      const done = c.ctl.then((ctl) => ctl.close()).catch(() => {}).then(() => { if (closing.get(key) === done) closing.delete(key); });
      closing.set(key, done);
    };
    c.viewers.add(end); // 붙는 동안 들어온 다른 탭도 세도록 기다리기 전에
    res.on('close', () => end());
    let ctl;
    try { ctl = await c.ctl; } catch (e) {
      end();
      if (e?.refuse) return sendText(res, 409, 'tmux 설정(destroy-unattached · exit-unattached) 때문에 여기서 열면 닫을 때 세션이 꺼질 수 있어 열지 않았어요');
      return sendText(res, ...friendly(e, '세션 화면을 읽지 못했어요'));
    }
    if (!c.viewers.has(end)) return res.headersSent || res.destroyed ? undefined : sendText(res, 409, PANE_GONE);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    let room = BACKLOG_MAX;
    remove = ctl.add((msg) => {
      const line = `${JSON.stringify(msg)}\n`;
      if (msg.t === 'snap') room = BACKLOG_MAX + line.length; // 새 화면은 커도 보낸다 — 여기서 끊으면 다시 붙어도 또 끊긴다
      res.write(line);
      if (res.writableLength > room) res.destroy();
    });
    timer = setInterval(() => {
      const now = findTerm(key);
      if (!loggedIn(req)) end('login');
      else if (now && deniedFor(req)(now)) end('locked');
      else if (now?.tmux.target !== target) end('gone');
    }, checkMs);
  }

  // 입력은 그 세션을 열어 둔 동안만 — 연결이 없으면 409
  async function change(req, res, key, kind) {
    const body = await jsonBody(req, res);
    if (body === undefined) return;
    const ok = isObject(body) && (kind === 'size' ? inRange(body.cols, 20, 500) && inRange(body.rows, 5, 200) : typeof body.d === 'string' && body.d);
    if (!ok) return sendText(res, 400, '요청 형식이 잘못됐어요');
    if (kind === 'input' && Buffer.byteLength(body.d) > INPUT_MAX) return sendText(res, 413, '요청이 너무 커요');
    if (demo) return sendJson(res, 200, { ok: true });
    const c = conns.get(key);
    if (!c || findTerm(key)?.tmux.target !== c.target) return sendText(res, 409, PANE_GONE);
    try {
      // 받은 차례대로 한 번에 하나 — 붙여넣기(따로 도는 tmux 명령)를 뒤에 친 키가 앞지르지 않게
      await serial(key, async () => {
        const ctl = await c.ctl;
        if (kind === 'size') ctl.size(body.cols, body.rows);
        else if (body.paste === true) { await ctl.settle(); await pasteText(c.target, cleanText(body.d)); }
        else ctl.keys(body.d);
      });
    } catch (e) { return sendText(res, ...friendly(e, '명령을 처리하지 못했어요')); }
    sendJson(res, 200, { ok: true });
  }

  function demoStream(req, res) {
    const { cols, rows, text } = demoTerm(req);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
    res.write(`${JSON.stringify({ t: 'snap', cols, rows, d: Buffer.from(text).toString('base64') })}\n`);
    const timer = setInterval(() => { const s = findSession(new URL(req.url, 'http://x').searchParams.get('key')); if (s && deniedFor(req)(s)) res.end('{"t":"end","why":"locked"}\n'); }, checkMs);
    res.on('close', () => clearInterval(timer));
  }

  function route(req, res, url) {
    const key = url.searchParams.get('key'), kind = url.pathname.slice('/api/term/'.length);
    if (kind === 'stream' && req.method === 'GET') return demo ? demoStream(req, res) : stream(req, res, key);
    if ((kind === 'input' || kind === 'size') && req.method === 'POST') return change(req, res, key, kind);
    return sendText(res, 404, '없는 파일이에요');
  }

  // 서버를 끌 때: 창 크기를 되돌리고 우리 연결을 닫는다. 오래 걸려도 0.5초만 기다린다
  const closeAll = () => { stopping = true; return Promise.race([
    Promise.allSettled([...[...conns.values()].map((c) => c.ctl.then((ctl) => ctl.close())), ...closing.values()]),
    new Promise((r) => setTimeout(r, 500)),
  ]); };
  return { route, closeAll, count: () => conns.size };
}
