// 「내 문장」 입구: 경로 /api/phrases?key=(GET 그 세션 프로젝트의 묶음 · 잘 갖춘 요청 · 명령 · 저장한 틀) · /api/phrases/save · remove · check (POST — check 는 쓰는 중인 요청 점검).
// 프로젝트 = 요청을 친 때 폴더의 저장소 뿌리(.git 이 있는 위 폴더, 없으면 그 폴더 · 홈은 「~」). 화면은 고른 세션의 프로젝트 하나만 본다(사용자 12-08 「그 세션에서 자주 쓰는 것만」) —
// 묶기는 물은 프로젝트만 · 처음 물을 때 한 번(lib/phrases.mjs). 계산은 2초 틱 밖, 같은 때 두 번 하지 않고(진행 중 약속을 나눠 씀), 기록 크기 · 잠긴 세션이 그대로면 앞 결과를 다시 준다.
// 잠긴 세션의 요청은 모을 때부터 뺀다(풀어 둔 브라우저에서도 — 목록은 여러 세션을 섞어 보여 주니). 저장한 틀은 세션 key · 프로젝트를 같이 두고, 그 세션이 잠기면 숨긴다.
// 글은 이 Mac 안에만: 저장 파일 ~/.agent-dashboard/phrases.json(600 · writeAtomic), 비밀 꼴은 저장 전에 가림, 로그에 글을 남기지 않는다
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { splitProjects, projectGroups, commandGroups, maskSecrets, checkPrompt } from './phrases.mjs';
import { writeAtomic } from './atomic-write.mjs';
import { DATA_DIR, HOME, tildify } from './paths.mjs';
import { jsonBody } from './body.mjs';
import { sendJson, sendText, friendly } from './respond.mjs';
import { langOf } from './i18n.mjs';
import { isObject, KEY_RE } from './validate.mjs';
import { mapLimit } from './util.mjs';

const DAYS = 30; // 이만큼 지난 요청은 묶지 않는다(0단계 실측 기간)
const SAVED_MAX = 200, TEXT_MAX = 500, KEYS_MAX = 20, CHECK_MAX = 20_000; // 점검은 입력 칸 글 전체(보내기 상한과 비슷하게)
const KINDS = new Set(['daily', 'dev', 'cmd']); // daily 는 예전 저장분(지금 화면은 dev · cmd 만 보냄)
const ROOT_MAX = 300;
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f\u2028\u2029]/; // 줄바꿈 · 탭 말고 제어 문자는 받지 않는다

/**
 * deps:
 *   demo, demoPhrases(lang)      데모 모드면 lib/demo.mjs 의 지어낸 묶음(파일을 읽거나 쓰지 않음)
 *   adapters                     myPrompts(s) 가 있는 어댑터만 쓴다(지금 Claude — Codex 는 ROADMAP)
 *   isLocked({ key, title })     잠긴 세션인지(lib/lock-api.mjs) · hasLocks() 잠긴 세션이 하나라도 있나(없으면 이름을 읽지 않는다)
 *   file · home · now            저장 파일 · 홈(홈 폴더 = 「~」 프로젝트) · 시계 — 시험에서 바꿔 끼운다
 * 돌려줌 { route, compute }
 */
export function createPhrasesApi({ demo, demoPhrases = () => ({ byKey: {}, projects: [], commands: [], saved: [] }), adapters, isLocked = () => false, hasLocks = () => false, file = path.join(DATA_DIR, 'phrases.json'), home = HOME, now = Date.now }) {
  const sources = adapters.filter((a) => typeof a.myPrompts === 'function');
  let cache = null; // { sig, split, roots: 세션 key → 마지막 요청의 프로젝트, groups: 프로젝트 → 묶음(물은 것만), commands }
  let running = null;
  let demoSaved = null;

  // 저장소 뿌리: 위로 올라가며 .git 을 찾는다(홈에서 멈춤) — 폴더마다 한 번만(같은 때 수천 요청이 같은 폴더)
  const rootCache = new Map();
  const H = path.resolve(home);
  function rootOf(cwd) {
    if (!cwd) return null;
    const start = path.resolve(cwd);
    if (rootCache.has(start)) return rootCache.get(start);
    let root = start;
    for (let d = start; d !== H && d !== path.dirname(d); d = path.dirname(d)) if (fs.existsSync(path.join(d, '.git'))) { root = d; break; }
    const label = root === H ? '~' : tildify(root);
    rootCache.set(start, label);
    return label;
  }

  // 기간 안 세션마다 { key, items(요청마다 친 때 폴더) } — 잠긴 세션은 뺀다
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
        // 프로젝트는 요청마다(세션도 중간에 다른 폴더로 옮겨 간다)
        return { key, items: mine.items.filter((x) => x.at >= since).map((x) => ({ ...x, cwd: x.cwd ?? mine.cwd })) };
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
        if (cache?.sig !== sig) {
          const roots = new Map(sessions.filter((x) => x.items.length).map((x) => [x.key, rootOf(x.items.at(-1).cwd)]));
          cache = { sig, split: splitProjects(sessions, { rootOf }), roots, groups: new Map(), commands: null };
        }
        return cache;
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
  // 저장한 틀의 프로젝트: 저장 때 적은 것 → 없으면(예전 저장분) 그 세션의 마지막 프로젝트 → 그래도 없으면 null(화면은 「모든 프로젝트」)
  const rootByKeys = (keys) => keys.map((k) => cache?.roots.get(k)).find(Boolean) ?? null;
  const visible = (saved) => saved.filter((x) => !x.keys.some((key) => isLocked({ key }))).map((x) => ({ ...x, root: x.root ?? rootByKeys(x.keys) }));

  // 한 프로젝트의 묶음 — 처음 물을 때 한 번(같은 기록이면 다시 쓰고, 기록이 바뀌면 cache 째 새로)
  const groupsOf = (c, root) => { if (!c.groups.has(root)) c.groups.set(root, projectGroups(c.split.byRoot.get(root))); return c.groups.get(root); };
  // 저장한 틀은 이 프로젝트 것 · 프로젝트 모름 · 명령만(다른 프로젝트 것은 보내지 않음)
  const mineOnly = (saved, root) => saved.filter((x) => x.kind === 'cmd' || !x.root || x.root === root);
  async function getOne(req, res, url) {
    const key = url.searchParams.get('key') ?? '';
    if (key && !KEY_RE.test(key)) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    if (demo) {
      const d = demoPhrases(langOf(req)), root = d.byKey[key] ?? null, p = d.projects.find((x) => x.root === root);
      return void sendJson(res, 200, { root, groups: p?.groups ?? [], wellFormed: p?.wellFormed ?? [], commands: d.commands, saved: mineOnly(visible(loadSaved()), root), demo: true });
    }
    try {
      const c = await compute(), root = cache.roots.get(key) ?? null, g = root ? groupsOf(c, root) : { groups: [], wellFormed: [] };
      c.commands ??= commandGroups(c.split.commands);
      sendJson(res, 200, { root, groups: g.groups, wellFormed: g.wellFormed, commands: c.commands, saved: mineOnly(visible(loadSaved()), root) });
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
    if (b.root !== undefined && (typeof b.root !== 'string' || b.root.length > ROOT_MAX || CTRL.test(b.root))) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    if (text.length > TEXT_MAX) return void sendText(res, 400, '문장이 너무 길어요');
    const saved = loadSaved();
    if (saved.length >= SAVED_MAX) return void sendText(res, 409, '저장한 문장이 너무 많아요 — 안 쓰는 것을 지워 주세요');
    // 프로젝트는 계산해 둔 목록에 있는 것만(묶음에서 저장 — 화면이 보낸 이름) · 아니면 그 세션의 마지막 프로젝트
    const known = demo ? new Set(demoPhrases().projects?.map((p) => p.root)) : new Set(cache?.split.byRoot.keys());
    const root = known.has(b.root) ? b.root : demo ? null : rootByKeys(keys);
    const item = { id: crypto.randomBytes(6).toString('hex'), text: maskSecrets(text), kind: b.kind, keys: [...new Set(keys)], at: now(), ...(root ? { root } : {}) };
    storeSaved([...saved, item]);
    sendJson(res, 200, { saved: mineOnly(visible([...saved, item]), root) });
  }
  // 쓰는 중인 요청 점검: 빠진 항목 · 흐린 말 · 비슷했던 내 요청(그 세션 프로젝트에서 이미 묶어 둔 예시 — 점검 때문에 계산을 새로 시작하지는 않는다)
  async function check(req, res) {
    const b = await jsonBody(req, res);
    if (b === undefined) return;
    if (!isObject(b) || typeof b.text !== 'string' || b.text.length > CHECK_MAX || (b.key !== undefined && (typeof b.key !== 'string' || !KEY_RE.test(b.key)))) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    const root = cache?.roots.get(b.key);
    sendJson(res, 200, checkPrompt(b.text, demo ? demoPhrases(langOf(req)).examples ?? [] : (root && cache.groups.get(root)?.examples) || []));
  }
  async function remove(req, res) {
    const b = await jsonBody(req, res);
    if (b === undefined) return;
    if (!isObject(b) || typeof b.id !== 'string' || (b.root != null && typeof b.root !== 'string')) return void sendText(res, 400, '요청 형식이 잘못됐어요');
    const saved = loadSaved();
    if (!saved.some((x) => x.id === b.id)) return void sendText(res, 404, '그 문장을 찾지 못했어요');
    const left = saved.filter((x) => x.id !== b.id);
    storeSaved(left);
    sendJson(res, 200, { saved: mineOnly(visible(left), b.root ?? null) });
  }

  async function route(req, res, url) {
    if (url.pathname === '/api/phrases' && req.method === 'GET') return getOne(req, res, url);
    if (url.pathname === '/api/phrases/save' && req.method === 'POST') return save(req, res);
    if (url.pathname === '/api/phrases/remove' && req.method === 'POST') return remove(req, res);
    if (url.pathname === '/api/phrases/check' && req.method === 'POST') return check(req, res);
    sendText(res, 404, '없는 파일이에요'); // 다른 경로 · 방식(서버의 없는 주소와 같은 답)
  }
  return { route, compute };
}
