// 「내 문장」 계산: 내가 친 요청을 비슷한 것끼리 묶고(글자 3그램), 묶음마다 바뀌는 곳을 {빈칸}으로 둔 틀을 뽑는다.
// AI 없이 규칙 · 계산만 — 글은 이 Mac 안에서만 다루고, 화면에 줄 글은 비밀 꼴(토큰 · 키)을 가린다. 파일 · 경로 · 잠금은 lib/phrases-api.mjs
// 기준값(2026-12-08 실측 · 30일 4,015개): 0.6 에서 묶음 크기가 고르고(최대 44) 4천 개 0.3초 · 1만 개 1.2초 → 1만 개를 넘으면 최근 3,000개만

export const THRESHOLD = 0.6; // 묶음 기준(3그램 Jaccard)
export const REASK = 0.5; // 같은 세션 다음 요청이 이만큼 비슷하면 「다시 시킴」
const CAP = 10_000, KEEP = 3_000; // 이보다 많으면 최근 KEEP 개만 — 묶기는 개수에 거의 비례하지만 틱 밖에서도 1초 안쪽으로
const MIN_GROUP = 3; // 이만큼 써야 「자주 쓰는 요청」(모두 섞을 때) — 프로젝트별은 lib/phrases-api.mjs 가 2 · 0.5 로(한 프로젝트 안 반복이 적다, 실측 12-08)
const TEXT_MAX = 300; // 화면에 보내는 글 · 견주는 글 길이
const WELL_MIN = 4, WELL_MAX = 8; // 「잘 갖춘 내 요청」: 점검 다섯 항목 중 이만큼 · 최근 몇 개
const MIN_KEPT = 3; // 틀에 남는 낱말이 이보다 적으면 틀을 만들지 않는다(짧은 글 묶음은 「쓴 그대로」만 — 실측 안 된 틀은 대부분 2~4낱말)

// 내가 친 말만: 붙여 넣은 덩어리(<pasted_content> — 닫는 꼬리가 없으면 끝까지) · 셸 입출력(<bash-…>) · 첨부 자리(「[Image #1]」 · 「첨부: 경로」)는 뗀다
export const ownText = (t) => String(t ?? '')
  .replace(/<pasted_content\b[^>]*>[\s\S]*?(?:<\/pasted_content>|$)/g, ' ')
  .replace(/<(bash-input|bash-stdout|bash-stderr|local-command-stdout)>[\s\S]*?(?:<\/\1>|$)/g, ' ')
  .replace(/\[(?:Pasted text|Image) #\d+[^\]]*\]/gi, ' ')
  .replace(/첨부:\s*\S+/g, ' ')
  .replace(/\s+/g, ' ').trim();
// 지시문인가: 부탁 · 명령 끝맺음(한국어) · 명령 동사로 시작(영어) · 물음 — 인사 · 맞장구 · 보고(「…했어」 「이렇게 나와요」)는 아니다.
// 짧은 대답 목록을 늘리는 대신 「무엇을 해 달라는 말인가」로 가른다. 실측(2026-12-08 · 30일 4,015개): 약 53% 가 지시문, 판정을 고친 뒤 새 무작위 30개마다 손 점검 — 마지막 오판 2(바람 · 제안 꼴, 그 뒤 끝맺음에 더함)
const KO_REQ = /(줘|줘요|주세요|주실래요|주시겠어요|해라|하자|합시다|하세요|해요|해 봐|해봐|봐 줘|부탁|할래|할 수 있(어|나|을까|나요)|하면 돼|할까|볼까|일까|인가요?|어때|어떨까|해야|하고 싶|원해|바꿔|고쳐|만들어|넣어|빼 줘|빼줘|지워|알려|진행해|돌려|띄워|찾아|읽어|써 줘|올려|맞춰|줄여|늘려|옮겨|나눠|합쳐|해 주|해주|해 볼래|해볼래|해 줄래|해줄래|줄래|볼래|면 좋겠|게 좋을\s?(것|거)\s?같)/; // 끝 둘: 바람 · 제안 꼴(「~되면 좋겠어요」)
const EN_REQ = /^(please |can you |could you |would you |let'?s |pls )|^(fix|add|make|run|check|create|update|remove|delete|write|explain|show|review|refactor|implement|build|find|list|move|rename|test|debug|summarize|compare|investigate|set up|install|deploy|change|use|try|give|tell|look)\b/i;
const QWORD = /(왜|어떻게|어떤|무엇|무슨|뭐|뭘|어디|언제|몇|누가|어느|어때|어떨|\bwhy\b|\bhow\b|\bwhat\b|\bwhere\b|\bwhen\b|\bwhich\b|\bwho\b)/i;
const QEND = /(나요|까요|까|니|냐|죠|가요|가|는지|래|래요)\s*\?/;
const isQuestion = (t) => /\?/.test(t) && (QWORD.test(t) || QEND.test(t) || /[^데\s?]\s*\?/.test(t)); // 「…인데?」 「…던데?」 는 감탄 · 혼잣말
const COURTESY = /^(고생|수고|감사|고마워|고맙|좋아|좋습니다|좋네|좋아요|넵|네|예|응|오케이|ok|okay|thanks|thank you|great|nice|cool|굿|완벽|훌륭|대박|ㅋ|ㅎ)/i;
export function isInstruction(text) {
  const t = ownText(text);
  if (t.startsWith('/')) return t.length > 1;
  if (t.length < 6) return false;
  if (!(KO_REQ.test(t) || EN_REQ.test(t) || isQuestion(t))) return false;
  if (COURTESY.test(t) && t.length < 15) return false; // 「넵 진행해주세요」 같은 맞장구 승인
  if (t.length < 16 && /(이렇게|저렇게|그렇게|이거|이게|저거|그거)/.test(t)) return false; // 첨부 · 화면을 가리키는 짧은 말(「이렇게 맞나요?」) — 다시 쓸 문장이 아니다
  if (t.length < 12 && isQuestion(t)) return false; // 내용 없는 짧은 물음(「어떻게 하면 될까요?」)
  return !(/^(안녕|hello|hi\b|hey\b)/i.test(t) && t.length < 20); // 인사
}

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
 * - 글은 내가 친 말만(ownText), 지시문만(isInstruction — 인사 · 맞장구 · 보고 · 붙여 넣은 덩어리 빼기). 「/」 로 시작하면 kind 는 'cmd'
 * - 다시 시킴: 같은 세션의 바로 다음 요청이 REASK 이상 비슷하면 그 요청은 다시 시킨 것
 * - 리더 묶기: 앞에서부터 가장 비슷한 묶음(대표 글 기준, THRESHOLD 이상)에 넣고, 없으면 새 묶음 — 대표 글의 3그램 → 묶음 번호 색인으로 후보만 견준다
 * 돌려줌 { groups: [{ id, kind, count, reask, text, template, keys, lastAt }], wellFormed: [{ text, kind, key, at }], examples: [{ text, at }], total, used }
 *   wellFormed(「잘 갖춘 내 요청」) = 점검 항목 4개 이상 · 다시 시키지 않은 지시문, 최근 순 WELL_MAX 개
 *   groups 는 MIN_GROUP 번 이상만, 많이 쓴 순. examples 는 다시 시키지 않은 최근 요청(배우기 「비슷했던 내 요청」 — 화면이 고른다)
 */
export function buildGroups(sessions, { threshold = THRESHOLD, cap = CAP, keep = KEEP, examples: exMax = 200, minGroup = MIN_GROUP } = {}) {
  let all = [];
  for (const s of sessions) {
    const items = s.items.filter((x) => isInstruction(x.text));
    items.forEach((x, i) => {
      const text = ownText(x.text);
      const n = normalize(text);
      const next = items[i + 1];
      all.push({ key: s.key, kind: text.startsWith('/') ? 'cmd' : x.kind ?? s.kind, at: x.at, text, n, g: grams(n), reask: Boolean(next && similarity(grams(n), grams(normalize(ownText(next.text)))) >= REASK) });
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
  const groups = members.map((m, i) => [m, leaders[i]]).filter(([m]) => m.length >= minGroup).map(([m, lead]) => ({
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
  const wellFormed = all.filter((x) => !x.reask && x.kind !== 'cmd' && checkPrompt(x.text).have.length >= WELL_MIN).slice(-WELL_MAX).reverse()
    .map((x) => ({ text: maskSecrets(x.text).slice(0, TEXT_MAX), kind: x.kind, key: x.key, at: x.at }));
  return { groups, wellFormed, examples, total, used: all.length };
}
// 묶음 id 의 꼬리(같은 대표 글이면 다시 계산해도 같은 id — 화면이 펼친 묶음을 기억하게)
function hashOf(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

// 요청 점검(배우기): 무엇이 빠졌는지만 — 효과는 주장하지 않는다(0단계 실측에서 어느 항목도 「한 번에 끝남」과 일관된 관계가 없었다, ROADMAP).
// 낱말 · 모양 규칙만 — 항목마다 흔한 꼴은 test/fixtures/phrase-checks.json(실사용 피드백 12-08: 「~맥락으로 · 배경은 · 완료는 ~」 가 빠졌다). 돌려줌 { have: ['purpose' | 'context' | 'format' | 'scope' | 'done'], vague: [낱말], similar: { text, at } | null }
const CHECKS = {
  purpose: /(위해|려고|하려면|목적|용도|의도|때문에|그래야|so that|in order to|because|\bgoal\b|purpose)/i,
  context: /(맥락|배경|상황(은|이|에서)|바탕|참고|기준으로|읽고|기존|첨부|for context|background|\[image|\/[\w.-]+\/|\b[\w-]+\.[a-z]{2,4}\b|@\S|based on|according to|see )/i,
  format: /(형식|표로|목록|json|마크다운|markdown|한 줄|줄로|\d+\s*(개|줄|자)|형태|양식|처럼|\btable\b|\blist\b|bullet)/i,
  scope: /(만[\s,.!?]|만$|까지|범위|이번엔|하나만|제외|빼고|건드리지|말고|\bonly\b|except|\bscope\b|(don'?t|do not) touch)/i,
  done: /(확인|테스트|통과|완료|되면|끝나면|알려\s?(줘|주세요)|보고해|검증|\btests?\b|verify|until|\bpass(es)?\b|done when|let me know)/i,
};
const VAGUE = /(이거|그거|저거|이것|그것|저것|알아서|등등|대충|적당히|뭔가|어떻게든|(?<![가-힣])좀(?![가-힣])|(?<![가-힣])잘(?=\s)|\bthis thing\b|\bstuff\b|\betc\b|\bsomehow\b)/gi;
export function checkPrompt(text, examples = []) {
  const t = String(text ?? '').slice(0, 2000);
  const have = Object.keys(CHECKS).filter((k) => CHECKS[k].test(t));
  const vague = [...new Set([...t.matchAll(VAGUE)].map((m) => m[0].trim()))];
  const g = grams(normalize(t));
  // 비슷했던 예: 쓰는 중인 글의 3그램이 지난 요청에 얼마나 들어 있나(덮음) — 짧게 쓴 글 ↔ 자세했던 요청은 Jaccard 로는 0.2 남짓이라 거의 안 보였다
  let similar = null, best = 0.4; // 흐린 말 · 짧은 앞말이 섞여도 핵심이 겹치면 — 다만 겹친 3그램이 8개는 돼야(「고쳐 줘」 만 같은 건 아님)
  for (const e of examples) {
    const eg = grams(normalize(e.text));
    let o = 0;
    for (const x of g) if (eg.has(x)) o++;
    const cover = o / (g.size || 1);
    if (cover > best && o >= 8 && o / (g.size + eg.size - o || 1) < 0.95) { best = cover; similar = e; } // 거의 같은 글(방금 쓴 것)은 예가 아니다
  }
  return { have, vague, similar };
}

/**
 * 프로젝트별 묶기(사용자 결정 12-08 — 같은 폴더 세션이 같은 일을 되풀이): 요청을 친 때 폴더 → 저장소 뿌리(rootOf)로 모아 따로 묶고(2번↑ · 0.5 — 한 프로젝트 안 반복이 적어서),
 * 「/」 명령은 프로젝트를 가리지 않으니 한 묶음. sessions = [{ key, items: [{ at, text, cwd }] }]
 * 돌려줌 { projects: [{ root, total, lastAt, groups, wellFormed }](지시문이 있는 프로젝트만 · 최근 순), commands: groups, examples, total }
 */
export function buildProjects(sessions, { rootOf }) {
  const byRoot = new Map(), cmd = [];
  for (const s of sessions) {
    const per = new Map(), c = [];
    for (const x of s.items) {
      if (ownText(x.text).startsWith('/')) { c.push(x); continue; }
      const root = rootOf(x.cwd);
      if (!root) continue;
      if (!per.has(root)) per.set(root, []);
      per.get(root).push(x);
    }
    for (const [root, items] of per) { if (!byRoot.has(root)) byRoot.set(root, []); byRoot.get(root).push({ key: s.key, kind: 'dev', items }); }
    if (c.length) cmd.push({ key: s.key, kind: 'cmd', items: c });
  }
  const projects = [...byRoot].map(([root, ss]) => {
    const r = buildGroups(ss, { threshold: 0.5, minGroup: 2 });
    return { root, total: r.total, lastAt: Math.max(...ss.flatMap((x) => x.items.map((i) => i.at))), groups: r.groups, wellFormed: r.wellFormed, examples: r.examples };
  }).filter((p) => p.total > 0).sort((a, b) => b.lastAt - a.lastAt);
  const c = buildGroups(cmd, { minGroup: 2 });
  return {
    projects: projects.map(({ examples, ...p }) => p),
    commands: c.groups,
    examples: projects.flatMap((p) => p.examples).sort((a, b) => b.at - a.at).slice(0, 200),
    total: projects.reduce((n, p) => n + p.total, 0) + c.total,
  };
}
