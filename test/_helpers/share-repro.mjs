// 시험 도우미(test/share-live.test.mjs 가 임시 홈으로 띄움): 실제 어댑터 · 기록 API · 공유 API(가짜 터널) — 기록 파일에 줄을 덧붙이면 다음 폴링에 보이는가. 결과는 JSON 한 줄
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
const R = new URL('../../', import.meta.url).href;
const HOME = process.env.DASHBOARD_HOME;
const id = '00000000-0000-4000-8000-0000000000aa';
const dir = path.join(HOME, '.claude', 'projects', '-Users-me-proj');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${id}.jsonl`);
const now = () => new Date().toISOString();
const user = (t) => JSON.stringify({ type: 'user', timestamp: now(), message: { role: 'user', content: t } }) + '\n';
const said = (t) => JSON.stringify({ type: 'assistant', timestamp: now(), message: { id: 'm' + Math.random(), role: 'assistant', content: [{ type: 'text', text: t }] } }) + '\n';
fs.writeFileSync(file, user('첫 질문') + said('첫 답'));
const { adapters } = await import(new URL('adapters/index.mjs', R).href);
const { createHistoryApi } = await import(new URL('lib/history-api.mjs', R).href);
const { createShareApi } = await import(new URL('lib/share-api.mjs', R).href);
const key = `claude:${id}`;
const history = createHistoryApi({ demo: false, demoData: {}, adapters, sessions: () => [], projectName: () => 'p' });
const listen = (h) => new Promise((r) => { const s = http.createServer(h).listen(0, '127.0.0.1', () => r({ port: s.address().port, close: () => new Promise((x) => { s.close(x); s.closeAllConnections(); }) })); });
let port;
const api = createShareApi({ findSession: () => ({ key, title: 'T', status: 'working' }), promptHistory: history.promptHistory, listen, cloudflared: () => '/x', publicDir: new URL('public/', R).pathname, names: [],
  tunnel: async (o) => { port = o.port; return { url: 'https://t.trycloudflare.com', host: 't.trycloudflare.com', stop: async () => {}, done: new Promise(() => {}) }; }, log: () => {}, hooks: { on() {}, removeListener() {}, exit() {} }, graceMs: 0 });
const res = { writeHead() { return this; }, end(b) { this.body = b; } };
const req = Object.assign(new (await import('node:events')).EventEmitter(), { method: 'POST', url: '/api/share/start', headers: {} });
const p = api.route(req, res, new URL('http://x/api/share/start'));
setImmediate(() => { req.emit('data', JSON.stringify({ key, mode: 'pin', minutes: 15 })); req.emit('end'); });
await p;
const started = JSON.parse(res.body);
const link = new URL(started.link);
// 보기 페이지처럼 PIN 으로 들어가 쿠키를 받는다
const cookie = await new Promise((r) => { const x = http.request({ host: '127.0.0.1', port, method: 'POST', path: `${link.pathname}enter`, headers: { host: link.host, origin: `https://${link.host}`, 'content-type': 'application/json' } }, (y) => { y.resume(); r(y.headers['set-cookie'][0].split(';')[0]); }); x.end(JSON.stringify({ pin: started.pin })); });
const feed = (since) => new Promise((r) => http.get({ host: '127.0.0.1', port, path: `${link.pathname}feed?v=0123456789abcdef${since ? `&since=${since}` : ''}`, headers: { host: link.host, cookie } }, (x) => { let b = ''; x.on('data', (c) => (b += c)).on('end', () => r(JSON.parse(b))); }));
const show = (j) => j.same ? 'same' : j.snap.turns.map((t) => `${t.prompt}→${t.reply || '(답 없음)'}`).join(' | ');
const out = {};
const j = await feed(); out.first = show(j);
fs.appendFileSync(file, user('두 번째 질문'));
await new Promise((r) => setTimeout(r, 1700)); // 스냅샷 캐시(1.5초)보다 길게 — 보기 페이지의 다음 폴링(2초)
const k = await feed(j.v); out.afterPrompt = show(k);
fs.appendFileSync(file, said('두 번째 답'));
await new Promise((r) => setTimeout(r, 1700));
out.afterReply = show(await feed(k.same ? j.v : k.v));
console.log(JSON.stringify(out));
process.exit(0);
