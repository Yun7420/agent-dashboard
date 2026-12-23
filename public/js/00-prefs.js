// 브라우저 저장값(agent-deck): 읽기 · 모양 검사 · 저장. 모든 화면 파일이 pref · savePref 를 쓰므로 01-core 보다 먼저 불러온다
// 읽을 때 한 곳에서 키마다 모양을 거른다 — 깨진 · 손댄 값 하나(null · 글 · 숫자 · 배열 아닌 order …)로 화면 전체가 빈 채 멈췄다(회귀 점검 G1).
// 틀린 키는 지운다(쓰는 파일의 ??= 가 기본값을 넣는다). 고쳤으면 바로 저장해 다음에 다시 걸리지 않게
const PREF_SHAPE = { array: ['order', 'hidden'], object: ['seen', 'expandSubs', 'termSplit'], string: ['ruleApp', 'sort', 'listTab', 'lang', 'restoreDismissed', 'seenProblems'], boolean: ['welcomed', 'notify', 'usageLinked'] };
// 터미널 창의 칸 수와 칸마다의 세션 열쇠(빈 칸은 null) — 칸은 1 · 2 · 4 뿐, 같은 세션은 한 칸에만
function cleanSplit({ n, keys }) {
  const size = [1, 2, 4].includes(n) ? n : 1, list = Array.isArray(keys) ? keys.slice(0, size) : [];
  return { n: size, keys: list.map((k, i) => (typeof k === 'string' && list.indexOf(k) === i ? k : null)) };
}
// 순수 판정(test/prefs.test.mjs): 읽은 값 → 쓸 수 있는 객체(같은 객체를 고쳐 돌려준다, 객체가 아니면 새 {})
function cleanPrefs(raw) {
  const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v), p = obj(raw) ? raw : {};
  const ok = { array: Array.isArray, object: obj, string: (v) => typeof v === 'string', boolean: (v) => typeof v === 'boolean' };
  for (const [shape, keys] of Object.entries(PREF_SHAPE)) for (const k of keys) if (k in p && !ok[shape](p[k])) delete p[k];
  for (const k of PREF_SHAPE.array) if (p[k]) p[k] = p[k].filter(ok.string); // 세션 열쇠 목록
  for (const [x, v] of Object.entries(p.seen ?? {})) if (!Number.isFinite(v)) delete p.seen[x]; // 본 시각
  if (p.termSplit) p.termSplit = cleanSplit(p.termSplit);
  for (const k of ['micNoticeOk', 'showEnded', 'chatFolded', 'chatH', 'phrSide', 'phrSideW', 'reqSide', 'reqFolded', 'reqSideW', 'rulesMap', 'opened', 'asideFolded', 'theme', 'termCards', 'drafts', 'drawerW']) delete p[k]; // 없앤 기능의 저장값(간추리기 B3 음성 입력 · 실시간 공유의 함께 보기 채팅 · 「내 문장」 옆 칸 · 「이 세션 요청」 칸 — 12-23 뺌 · 조직도 규칙 꼬리표 켜기 — 12-11 늘 켬 · 방 머리 「내 차례」의 마지막으로 연 시각 — 12-17 방 모양 되돌림 · 왼쪽 목록 접기 — 12-23 넓은 화면의 목록을 뺌 · 오른쪽 패널의 폭과 입력 칸에 쓰던 글 — 12-23 뺌)
  return p;
}
const prefRaw = (() => { try { return localStorage.getItem('agent-deck'); } catch { return null; } })();
const pref = cleanPrefs((() => { try { return JSON.parse(prefRaw || '{}'); } catch { return {}; } })());
const savePref = () => { try { localStorage.setItem('agent-deck', JSON.stringify(pref)); } catch {} };
if (prefRaw && JSON.stringify(pref) !== prefRaw) savePref();
