// 요청 값 검사. 틀리면 서버가 400 으로 돌려준다(조용히 기본값으로 넘기지 않게)
export const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v);

// YYYY-MM-DD 이면서 실제로 있는 날짜(2026-02-30 같은 날은 거절). 로컬 날짜로 되돌려 같은지 본다
export function validDate(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return false;
  const t = new Date(`${d}T00:00:00`);
  const back = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  return back === d;
}

// 세션 이름(/rename): NFC · 앞뒤 공백(스페이스)을 자른 값, 못 쓰면 null. tmux 에 글자로 쳐 넣으니 줄바꿈 · 제어 문자(Cc)는 물론
// 보이지 않는 서식 문자(Cf — 폭 0 · 방향 바꾸기) · 줄/문단 구분(U+2028/2029)도 거절 — 다른 입력이 끼어들거나 화면과 다른 이름이 되지 않게.
// 60자: 새 세션 이름 칸과 같은 상한(lib/commands.mjs spawn) — 목록 · 조직도에서 말줄임 없이 알아볼 만한 길이
export const NAME_MAX = 60;
export function sessionName(v) {
  if (typeof v !== 'string' || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(v)) return null; // 자르기 전에 본다 — 끝 줄바꿈도 「잘라서 통과」가 아니라 거절
  const t = v.normalize('NFC').trim();
  return t && [...t].length <= NAME_MAX ? t : null;
}

// 세션 열쇠: 「도구:ID」(claude:… · codex:…). 빈 값 · 이상한 글자는 거절
export const KEY_RE = /^[a-z]+:[\w.-]{1,128}$/;

