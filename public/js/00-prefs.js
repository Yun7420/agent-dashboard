// 브라우저 저장값(agent-deck): 읽기 · 모양 검사 · 저장. 모든 화면 파일이 pref · savePref 를 쓰므로 01-core 보다 먼저 불러온다
// 읽을 때 한 곳에서 키마다 모양을 거른다 — 깨진 · 손댄 값 하나(null · 글 · 숫자 · 배열 아닌 order …)로 화면 전체가 빈 채 멈췄다(회귀 점검 G1).
// 틀린 키는 지운다(쓰는 파일의 ??= 가 기본값을 넣는다). 고쳤으면 바로 저장해 다음에 다시 걸리지 않게
const TERM_MAX = 5; // 터미널 창 한 페이지의 칸 수(29-term-split.js) — 서버의 MAX_TERMS(lib/term-api.mjs)와 같다
const TERM_COLS = { 2: [1, 1], 3: [1, 1], 4: [1, 1], 5: [1, 1, 1] }; // 칸 수마다 열의 처음 너비 비율
const PREF_SHAPE = { array: ['order', 'hidden', 'termSplit'], object: ['seen', 'expandSubs', 'termWidth'], string: ['season', 'ruleApp', 'listTab', 'lang', 'restoreDismissed', 'seenProblems'], boolean: ['welcomed', 'notify', 'usageLinked', 'asideFolded'], number: ['termPage'] };
// 순수 판정(test/prefs.test.mjs): 읽은 값 → 쓸 수 있는 객체(같은 객체를 고쳐 돌려준다, 객체가 아니면 새 {})
function cleanPrefs(raw) {
  const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v), p = obj(raw) ? raw : {};
  const ok = { array: Array.isArray, object: obj, string: (v) => typeof v === 'string', boolean: (v) => typeof v === 'boolean', number: (v) => Number.isInteger(v) && v >= 0 };
  for (const [shape, keys] of Object.entries(PREF_SHAPE)) for (const k of keys) if (k in p && !ok[shape](p[k])) delete p[k];
  for (const k of PREF_SHAPE.array) if (p[k]) p[k] = p[k].filter(ok.string); // 세션 열쇠 목록
  for (const [x, v] of Object.entries(p.seen ?? {})) if (!Number.isFinite(v)) delete p.seen[x]; // 본 시각
  if (p.termSplit) p.termSplit = [...new Set(p.termSplit)]; // 터미널 창에 같이 열어 둔 세션(모든 페이지 — 보던 페이지는 termPage)
  if (!['spring', 'summer', 'autumn', 'winter'].includes(p.season)) delete p.season; // 계절 배경(34-season.js) — 없으면 끔
  // 끌어서 바꾼 너비: 칸 수 → 열마다의 비율(더하면 1). 열 수가 다르거나 숫자가 이상하면 그 칸 수만 처음 너비로
  for (const [n, v] of Object.entries(p.termWidth ?? {})) if (!Array.isArray(v) || v.length !== TERM_COLS[n]?.length || !v.every((x) => Number.isFinite(x) && x >= 0.05) || Math.abs(v.reduce((a, b) => a + b, 0) - 1) > 0.01) delete p.termWidth[n];
  for (const k of ['micNoticeOk', 'showEnded', 'chatFolded', 'chatH', 'phrSide', 'phrSideW', 'reqSide', 'reqFolded', 'reqSideW', 'rulesMap', 'opened', 'theme', 'termCards', 'drafts', 'drawerW', 'sort']) delete p[k]; // 없앤 기능의 저장값(간추리기 B3 음성 입력 · 실시간 공유의 함께 보기 채팅 · 「내 문장」 옆 칸 · 「이 세션 요청」 칸 — 12-23 뺌 · 조직도 규칙 꼬리표 켜기 — 12-11 늘 켬 · 방 머리 「내 차례」의 마지막으로 연 시각 — 12-17 방 모양 되돌림 · 왼쪽 목록 접기 — 12-23 넓은 화면의 목록을 뺌 · 오른쪽 패널의 폭과 입력 칸에 쓰던 글 — 12-23 뺌 · 목록 정렬 고르기 — 12-24 뺌, 순서(order)는 남긴다)
  return p;
}
const prefRaw = (() => { try { return localStorage.getItem('agent-deck'); } catch { return null; } })();
const pref = cleanPrefs((() => { try { return JSON.parse(prefRaw || '{}'); } catch { return {}; } })());
const savePref = () => { try { localStorage.setItem('agent-deck', JSON.stringify(pref)); } catch {} };
if (prefRaw && JSON.stringify(pref) !== prefRaw) savePref();
