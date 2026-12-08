// 「내 문장」 계산: 내가 친 요청을 비슷한 것끼리 묶고(글자 3그램), 묶음마다 바뀌는 곳을 {빈칸}으로 둔 틀을 뽑는다.
// AI 없이 규칙 · 계산만 — 글은 이 Mac 안에서만 다루고, 화면에 줄 글은 비밀 꼴(토큰 · 키)을 가린다. 파일 · 경로 · 잠금은 lib/phrases-api.mjs
// 기준값(2026-12-08 실측 · 30일 4,015개): 0.6 에서 묶음 크기가 고르고(최대 44) 4천 개 0.3초 · 1만 개 1.2초 → 1만 개를 넘으면 최근 3,000개만

export const THRESHOLD = 0.6; // 묶음 기준(3그램 Jaccard)
export const REASK = 0.5; // 같은 세션 다음 요청이 이만큼 비슷하면 「다시 시킴」
const CAP = 10_000, KEEP = 3_000; // 이보다 많으면 최근 KEEP 개만 — 묶기는 개수에 거의 비례하지만 틱 밖에서도 1초 안쪽으로
const MIN_GROUP = 3; // 이만큼 써야 「자주 쓰는 요청」
const TEXT_MAX = 300; // 화면에 보내는 글 · 견주는 글 길이
const MIN_KEPT = 3; // 틀에 남는 낱말이 이보다 적으면 틀을 만들지 않는다(짧은 글 묶음은 「쓴 그대로」만 — 실측 안 된 틀은 대부분 2~4낱말)

// 짧은 대답(네 · 진행 · 1 …)은 「문장」이 아니다 — 4자 미만이거나 이 꼴
const SHORT = /^(ㅇㅇ|ㅇㅋ|응|네|넵|예|아니|아니요|ok|okay|yes|no|y|n|good|굿|좋아|좋아요|고마워|감사|감사합니다|진행|진행해|진행해줘|계속|계속해|ㄱㄱ|고|go|continue|다음|됐어|확인|그래|그래요|해줘|해 줘|[0-9])[.!?~\s]*$/i;
export const isPhrase = (text) => {
  const t = String(text ?? '').trim();
  return t.startsWith('/') ? t.length > 1 : t.length >= 4 && !SHORT.test(t);
};

// 비밀 꼴: API 키 · 토큰 · 로그인 링크 값 · JWT · 긴 16진 · 긴 base64 — 화면에 줄 글 · 견줄 글 모두 가린다(붙여 넣은 비밀이 「자주 쓰는 문장」으로 다시 보이지 않게)
// 이름 없는 긴 덩어리(40자↑ · 빗금 없음)는 대 · 소문자 · 숫자가 모두 섞였을 때만 — 긴 낱말 · 경로는 그대로
const SECRET = /\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{8,}|[0-9a-fA-F]{32,}|[A-Za-z0-9_-]{40,}={0,2})(?![\w=-])|([?&](?:t|token|key|secret|password|code)=)[^\s&#]+/g;
const NAMED = /^(sk-|gh[pousr]_|github_pat_|xox|AKIA|AIza|eyJ)|^[0-9a-fA-F]+$/;
export const MASK = '••••';
export const maskSecrets = (text) => String(text ?? '').replace(SECRET, (m, tok, q) => {
  if (q) return `${q}${MASK}`;
  return NAMED.test(tok) || (/[A-Z]/.test(tok) && /[a-z]/.test(tok) && /\d/.test(tok)) ? MASK : m;
});

// 견주기용 정규화: 바뀌기 쉬운 자리(첨부 · 주소 · 경로 · 해시 · 파일 이름 · 숫자)는 자리표시로, 공백 하나, 앞 300자
const SLOTS = [
  ['attach', /\[(?:image|pasted text) #\d+[^\]]*\]/gi],
  ['url', /https?:\/\/\S+/g],
  ['path', /(?:~|\.{0,2})?\/[\w.\-@가-힣/]+/g],
  ['hash', /\b[0-9a-f]{7,40}\b/g],
  ['file', /\b[\w-]+\.(?:js|mjs|cjs|ts|tsx|jsx|css|html|md|json|py|txt|png|jpg|jpeg|gif|yml|yaml|sh|swift|kt|java|sql|go|rs|rb)\b/g],
  ['number', /\d+(?:[.,]\d+)*/g],
];
export function normalize(text) {
  let t = maskSecrets(text).toLowerCase();
  for (const [name, re] of SLOTS) t = t.replace(re, ` ⟨${name}⟩ `);
  return t.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
}
function grams(s) {
  const g = new Set();
  const x = ` ${s} `;
  for (let i = 0; i + 3 <= x.length; i++) g.add(x.slice(i, i + 3));
  return g;
}
export function similarity(a, b) {
  const ga = a instanceof Set ? a : grams(normalize(a)), gb = b instanceof Set ? b : grams(normalize(b));
  let o = 0;
  for (const x of ga) if (gb.has(x)) o++;
  return o / (ga.size + gb.size - o || 1);
}

// 낱말 단위 가장 긴 공통 부분(틀 뽑기) — 글마다 앞 80낱말만(실측 틀은 대부분 10낱말 안쪽)
function lcs(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) d[i][j] = a[i] === b[j] ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < m && j < n;) {
    if (a[i] === b[j]) { out.push(a[i]); i++; j++; } else if (d[i + 1][j] >= d[i][j + 1]) i++; else j++;
  }
  return out;
}
const words = (t) => maskSecrets(t).trim().split(/\s+/).slice(0, 80);
// 빈칸 이름: 그 자리에 들어 있던 글의 자리표시 종류(파일 · 경로 …) — 섞였거나 없으면 'text'
function slotOf(run) {
  const kinds = new Set(run.map((w) => SLOTS.find(([, re]) => { re.lastIndex = 0; return new RegExp(`^${re.source}$`, re.flags.replace('g', '')).test(w); })?.[0] ?? 'text'));
  return kinds.size === 1 ? [...kinds][0] : 'text';
}
/**
 * 묶음의 틀: 가장 최근 글을 바탕으로, 묶음 모든 글(최근 12개)에 같은 차례로 있는 낱말은 남기고 나머지 연속 구간은 빈칸 하나.
 * 돌려줌 [{ text } | { blank: 'file' | 'path' | 'number' | 'url' | 'attach' | 'hash' | 'text' }] — 남는 낱말이 MIN_KEPT 보다 적거나 빈칸이 없으면 null
 */
export function template(texts) {
  const toks = texts.slice(-12).map(words);
  const base = toks.at(-1);
  let common = base;
  for (const t of toks.slice(0, -1)) common = lcs(common, t);
  if (common.length < MIN_KEPT) return null;
  const parts = [];
  let run = [], ci = 0;
  const flush = () => { if (run.length) { parts.push({ blank: slotOf(run) }); run = []; } };
  for (const w of base) {
    if (ci < common.length && w === common[ci]) {
      flush();
      const last = parts.at(-1);
      if (last?.text != null) last.text += ` ${w}`; else parts.push({ text: w });
      ci++;
    } else run.push(w);
  }
  flush();
  return parts.some((p) => p.blank) ? parts : null;
}

/**
 * 묶기. sessions = [{ key, kind: 'dev' | 'daily', items: [{ at(ms), text, kind? }] }] (세션마다 오래된 순 — 요청에 kind 가 있으면 그것)
 * - 「/」 로 시작하면 kind 는 'cmd'. 짧은 대답은 뺀다(isPhrase)
 * - 다시 시킴: 같은 세션의 바로 다음 요청이 REASK 이상 비슷하면 그 요청은 다시 시킨 것
 * - 리더 묶기: 앞에서부터 가장 비슷한 묶음(대표 글 기준, THRESHOLD 이상)에 넣고, 없으면 새 묶음 — 대표 글의 3그램 → 묶음 번호 색인으로 후보만 견준다
 * 돌려줌 { groups: [{ id, kind, count, reask, text, template, keys, lastAt }], examples: [{ text, at }], total, used }
 *   groups 는 MIN_GROUP 번 이상만, 많이 쓴 순. examples 는 다시 시키지 않은 최근 요청(배우기 「비슷했던 내 요청」 — 화면이 고른다)
 */
export function buildGroups(sessions, { threshold = THRESHOLD, cap = CAP, keep = KEEP, examples: exMax = 200 } = {}) {
  let all = [];
  for (const s of sessions) {
    const items = s.items.filter((x) => isPhrase(x.text));
    items.forEach((x, i) => {
      const text = String(x.text).trim();
      const n = normalize(text);
      const next = items[i + 1];
      all.push({ key: s.key, kind: text.startsWith('/') ? 'cmd' : x.kind ?? s.kind, at: x.at, text, n, g: grams(n), reask: Boolean(next && similarity(grams(n), grams(normalize(next.text))) >= REASK) });
    });
  }
  const total = all.length;
  all.sort((a, b) => a.at - b.at);
  if (all.length > cap) all = all.slice(-keep);
  const leaders = [], index = new Map(), members = [];
  for (const it of all) {
    const hits = new Map();
    for (const g of it.g) for (const l of index.get(g) ?? []) hits.set(l, (hits.get(l) ?? 0) + 1);
    let best = -1, bestJ = 0;
    for (const [l, ov] of hits) {
      const j = ov / (it.g.size + leaders[l].g.size - ov);
      if (j > bestJ) { bestJ = j; best = l; }
    }
    if (best >= 0 && bestJ >= threshold) { members[best].push(it); continue; }
    const id = leaders.length;
    leaders.push(it);
    members.push([it]);
    for (const g of it.g) { if (!index.has(g)) index.set(g, []); index.get(g).push(id); }
  }
  const kindOf = (m) => { const c = {}; for (const x of m) c[x.kind] = (c[x.kind] ?? 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; };
  const groups = members.map((m, i) => [m, leaders[i]]).filter(([m]) => m.length >= MIN_GROUP).map(([m, lead]) => ({
    id: `g${hashOf(lead.n)}`,
    kind: kindOf(m),
    count: m.length,
    reask: m.filter((x) => x.reask).length,
    text: maskSecrets(m.at(-1).text).slice(0, TEXT_MAX),
    template: template(m.map((x) => x.text)),
    keys: [...new Set(m.map((x) => x.key))].slice(-20),
    lastAt: m.at(-1).at,
  })).sort((a, b) => b.count - a.count || b.lastAt - a.lastAt);
  const examples = all.filter((x) => !x.reask && x.kind !== 'cmd' && x.text.length >= 20).slice(-exMax).reverse().map((x) => ({ text: maskSecrets(x.text).slice(0, TEXT_MAX), at: x.at }));
  return { groups, examples, total, used: all.length };
}
// 묶음 id 의 꼬리(같은 대표 글이면 다시 계산해도 같은 id — 화면이 펼친 묶음을 기억하게)
function hashOf(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
