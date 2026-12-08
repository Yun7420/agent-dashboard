// 「내 문장」 입구: 경로 /api/phrases(GET 묶음 · 예시 · 저장한 틀) · /api/phrases/save · remove · check (POST — check 는 쓰는 중인 요청 점검).
// 계산(lib/phrases.mjs)은 판을 열 때만 — 2초 틱 밖. 같은 때 두 번 계산하지 않고(진행 중 약속을 나눠 씀), 기록 크기 · 잠긴 세션이 그대로면 앞 결과를 다시 준다.
// 잠긴 세션의 요청은 모을 때부터 뺀다(풀어 둔 브라우저에서도 — 판은 여러 세션을 섞어 보여 주니). 저장한 틀은 세션 key 를 같이 두고, 그 세션이 잠기면 숨긴다.
// 글은 이 Mac 안에만: 저장 파일 ~/.agent-dashboard/phrases.json(600 · writeAtomic), 비밀 꼴은 저장 전에 가림, 로그에 글을 남기지 않는다
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildGroups, maskSecrets, checkPrompt } from './phrases.mjs';
import { writeAtomic } from './atomic-write.mjs';
import { DATA_DIR, HOME } from './paths.mjs';
import { jsonBody } from './body.mjs';
import { sendJson, sendText, friendly } from './respond.mjs';
import { langOf } from './i18n.mjs';
import { isObject, KEY_RE } from './validate.mjs';
import { mapLimit } from './util.mjs';

const DAYS = 30; // 이만큼 지난 요청은 묶지 않는다(0단계 실측 기간)
const SAVED_MAX = 200, TEXT_MAX = 500, KEYS_MAX = 20, CHECK_MAX = 20_000; // 점검은 입력 칸 글 전체(보내기 상한과 비슷하게)
const KINDS = new Set(['daily', 'dev', 'cmd']);
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029]/; // 줄바꿈 · 탭 말고 제어 문자는 받지 않는다

/**
 * deps:
 *   demo, demoPhrases(lang)      데모 모드면 lib/demo.mjs 의 지어낸 묶음(파일을 읽거나 쓰지 않음)
 *   adapters                     myPrompts(s) 가 있는 어댑터만 쓴다(지금 Claude — Codex 는 ROADMAP)
 *   isLocked({ key, title })     잠긴 세션인지(lib/lock-api.mjs) · hasLocks() 잠긴 세션이 하나라도 있나(없으면 이름을 읽지 않는다)
 *   file · home · now            저장 파일 · 홈(홈 폴더 세션 = 일상) · 시계 — 시험에서 바꿔 끼운다
 * 돌려줌 { route, compute }
 */
export function createPhrasesApi({ demo, demoPhrases = () => ({ groups: [], examples: [], saved: [] }), adapters, isLocked = () => false, hasLocks = () => false, file = path.join(DATA_DIR, 'phrases.json'), home = HOME, now = Date.now }) {
  const sources = adapters.filter((a) => typeof a.myPrompts === 'function');
  let cache = null; // { sig, result }
  let running = null;
  let demoSaved = null;

  // 기간 안 세션마다 { key, kind, items } — 잠긴 세션은 뺀다
  async function collect() {
    const since = now() - DAYS * 864e5;
    const sessions = [], sig = [];
    for (const a of sources) {
      const files = (await a.scan()).filter((s) => s.mtimeMs >= since);
      const locks = hasLocks();
      const rows = await mapLimit(files, 8, async (s) => {
        const key = `${a.id}:${s.id}`;
        const title = locks ? (await a.describe(s).catch(() => ({}))).title : undefined;
        if (isLocked({ key, title })) return null;
        const mine = await a.myPrompts(s);
        // 일상 = 그 요청을 친 때 홈 폴더(홈 세션도 중간에 다른 폴더로 옮겨 간다 — 요청마다)
        const atHome = (cwd) => Boolean(cwd) && path.resolve(cwd) === path.resolve(home);
        return { key, kind: 'dev', items: mine.items.filter((x) => x.at >= since).map((x) => ({ ...x, kind: atHome(x.cwd ?? mine.cwd) ? 'daily' : 'dev' })) };
      });
      for (const r of rows.filter(Boolean)) { sessions.push(r); sig.push(`${r.key}:${r.items.length}`); } // 요청 수가 그대로면 다시 묶지 않는다(답변 줄만 붙는 일이 대부분)
    }
    return { sessions, sig: sig.sort().join('|') };
  }
  // 같은 때 두 번 계산하지 않는다 — 판을 두 번 열거나 탭이 둘이어도 진행 중인 것을 기다린다
  function compute() {
    running ??= (async () => {
      try {
        const { sessions, sig } = await collect();
        if (cache?.sig !== sig) cache = { sig, result: buildGroups(sessions) };
        return cache.result;
      } finally {
        running = null;
      }
    })();
    return running;
  }

  function loadSaved() {
    if (demo) return (demoSaved ??= structuredClone(demoPhrases().saved ?? []));
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(d?.saved) ? d.saved.filter((x) => isObject(x) && typeof x.id === 'string' && typeof x.text === 'string' && KINDS.has(x.kind) && Array.isArray(x.keys)) : [];
    } catch {
      return []; // 없거나 깨졌으면 빈 목록(깨진 파일은 다음 저장 때 새로 쓴다)
    }
  }
  function storeSaved(saved) {
    if (demo) { demoSaved = saved; return; }
    writeAtomic(file, JSON.stringify({ version: 1, saved }, null, 1), 0o600);
  }
  const visible = (saved) => saved.filter((x) => !x.keys.some((key) => isLocked({ key })));

  async function getAll(req, res) {
    if (demo) { const d = demoPhrases(langOf(req)); return void sendJson(res, 200, { ...d, saved: loadSaved(), total: d.groups.reduce((a, g) => a + g.count, 0), demo: true }); }
    try {
      const r = await compute();
      sendJson(res, 200, { groups: r.groups, wellFormed: r.wellFormed, examples: r.examples, total: r.total, used: r.used, saved: visible(loadSaved()) });
    } catch (e) {
      sendText(res, ...friendly(e, '내 문장을 계산하지 못했어요'));
    }
  }
  async function save(req, res) {
    const b = await jsonBody(req, res);
    if (b === undefined) return;
    const text = typeof b?.text === 'string' ? b.text.trim() : '';
    const keys = Array.isArray(b?.keys) ? b.keys : [];
    if (!isObject(b) || !text || CTRL.test(text) || !KINDS.has(b.kind) || keys.length > KEYS_MAX || !keys.every((k) => typeof k === 'string' && KEY_RE.test(k))) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    if (text.length > TEXT_MAX) return void sendText(res, 400, '문장이 너무 길어요');
    const saved = loadSaved();
    if (saved.length >= SAVED_MAX) return void sendText(res, 409, '저장한 문장이 너무 많아요 — 안 쓰는 것을 지워 주세요');
    const item = { id: crypto.randomBytes(6).toString('hex'), text: maskSecrets(text), kind: b.kind, keys: [...new Set(keys)], at: now() };
    storeSaved([...saved, item]);
    sendJson(res, 200, { saved: visible([...saved, item]) });
  }
  // 쓰는 중인 요청 점검: 빠진 항목 · 흐린 말 · 비슷했던 내 요청(마지막으로 계산한 예시에서 — 점검 때문에 계산을 새로 시작하지는 않는다)
  async function check(req, res) {
    const b = await jsonBody(req, res);
    if (b === undefined) return;
    if (!isObject(b) || typeof b.text !== 'string' || b.text.length > CHECK_MAX) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    sendJson(res, 200, checkPrompt(b.text, demo ? demoPhrases(langOf(req)).examples ?? [] : cache?.result.examples ?? []));
  }
  async function remove(req, res) {
    const b = await jsonBody(req, res);
    if (b === undefined) return;
    if (!isObject(b) || typeof b.id !== 'string') return void sendText(res, 400, '요청 형식이 잘못됐어요');
    const saved = loadSaved();
    if (!saved.some((x) => x.id === b.id)) return void sendText(res, 404, '그 문장을 찾지 못했어요');
    const left = saved.filter((x) => x.id !== b.id);
    storeSaved(left);
    sendJson(res, 200, { saved: visible(left) });
  }

  async function route(req, res, url) {
    if (url.pathname === '/api/phrases' && req.method === 'GET') return getAll(req, res);
    if (url.pathname === '/api/phrases/save' && req.method === 'POST') return save(req, res);
    if (url.pathname === '/api/phrases/remove' && req.method === 'POST') return remove(req, res);
    if (url.pathname === '/api/phrases/check' && req.method === 'POST') return check(req, res);
    sendText(res, 404, '없는 파일이에요'); // 다른 경로 · 방식(서버의 없는 주소와 같은 답)
  }
  return { route, compute };
}
