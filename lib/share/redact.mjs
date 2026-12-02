// 공유 링크로 나가는 글자의 자동 가림 — 규칙은 이 파일 한곳에만 둔다(공유 스냅샷 · 시험이 같이 쓴다).
// 대화 속에 붙여 넣은 키 · 토큰이 링크를 받은 사람에게 그대로 보이지 않게. 완벽한 차단이 아니라 「흔한 꼴」을 줄이는 안전망 —
// 그래서 공유 창의 확인 문구(링크를 가진 사람이 대화를 봄)는 그대로 둔다. 홈 폴더 경로는 ~ 로 바꿔 사용자 이름이 나가지 않게
export const MASK = '••••';

// [이름, 꼴, 바꾸는 법] — 바꾸는 법이 없으면 통째로 MASK. 앞부분(Bearer · 키 이름)은 남겨 무엇이 가려졌는지는 보이게
export const RULES = [
  ['private-key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g],
  ['anthropic-openai', /\bsk-[A-Za-z0-9_-]{16,}/g],
  ['github', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ['slack', /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g],
  ['aws-key-id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['google', /\bAIza[0-9A-Za-z_-]{35}/g],
  ['npm', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}/g],
  ['bearer', /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (m, k) => `${k} ${MASK}`],
  // 키=값 · 키: 값 (password=… · "token": "…" · API_KEY=…). 값이 따옴표면 따옴표 안만, 따옴표 없는 값은 4글자 이상 · 함수 부르기(getToken()) 는 아님
  ['key-value', /\b([A-Za-z0-9_]*(?:password|passwd|pwd|token|secret|api[_-]?key|access[_-]?key|private[_-]?key)["']?\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s"',;&()]{4,}(?![\w(.-]))/gi,
    (m, k, v) => `${k}${/^["']/.test(v) ? v[0] + MASK + v[0] : MASK}`],
  // 대시보드 로그인 링크(/login?t=…)처럼 주소 속 짧은 이름의 열쇠
  ['url-key', /([?&](?:t|key|sig|signature|code|auth)=)[^\s&#"']{8,}/gi, (m, k) => `${k}${MASK}`],
];

// 홈 폴더(/Users/이름 · /home/이름)를 ~ 로. 이 Mac 의 홈이 아닌 다른 사용자 경로도 이름을 가린다
const HOME_RE = /(?:\/Users|\/home)\/[^/\s"'`]+/g;

export function redact(text) {
  let out = String(text ?? '').replace(HOME_RE, '~');
  for (const [, re, fn] of RULES) out = out.replace(re, fn ?? MASK);
  return out;
}
