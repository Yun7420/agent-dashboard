// 세션 잠금: 고른 세션의 내용 · 조작을 4545 서버에서 막는다(화면에서 숨기기만이 아니라 — 화면 공유 · 옆 사람 시선에서 가리되, 막는 길은 서버에).
// 잠금 비밀번호 하나(처음 잠글 때 정함, 8자 이상)는 scrypt(난수 salt · 매개변수 기록)로만 ~/.agent-dashboard/lock.json(600)에 남고 원문은 어디에도 없다.
// 잠금 기준은 세션 이름(title) + 세션 key — 둘 중 하나라도 맞으면 잠김(이름을 바꿔도 같은 세션은 잠긴 채, 다시 켜 key 가 바뀌면 이름으로 잡고 새 key 를 더한다).
// 대시보드가 연 터미널(key term:<id>)은 이름이 아니라 key 로만 잠긴다. 그 창에서 도는 에이전트(s.term)와 터미널은 한 묶음 — 한쪽이 잠기면
// 두 key 를 그 항목의 keys 에 함께 적어 둔다(에이전트가 끝나거나 서버를 다시 켜도 화면 · 기록이 모두 잠긴 채). 두 항목에 걸치면 둘 다 풀려야 열린다
// 어느 창인지 아직 모르는 세션(s.unplaced)은 잠긴 터미널이 있는 동안 그 터미널 안의 것으로 본다(key 는 적지 않는다 — 알게 되면 그때)
// 풀기: 비밀번호가 맞으면 그 브라우저(로그인 쿠키) · 그 잠금 항목(세션 하나 — 다시 켠 같은 세션의 다른 key 포함)에만 20분짜리 서버 쪽 해제 표식(메모리) —
// 다른 잠긴 세션 · 다른 브라우저 · 서버 재시작 · 만료면 다시 잠김(예전엔 하나를 풀면 이 브라우저의 잠긴 세션이 모두 풀려 기대와 달랐다, 2026-12-02 사용자)
// 틀림: 5번에 5분, 그 뒤 막힐 때마다 두 배(최대 1시간) — 파일에 남겨 다시 켜도 이어진다. 막기는 전체 기준(쓰는 사람이 한 명인 로컬이라) —
// (여러 사람이 접속하게 된다면 막기를 사용자(쿠키) 기준으로 나눌 것 — 남이 일부러 틀려 주인을 1시간 막지 못하게.) 초기화는 Mac 터미널의 `agent-dashboard lock reset` 만(lock.json 삭제)
// 파일이 있는데 읽지 못하면(깨짐 · 권한 · 모양이 다름) 「잠금 없음」으로 보지 않는다: 마지막으로 읽은 내용을 그대로 쓰고, 읽은 적이 없으면 모든 세션을 잠근다.
// 그동안은 파일에 아무것도 쓰지 않고(고칠 수 있는 목록을 덮지 않게), 파일이 고쳐지거나 지워지면 바로 돌아온다
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MAIN_DIR } from './paths.mjs';
import { writeAtomicIn } from './atomic-write.mjs';
import { createSerial } from './serial.mjs';

export const LOCK_FILE = path.join(MAIN_DIR, 'lock.json'); // 시험용(DASHBOARD_TRY)도 같은 파일 — 잠근 세션이 다른 포트에서 열리지 않게
export const LOCK_LIMITS = { minLength: 8, maxLength: 200, unlockMs: 20 * 60_000, fails: 5, blockMs: 5 * 60_000, maxBlockMs: 60 * 60_000 };
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };
export const LOCK_BROKEN = '잠금 파일을 읽지 못했어요 — 터미널에서 agent-dashboard lock reset 으로 초기화할 수 있어요';
const LEARNED_MAX = 50; // 이름으로 새로 붙은 key 만 상한(잠근 원래 key 는 keys 에 고정 — 밀려나지 않게)
export const TERM_PREFIX = 'term:'; // 터미널 세션 key 의 앞글자
const isTerm = (s) => String(s?.key ?? '').startsWith(TERM_PREFIX);
const norm = (t) => String(t ?? '').normalize('NFC').trim(); // 이름 비교: NFC + 앞뒤 공백만(대소문자는 그대로)

const scrypt = (pw, salt, { N, r, p, keylen }) => new Promise((resolve, reject) => crypto.scrypt(String(pw), salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))));

// 잠금 파일의 내용. 우리가 쓰는 모양이 아니면 던진다 — 반쯤 맞는 내용으로 잠금이 조용히 빠지지 않게(잠긴 것이 있는데 비밀번호가 없는 것도). learned · term 은 예전 파일에 없을 수 있다
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const strs = (x) => Array.isArray(x) && x.every((k) => typeof k === 'string');
const nums = (o, ks) => isObj(o) && ks.every((k) => Number.isFinite(o[k]) && o[k] >= 0);
const empty = () => ({ v: 1, pass: null, locked: [], fails: { n: 0, until: 0, strikes: 0 } });
function parseLock(text) {
  const d = JSON.parse(text);
  const pass = d?.pass === null ? d.locked?.length === 0 : nums(d?.pass, ['N', 'r', 'p', 'keylen']) && strs([d.pass.salt, d.pass.hash]);
  const locked = Array.isArray(d?.locked) && d.locked.every((e) => isObj(e) && typeof e.title === 'string' && strs(e.keys) && strs(e.learned ?? []));
  if (d?.v !== 1 || !pass || !locked || !nums(d.fails, ['n', 'until', 'strikes'])) throw new Error('lock.json');
  return d;
}

// 잠긴 세션이 밖으로(SSE · 알림) 낼 수 있는 것: 이름 · 상태 · CPU 정도. 대화 · 도구 · 서브에이전트 이름은 뺀다
const KEEP = ['key', 'tool', 'id', 'title', 'named', 'project', 'cwd', 'status', 'pid', 'startedAt', 'ide', 'background', 'lastAt', 'load', 'account', 'configDir', 'orphan', 'sizeMB', 'term'];
// 이름 · 상태 · 폴더는 보이는 그대로(어느 세션이 잠겼는지는 알아야 풀 수 있어서)
export function redactSession(s) {
  const out = { locked: true };
  for (const k of KEEP) if (k in s) out[k] = s[k];
  out.tmux = s.tmux ? { locked: true } : null; // tmux 로 떴는지만(창 번호 · 소켓은 빼고)
  out.subagents = [];
  return out;
}

/**
 * file   잠금 파일(시험은 임시 폴더)
 * now    시계(시험용)
 * 돌려줌 { isLocked(s), denied(bid, s), view(state), forNotify(sessions), status(bid), unlock(bid, pw, s), relock(bid, s), relockAll(bid), unlocked(bid, s), untilFor(bid, s), add(s, pw, confirm), remove(title, pw), renamed(s, title), titles() }
 *   bid = 브라우저 표식(로그인 쿠키 값의 sha256 — 서버가 req 에서 만든다) · s = 세션(그 세션이 속한 잠금 항목 하나만 풀고 잠근다)
 */
export function createSessionLock({ file = LOCK_FILE, now = Date.now, limits = LOCK_LIMITS, log = () => {}, kdf = scrypt, statMs = 500, mono = () => performance.now() } = {}) { // kdf: 시험이 비교 횟수를 센다 · statMs · mono: 파일 확인 간격과 그 시계
  let data = null, seen = -1; // seen: 읽은 판의 표시(ctime — 내용뿐 아니라 권한이 바뀌어도 달라진다)
  let known = false, broken = false; // 파일에서 읽은(또는 쓴) 내용인지 · 지금 파일을 읽지 못하는지
  const unlocks = new Map(); // `${bid}\n${항목 이름}` → 만료 시각(브라우저 · 잠금 항목마다)
  const relockGen = new Map(); // bid → 다시 잠그기 횟수 — 비밀번호 확인(scrypt)을 기다리는 사이 다시 잠갔으면 그 풀기는 적용하지 않는다(보안 검토 L5)
  const ukey = (bid, e) => `${bid}\n${norm(e.title)}`;
  // 다시 잠그기 횟수는 브라우저(로그인)마다 쌓여 상한 200 — 밀려난 브라우저는 0 으로 보여 기다리던 풀기가 거절될 뿐(안전한 쪽)
  const bumpGen = (bid) => { const n = (relockGen.get(bid) ?? 0) + 1; relockGen.delete(bid); relockGen.set(bid, n); while (relockGen.size > 200) relockGen.delete(relockGen.keys().next().value); };

  // 파일이 바뀌었으면(터미널의 lock reset 포함) 다시 읽는다
  // 틱 하나에 세션마다 여러 번 불려(isLocked · view · denied) statSync 가 수백 번이었다 → statMs 안에서는 한 번만 확인(점검 2026-12-04).
  // 내가 쓴 것(save)은 바로 반영되고, 터미널의 lock reset 은 늦어도 statMs 뒤에 보인다
  let checkedAt = -Infinity;
  function load(force = false) {
    if (data && !force && mono() - checkedAt < statMs) return data;
    checkedAt = mono();
    try {
      const at = fs.statSync(file, { throwIfNoEntry: false })?.ctimeMs ?? 0;
      if (at === seen && !broken && data) return data;
      const d = at ? read() : null;
      seen = at; broken = false; known = Boolean(d); data = d ?? empty();
      if (!d) unlocks.clear(); // 초기화되면 풀림도 모두 끝
    } catch { broke(); }
    return data;
  }
  // 파일의 내용, 없으면(ENOENT 만) null, 읽지 못하면 던진다
  function read() {
    try { return parseLock(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  function broke() {
    if (!broken) log(LOCK_BROKEN); // 읽지 못하게 된 때 한 번만, 내용 없이
    broken = true; data ??= empty();
  }
  const sealAll = () => (load(), broken && !known); // 무엇이 잠겼는지 모른다 → 모두 잠긴 것으로
  const writable = () => (load(true), !broken); // 목록을 고치기 바로 전에
  function save() {
    if (!broken) try { if (!read() && known) return void load(true); } catch { broke(); } // 마지막으로 확인한 뒤(statMs) 초기화됐거나 망가졌을 수 있다
    if (broken) return;
    writeAtomicIn(file, JSON.stringify(data));
    seen = fs.statSync(file).ctimeMs; known = true;
  }

  const hasKey = (e, key) => Boolean(key) && (e.keys.includes(key) || (e.learned ?? []).includes(key));
  // 그 세션 자신의 잠금 항목: 정확한 keys → learned(이름이 아직 맞을 때만) → 이름 순 — 처음 맞는 아무 항목이 아니라(세션마다 풀기에서 다른 항목이 풀리지 않게, 보안 검토 2026-12-02 M1)
  function entryFor(s) {
    const d = load();
    const byKey = s.key ? d.locked.find((e) => e.keys.includes(s.key)) : null;
    if (byKey || isTerm(s)) return byKey ?? null; // 터미널 이름은 폴더 이름이라 흔히 겹친다 — 이름으로는 잡지 않는다
    const byLearned = s.key ? d.locked.find((e) => (e.learned ?? []).includes(s.key)) : null;
    if (byLearned && (s.title === undefined || norm(byLearned.title) === norm(s.title))) return byLearned; // 이름을 모르면(옛 기록) 배운 key 로
    return s.title ? d.locked.find((e) => !e.term && norm(e.title) === norm(s.title)) ?? null : null; // e.term: 터미널을 잠근 항목 — 이름은 보여 주기만
  }
  // 그 세션을 잠그는 항목 모두: 자기 항목 + 그 창의 터미널 항목 — 여럿이면 다 풀려야 열린다
  const groupKeys = (s) => [s.key, s.term?.id && `${TERM_PREFIX}${s.term.id}`].filter(Boolean);
  function entriesFor(s) {
    const keys = groupKeys(s), own = entryFor(s);
    return load().locked.filter((e) => e === own || keys.some((k) => e.keys.includes(k)) || (s.unplaced && e.keys.some((k) => k.startsWith(TERM_PREFIX))));
  }
  const pin = (e, keys) => { const add = keys.filter((k) => !e.keys.includes(k)); e.keys.push(...add); return add.length > 0; };
  // 잠겼는지 — 이름으로 잡힌 새 key 는 learned 에 기억해 둔다(이름이 바뀌어도 잠긴 채로). 단 다른 항목에 이미 있는 key 는 배우지 않고,
  // 이름이 더는 안 맞는 learned key 는 지운다(B 를 잠깐 A 이름으로 바꿨다 되돌려도 B key 가 A 항목에 남지 않게). 동기 — 읽기 · 고치기 · 쓰기 사이에 다른 일이 끼지 않는다
  function isLocked(s) {
    if (!s) return false;
    if (sealAll()) return true;
    const d = load();
    let dirty = false;
    if (s.key && s.title !== undefined) for (const e of d.locked) {
      const i = (e.learned ?? []).indexOf(s.key);
      if (i >= 0 && norm(e.title) !== norm(s.title)) { e.learned.splice(i, 1); dirty = true; }
    }
    const es = entriesFor(s);
    if (s.term) for (const e of es) dirty = pin(e, groupKeys(s).filter((k) => !/:pid-\d+$/.test(k))) || dirty; // 터미널 묶음은 keys 에(learned 는 50개에서 밀려나 옛 기록이 풀린다)
    else if (es.length && s.key && !s.unplaced && !d.locked.some((x) => hasKey(x, s.key))) {
      const e = es[0];
      (e.learned ??= []).push(s.key);
      if (e.learned.length > LEARNED_MAX) e.learned.shift();
      dirty = true;
    }
    if (dirty) try { save(); } catch { /* 다음에 */ }
    return es.length > 0;
  }
  // 목록을 내보내기 전에 창 묶음부터 잇는다: 한 창의 둘 중 뒤의 것이 잠겼어도 앞의 것이 첫 틱에 새지 않게
  const bindTerms = (sessions) => { if (load().locked.length) for (const s of sessions) if (s.term) isLocked(s); };
  // 비밀번호 확인 · 잠그기 · 빼기는 한 줄로(동시 요청이 틀림 막기를 넘거나 서로 덮어쓰지 않게, 보안 검토 2026-12-02)
  const serial = createSerial();
  const one = (fn) => serial('lock', fn);
  // 그 세션이 속한 항목을 이 브라우저가 모두 풀었나(가장 이른 만료 시각, 아니면 0) — load: 터미널 초기화를 바로 보게
  const untilFor = (bid, s) => { const es = s && bid ? entriesFor(s) : []; const u = es.length ? Math.min(...es.map((e) => unlocks.get(ukey(bid, e)) ?? 0)) : 0; return u > now() ? u : 0; };
  // 항목의 이름 바꾸기 — 풀림 표식은 이름으로 적혀 있어 같이 옮긴다
  function retitle(e, t) {
    const old = norm(e.title);
    if (t === old) return;
    for (const [k, u] of [...unlocks]) if (k.endsWith(`\n${old}`)) { unlocks.delete(k); unlocks.set(`${k.slice(0, k.length - old.length)}${t}`, u); }
    e.title = t;
  }
  // 항목 이름은 서로 달라야 한다(풀기 · 빼기가 이름으로 항목을 고른다). 터미널 항목의 이름은 보여 주기만 하므로 겹치면 「이름 2」로 비켜 준다
  const taken = (t, e) => load().locked.some((x) => x !== e && norm(x.title) === t);
  const freeTitle = (title, e) => { const t = norm(title); let n = 1, out = t; while (taken(out, e)) out = `${t} ${++n}`; return out; };
  const yieldTitle = (t) => { const e = load().locked.find((x) => x.term && norm(x.title) === t); if (e) retitle(e, freeTitle(t)); };
  const unlocked = (bid, s) => Boolean(untilFor(bid, s));
  // 이 요청이 그 세션에 닿으면 안 되는지: 잠겼고 이 브라우저가 그 항목을 풀지 않았으면
  const denied = (bid, s) => isLocked(s) && !unlocked(bid, s);

  // 한 줄 안에서만 부른다(one). scrypt 를 기다린 뒤에는 파일을 다시 읽고 막힘을 다시 본 다음 바로(기다림 없이) 고쳐 쓴다
  async function check(pw) {
    if (typeof pw !== 'string' || pw.length > limits.maxLength) return { error: 'bad' };
    const pass = load().pass;
    if (!pass) return { error: 'no-password' };
    if (load().fails.until > now()) return { blocked: Math.ceil((load().fails.until - now()) / 1000) };
    const k = await kdf(pw, Buffer.from(pass.salt, 'base64'), pass);
    const d = load();
    if (d.fails.until > now()) return { blocked: Math.ceil((d.fails.until - now()) / 1000) }; // 기다리는 사이 막혔으면 맞아도 거절
    if (!d.pass || d.pass.hash !== pass.hash) return { error: 'no-password' }; // 그 사이 초기화됨
    const ok = k.length === Buffer.from(d.pass.hash, 'base64').length && crypto.timingSafeEqual(k, Buffer.from(d.pass.hash, 'base64'));
    if (ok) { d.fails = { n: 0, until: 0, strikes: 0 }; save(); return { ok: true }; }
    d.fails.n++;
    log(`잠금 비밀번호 틀림(${d.fails.n}번)`);
    if (d.fails.n >= limits.fails) {
      d.fails.until = now() + Math.min(limits.maxBlockMs, limits.blockMs * 2 ** d.fails.strikes);
      d.fails.strikes++;
      d.fails.n = 0;
      save();
      return { blocked: Math.ceil((d.fails.until - now()) / 1000) };
    }
    save();
    return { wrong: true, left: limits.fails - d.fails.n };
  }

  // 밖으로 보내는 상태 판: 잠긴 세션은 이름 · 상태 · CPU 만, 세션 사이 메시지는 횟수 · 시각만, 넣지 못한 첫 프롬프트 글은 뺀다
  function view(state) {
    if (!state || !(sealAll() || load().locked.length)) return state;
    bindTerms(state.sessions);
    const lockedKeys = new Set(state.sessions.filter((s) => isLocked(s)).map((s) => s.key));
    if (!lockedKeys.size) return state;
    const touch = (l) => lockedKeys.has(l.from) || lockedKeys.has(l.to);
    return {
      ...state,
      sessions: state.sessions.map((s) => (lockedKeys.has(s.key) ? redactSession(s) : s)),
      links: (state.links ?? []).map((l) => (touch(l) ? { from: l.from, to: l.to, count: l.count, lastAt: l.lastAt, lastText: '', locked: true } : l)),
      firstPrompts: (state.firstPrompts ?? []).map((f) => (lockedKeys.has(f.key) ? { key: f.key, title: f.title, text: '', locked: true } : f)),
      ...(state.en ? { en: view(state.en) } : {}),
    };
  }

  const goodNew = (pw, confirm) => typeof pw === 'string' && pw.length >= limits.minLength && pw.length <= limits.maxLength && pw === confirm;

  return {
    isLocked,
    denied,
    view,
    unlocked,
    titles: () => load().locked.map((e) => e.title),
    sizes: () => ({ unlocks: unlocks.size, relockGen: relockGen.size }), // 오래 켜 두어도 쌓이지 않는지(시험)
    status: (bid) => {
      const d = load();
      return { hasPassword: Boolean(d.pass), locked: d.locked.map((e) => e.title), blockedFor: d.fails.until > now() ? Math.ceil((d.fails.until - now()) / 1000) : 0, left: limits.fails - d.fails.n, now: now() };
    },
    untilFor,
    // 그 세션이 속한 항목만 풀기(잠긴 세션이 아니면 거절 — 비밀번호를 확인하기 전에)
    unlock: (bid, pw, s) => one(async () => {
      if (sealAll()) return { error: 'broken' };
      if (s?.unplaced) return { error: 'unplaced' }; // 어느 항목을 풀지 아직 모른다 — 다른 터미널까지 풀리지 않게
      if (!bid || !s || !entriesFor(s).length) return { error: 'session' };
      const g = relockGen.get(bid) ?? 0;
      const r = await check(pw);
      const es = r.ok && (relockGen.get(bid) ?? 0) === g ? entriesFor(s) : []; // 기다리는 사이 빠졌거나 · 다시 잠갔으면 풀 것이 없다
      for (const [k, u] of unlocks) if (u <= now()) unlocks.delete(k); // 만료된 표식은 지운다(오래 켜 두면 쌓였다)
      for (const e of es) unlocks.set(ukey(bid, e), now() + limits.unlockMs);
      return r;
    }),
    relock: (bid, s) => { bumpGen(bid); for (const e of s ? entriesFor(s) : []) unlocks.delete(ukey(bid, e)); },
    relockAll: (bid) => { bumpGen(bid); for (const k of unlocks.keys()) if (k.startsWith(`${bid}\n`)) unlocks.delete(k); },
    // 잠그기: 비밀번호가 없으면 이번에 정한다(두 번 · 8자 이상), 있으면 확인한 뒤. 잠근 브라우저는 풀린 채로 두지 않는다
    add: (s, pw, confirm) => one(async () => {
      if (!s?.title) return { error: 'session' };
      if (!writable()) return { error: 'broken' };
      let pass = null;
      if (!load().pass) {
        if (!goodNew(pw, confirm)) return { error: 'new-password' };
        const salt = crypto.randomBytes(16);
        pass = { alg: 'scrypt', ...SCRYPT, salt: salt.toString('base64'), hash: (await scrypt(pw, salt, SCRYPT)).toString('base64') };
      } else {
        const r = await check(pw);
        if (!r.ok) return r;
      }
      // 여기부터는 기다림 없이: 다시 읽고 → 고치고 → 쓴다(그 사이 파일이 바뀌었어도 지금 판 위에)
      if (!writable()) return { error: 'broken' };
      const d = load();
      if (pass && !d.pass) d.pass = pass;
      const es = entriesFor({ ...s, unplaced: false }), keys = groupKeys(s).filter((k, i, a) => a.indexOf(k) === i);
      for (const e of es) pin(e, keys);
      if (!es.length && isTerm(s)) d.locked.push({ title: freeTitle(s.title), keys, learned: [], term: true });
      else if (!es.length) { yieldTitle(norm(s.title)); d.locked.push({ title: norm(s.title), keys, learned: [] }); }
      save();
      return { ok: true };
    }),
    remove: (title, pw) => one(async () => {
      if (!writable()) return { error: 'broken' };
      const r = await check(pw);
      if (!r.ok) return r;
      if (!writable()) return { error: 'broken' };
      const d = load();
      d.locked = d.locked.filter((e) => norm(e.title) !== norm(title));
      for (const k of unlocks.keys()) if (k.endsWith(`\n${norm(title)}`)) unlocks.delete(k); // 뺀 항목의 풀림 표식도
      save();
      return { ok: true };
    }),
    // 대시보드에서 이름을 바꿀 때(/rename 보내기 전): 그 세션의 항목이 새 이름을 따라가게 — 이름으로 붙은 key(learned)는 keys 로 고정해
    // 이름이 달라져도 지워지지 않게, 항목 이름도 새 이름으로(다시 켜 key 가 바뀌어도 새 이름으로 잡히게), 이 항목의 풀림 표식도 새 이름으로 옮긴다.
    // 새 이름을 다른 항목이 이미 쓰면 항목 이름은 그대로 두고 key 만 고정. 잠긴 세션이 아니면 아무것도 안 함(false).
    // 파일에 적을 수 없으면 'broken' — 이름만 바뀌고 파일에 옛 이름이 남으면 고쳐진 뒤 그 세션이 풀리므로, 부른 쪽이 이름을 바꾸지 않는다
    renamed: (s, title) => {
      const ok = writable();
      const e = s?.key ? entryFor(s) : null;
      if (!e) return false;
      if (!ok) return 'broken';
      const t = norm(title);
      e.learned = (e.learned ?? []).filter((k) => k !== s.key);
      pin(e, [s.key]);
      // 여러 세션이 묶인 항목은 이름의 주인만 바꾼다 — 같은 창의 다른 세션이 이름을 바꿔 이름으로 막던 것이 풀리지 않게
      const owner = e.term ? isTerm(s) : !isTerm(s) && (norm(e.title) === norm(s.title) || !e.keys.some((k) => k.startsWith(TERM_PREFIX)));
      if (t && owner && e.term) retitle(e, freeTitle(t, e));
      else if (t && owner && !load().locked.some((x) => x !== e && !x.term && norm(x.title) === t)) { if (t !== norm(e.title)) yieldTitle(t); retitle(e, t); }
      save();
      return true;
    },
    // macOS 알림: 잠긴 세션은 이름 대신 「잠긴 세션」, 기다리는 도구 이름도 빼고
    forNotify: (sessions) => (bindTerms(sessions), sessions).map((s) => (isLocked(s) ? { ...s, title: '잠긴 세션', waitingFor: null, locked: true } : s)),
  };
}

// 브라우저 표식: 로그인 쿠키 값의 sha256(쿠키 값 자체는 메모리에도 두지 않는다)
export const browserId = (cookieValue) => (cookieValue ? crypto.createHash('sha256').update(String(cookieValue)).digest('hex') : null);

// `agent-dashboard lock reset` — 비밀번호와 잠긴 목록을 모두 지운다(켜진 서버는 파일이 사라진 걸 보고 바로 풀린 상태로)
export function resetLock(file = LOCK_FILE) {
  const had = fs.existsSync(file);
  fs.rmSync(file, { force: true });
  return had;
}
