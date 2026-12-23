// 경로 도우미: 저장소 위치 · 데이터 폴더 · 「이 폴더 안인가」 검사를 한곳에 둔다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 시험 모드: DASHBOARD_TEST=1 이고 데모가 아닐 때만. 이때만 DASHBOARD_HOME(홈 대신 쓸 임시 폴더) · DASHBOARD_TOKEN_FILE 을 읽는다.
// 평소 실행(npm start · agent-dashboard run · restore)은 이 변수를 무시한다 — 다른 프로그램이 환경 변수만으로 토큰 위치를 바꾸지 못하게.
// 홈 · 도구 기록 폴더(~/.claude · ~/.codex)는 모두 여기서 정한다
export const TEST_MODE = process.env.DASHBOARD_TEST === '1' && process.env.DEMO !== '1';
export const HOME = TEST_MODE && process.env.DASHBOARD_HOME ? path.resolve(process.env.DASHBOARD_HOME) : os.homedir();
// Claude Code(CLAUDE_CONFIG_DIR) · Codex(CODEX_HOME)는 환경 변수로 기록 · 설정 폴더를 옮길 수 있다 → 옮긴 사람도 세션이 보이게 따른다.
// 시험 모드에선 무시한다(개발자 환경에 변수가 있어도 시험이 실제 기록을 읽지 않게)
// 맨 앞 ~ (혼자 또는 ~/…)만 홈으로 — ~user 꼴은 그대로. 환경 변수 · 설정 목록 · 새 세션 폴더가 같은 규칙을 쓴다
export const expandHome = (p, home = HOME) => String(p).replace(/^~(?=$|\/)/, home);
const envDir = (name) => (!TEST_MODE && process.env[name] ? path.resolve(expandHome(process.env[name], os.homedir())) : null);
export const CLAUDE_DIR = envDir('CLAUDE_CONFIG_DIR') ?? path.join(HOME, '.claude');
export const CODEX_DIR = envDir('CODEX_HOME') ?? path.join(HOME, '.codex');
// 대시보드가 만드는 파일은 모두 여기 아래: 토큰 · 업로드 · 상태줄 · 한도 · 복구 목록 · 알림 설정 · 로그
// 시험용으로 켜기(DASHBOARD_TRY=1, 데모 아님): 쓰던 대시보드를 그대로 두고 저장소 코드를 다른 포트에 나란히 띄운다. 자기 파일은 따로
// ~/.agent-dashboard-try 에 두고, MAIN_DIR(쓰던 폴더)은 세션 잠금(같은 잠금을 지켜야 해서)과 상태줄 기록 읽기에만 쓴다
export const TRY = process.env.DASHBOARD_TRY === '1' && process.env.DEMO !== '1';
export const MAIN_DIR = path.join(HOME, '.agent-dashboard');
export const DATA_DIR = TRY ? path.join(HOME, '.agent-dashboard-try') : MAIN_DIR;

// 토큰 파일(lib/token.mjs): 평소엔 DATA_DIR/token(600) — 처음 한 번 저장소 폴더의 옛 파일(.dashboard-token · .deck-token)을 옮긴다.
// 데모는 따로 DATA_DIR/demo-token(옮기기 없음 — 저장소를 복사해 띄운 데모가 실제 토큰 자리를 먼저 만들지 않게),
// 시험 모드에서만 DASHBOARD_TOKEN_FILE(옮기기 없음 — 저장소의 옛 파일을 건드리지 않게)
const DEMO_TOKEN_FILE = path.join(DATA_DIR, 'demo-token');
export function tokenFiles(root) {
  if (TEST_MODE && process.env.DASHBOARD_TOKEN_FILE) return { file: path.resolve(process.env.DASHBOARD_TOKEN_FILE), legacy: [] };
  if (process.env.DEMO === '1') return { file: DEMO_TOKEN_FILE, legacy: [] };
  if (TRY) return { file: path.join(DATA_DIR, 'token'), legacy: [] }; // 옛 파일은 쓰던 쪽이 옮길 몫
  return { file: path.join(DATA_DIR, 'token'), legacy: [path.join(root, '.dashboard-token'), path.join(root, '.deck-token')] };
}

// import.meta.url → 그 파일이 있는 폴더. new URL(…).pathname 은 공백 · 한글을 %20 · %ED… 로 남겨
// 「My Projects」 같은 폴더에서 화면 파일 · 토큰 경로가 틀렸다 → fileURLToPath 로 실제 경로를 얻는다
export const dirOf = (metaUrl) => path.dirname(fileURLToPath(metaUrl));

// p 가 parent 자신이거나 그 아래인가. startsWith(parent) 만 보면 「uploads-x」 · 「/Users/me-other」 같은 옆 폴더도 통과한다
export function isInside(parent, p) {
  const a = path.resolve(String(parent));
  const b = path.resolve(String(p));
  return b === a || b.startsWith(a.endsWith(path.sep) ? a : a + path.sep);
}

// 링크를 푼 실제 경로로도 parent 안인가. 글자로는 홈 아래인 ~/x 가 홈 밖(/etc 등)을 가리키는 링크면 거절한다.
// 양쪽을 다 푼다(홈 자체가 링크인 경우 · macOS 의 /var → /private/var). 없는 경로는 false
export function isInsideReal(parent, p) {
  try {
    return isInside(fs.realpathSync(String(parent)), fs.realpathSync(String(p)));
  } catch {
    return false;
  }
}

// 브라우저가 보낸 경로 목록이 모두 dir 안인가(배열이 아니면 거절). 링크를 풀어도 안이어야 하고, 없는 파일은 거절
export const allInside = (dir, list) => Array.isArray(list) && list.every((p) => isInside(dir, p) && isInsideReal(dir, p));

// 화면에 보여 줄 때만: 홈 아래면 ~ 로 줄인다(옆 폴더 /Users/me-other 는 그대로)
export const tildify = (p) => (p && isInside(HOME, p) ? '~' + path.resolve(p).slice(HOME.length) : p);
