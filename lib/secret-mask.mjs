// 비밀 꼴 가리기(「읽는 규칙」 파일 앞부분 보기 — lib/rules-api.mjs peek): 규칙 파일에 토큰 · 키가 적혀 있을 수 있어 화면에 보내기 전에 가린다.
// 규칙 · 계산만: 알려진 토큰 꼴(sk- · ghp_ · xox · AKIA · AIza · JWT …) · 긴 16진수 · 대소문자+숫자가 섞인 긴 덩어리 · 주소의 ?token= 값 ·
// 이름이 비밀인 값(API_TOKEN=… · password: …) · 개인 키 블록 줄. 가린 자리는 MASK — 이름(KEY=)은 남겨 무엇이 있었는지는 보이게
const SECRET = /\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{8,}|[0-9a-fA-F]{32,}|[A-Za-z0-9_-]{40,}={0,2})(?![\w=-])|([?&](?:t|token|key|secret|password|code)=)[^\s&#]+/g;
const NAMED = /^(sk-|gh[pousr]_|github_pat_|xox|AKIA|AIza|eyJ)|^[0-9a-fA-F]+$/;
const NAMED_VALUE = /\b([\w.-]*(?:token|secret|passw(?:or)?d|api[_-]?key|private[_-]?key|access[_-]?key|client[_-]?secret)[\w.-]*["']?\s*[:=]\s*)(["']?)[^\s"',;]{4,}\2/gi;
export const MASK = '••••';

export function maskSecrets(text) {
  return String(text ?? '')
    .replace(NAMED_VALUE, (m, name, q) => `${name}${q}${MASK}${q}`)
    .replace(SECRET, (m, tok, q) => {
      if (q) return `${q}${MASK}`;
      return NAMED.test(tok) || (/[A-Z]/.test(tok) && /[a-z]/.test(tok) && /\d/.test(tok)) ? MASK : m;
    });
}

// 여러 줄: 개인 키 블록(-----BEGIN … PRIVATE KEY----- ~ END) 안쪽 줄은 통째로 가린다
export function maskLines(lines) {
  let inKey = false;
  return lines.map((l) => {
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(l)) { inKey = !/-----END /.test(l); return l.replace(/(-----BEGIN [A-Z ]*PRIVATE KEY-----).*/, `$1 ${MASK}`); }
    if (inKey) { if (/-----END /.test(l)) { inKey = false; return l; } return MASK; }
    return maskSecrets(l);
  });
}
