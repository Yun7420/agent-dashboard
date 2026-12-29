// 서버 문구의 영어 판 중 세션 잠금(lib/session-lock.mjs · lock-api.mjs · 명령의 423) 몫 — lib/i18n-en.mjs 의 EN 에 그대로 합쳐진다
export const EN_LOCK = {
  '어느 터미널의 세션인지 확인하는 중이에요 — 잠시 뒤에 다시 해 주세요': 'Still working out which terminal this session is in — try again in a moment',
  '잠긴 세션이에요 — 잠금을 풀어 주세요': 'This session is locked — unlock it first',
  '잠긴 세션': 'Locked session',
  '여러 번 틀려서 잠시 막았어요': 'Too many wrong tries — blocked for a while',
  '비밀번호가 맞지 않아요': 'Wrong password',
  '비밀번호는 8자 이상, 두 번 똑같이 넣어 주세요': 'Use at least 8 characters, and enter the same password twice',
  '잠금 파일을 읽지 못했어요 — 터미널에서 agent-dashboard lock reset 으로 초기화할 수 있어요': 'Could not read the lock file — run agent-dashboard lock reset in a terminal to reset it',
  '[잠금] 잠금 파일을 읽지 못했어요 — 터미널에서 agent-dashboard lock reset 으로 초기화할 수 있어요': '[Lock] Could not read the lock file — run agent-dashboard lock reset in a terminal to reset it',
  '아직 잠금 비밀번호가 없어요': 'No lock password has been set yet',
  '[잠금] 잠금 비밀번호 틀림({n}번)': '[Lock] Wrong lock password ({n})',
  'lock 다음에 reset 을 붙여 주세요 — 잠금 비밀번호와 잠긴 세션 목록을 모두 지워요': 'Add reset after lock — it deletes the lock password and the list of locked sessions',
  '세션 잠금을 초기화했어요 — 비밀번호와 잠긴 세션 목록을 지웠어요(켜진 대시보드에도 바로)': 'Session lock reset — the password and the list of locked sessions are deleted (a running dashboard sees it right away)',
  '지울 세션 잠금이 없어요': 'There is no session lock to reset',
};
