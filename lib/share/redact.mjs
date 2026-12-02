// 공유 링크로 나가는 글자의 자동 가림 — 규칙은 이 파일 한곳에만 둔다(공유 스냅샷 · 시험이 같이 쓴다).
// 대화 속에 붙여 넣은 키 · 토큰이 링크를 받은 사람에게 그대로 보이지 않게. 완벽한 차단이 아니라 「흔한 꼴」을 줄이는 안전망 —
// 그래서 공유 창의 확인 문구(링크를 가진 사람이 대화를 봄)는 그대로 둔다. 홈 폴더 경로는 ~ 로, 이 Mac 의 사용자 · 호스트 이름은 가린다
export const MASK = '••••';

// 따옴표 없는 값: 공백 · 따옴표 · 구분 글자가 아닌 ASCII 4글자 이상, 바로 뒤가 ( 이면 함수 부르기(getToken()) 라 아님.
// ASCII 만이라 「token: 만료됐어요」 같은 한국어 설명은 건드리지 않는다
const VALUE = String.raw`("[^"\n]*"|'[^'\n]*'|[\x21\x23-\x26\x2a-\x2b\x2d-\x3a\x3c-\x7e]{4,}(?![\w(.-]))`;
const keepQuote = (k, v) => `${k}${/^["']/.test(v) ? v[0] + MASK + v[0] : MASK}`;
// 비밀이 담기는 이름: 앞뒤에 이름 글자가 붙어도(STRIPE_SECRET_KEY · DB_PASSWORD_PROD · TOKEN_PROD · OPENAI_KEY · auth_key · credentials).
// key 는 낱말 첫머리일 때만(monkey 아님), auth 는 author 가 아닐 때만
const SECRET_NAME = String.raw`[A-Za-z0-9_-]*?(?:password|passwd|pwd|token|secret|credential|auth(?![a-z])|authorization|(?<![a-z])key)[A-Za-z0-9_-]*`;

// [이름, 꼴, 바꾸는 법] — 바꾸는 법이 없으면 통째로 MASK. 앞부분(Bearer · 키 이름 · 사용자 이름)은 남겨 무엇이 가려졌는지는 보이게
export const RULES = [
  ['private-key', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g],
  // 주소 속 비밀번호(postgres://admin:pw@ · https://user:pass@) — 비밀번호 자리만
  ['url-password', /\b([a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]+:)([^\s@/'"]+)@/gi, (m, k) => `${k}${MASK}@`],
  ['anthropic-openai', /\bsk-[A-Za-z0-9_-]{16,}/g], // sk-ant-api03-… · sk-proj-…
  ['stripe', /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/g],
  ['github', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ['gitlab', /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ['huggingface', /\bhf_[A-Za-z0-9]{20,}/g],
  ['sendgrid', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g],
  ['slack', /\b(?:xox[abeoprs]|xapp)-[A-Za-z0-9-]{10,}/g],
  ['slack-webhook', /(hooks\.slack\.com\/services\/)[A-Za-z0-9/_-]+/g, (m, k) => `${k}${MASK}`],
  ['aws-key-id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['google', /\bAIza[0-9A-Za-z_-]{35}/g],
  ['npm', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}/g],
  // 머리글: Authorization: <방식> <값> · Cookie: 전부(대시보드 로그인 쿠키 ad_session_<포트> 포함)
  ['authorization', /(Authorization:\s*(?:Bearer|Basic|token|Token|Bot)?\s*)[^\s"']{8,}/gi, (m, k) => `${k}${MASK}`],
  ['bearer', /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, (m, k) => `${k} ${MASK}`],
  ['cookie', /(Cookie:\s*)[^\n"']+/gi, (m, k) => `${k}${MASK}`],
  ['session-cookie', /\b(ad_session_\d+=)[^\s;"'&]+/g, (m, k) => `${k}${MASK}`],
  // 명령 줄: --password x · --token=x · --api-key x · curl -u user:pass · mysql … -p'x'
  ['cli-flag', /(--(?:password|passwd|pass|token|api-?key|secret|client-secret|access-token|auth-token)(?:=|\s+))("[^"\n]*"|'[^'\n]*'|[^\s"']+)/gi, (m, k, v) => keepQuote(k, v)],
  ['curl-user', /(\s(?:-u|--user)\s+['"]?[^\s:'"]+:)([^\s'"]+)/g, (m, k) => `${k}${MASK}`],
  ['mysql-p', /\b((?:mysql|mysqldump|mariadb|mysqladmin)\b[^\n]*?\s-p)('[^'\n]*'|"[^"\n]*"|[^\s'"]+)/g, (m, k, v) => keepQuote(k, v)],
  // 키=값 · 키: 값 (password=… · "token": "…" · STRIPE_SECRET_KEY=…). 값이 따옴표면 따옴표 안만
  ['key-value', new RegExp(String.raw`\b(${SECRET_NAME}["']?\s*[=:]\s*)(?!(?:Bearer|Basic|token|Token|Bot)\s)${VALUE}`, 'gi'), (m, k, v) => keepQuote(k, v)], // Authorization: Bearer … 의 방식 이름은 남김
  // 주소 속 짧은 이름의 열쇠(대시보드 로그인 링크 /login?t=… 등)
  ['url-key', /([?&](?:t|key|sig|signature|code|auth|token|access_token|api_key|apikey|password)=)[^\s&#"']{8,}/gi, (m, k) => `${k}${MASK}`],
];

// 홈 폴더(/Users/이름 · /home/이름)를 ~ 로. 이 Mac 의 홈이 아닌 다른 사용자 경로도 이름을 가린다
const HOME_RE = /(?:\/Users|\/home)\/[^/\s"'`]+/g;
// 기록 폴더 이름 꼴의 홈(-Users-<이름>- · -home-<이름>-, Claude Code 가 경로의 / · . 를 - 로 바꾼 것)도 — 프로젝트 이름 · 경로 글자로 새지 않게
const HOME_KEY_RE = /(?<![\w-])-(?:Users|home)-[^-\s/"'`]+/g;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * names  더 가릴 낱말 — 본체가 이 Mac 의 사용자 이름 · 호스트 이름을 넘긴다(셸 프롬프트 user@Hostname 같은 곳).
 *        3글자보다 짧은 이름은 흔한 낱말과 겹쳐 쓰지 않는다. 대소문자 무시 · 낱말 경계에서만
 */
export function redact(text, names = []) {
  let out = String(text ?? '').replace(HOME_RE, '~').replace(HOME_KEY_RE, '~');
  for (const [, re, fn] of RULES) out = out.replace(re, fn ?? MASK);
  for (const n of names) if (typeof n === 'string' && n.length >= 3) out = out.replace(new RegExp(`(?<![\\w-])${escapeRe(n)}(?![\\w-])`, 'gi'), MASK);
  return out;
}
