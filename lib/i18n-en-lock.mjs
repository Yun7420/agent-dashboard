// 서버 문구의 영어 판 중 세션 잠금(lib/session-lock.mjs · lock-api.mjs · 명령의 423) 몫 — lib/i18n-en.mjs 의 EN 에 그대로 합쳐진다
export const EN_LOCK = {
  '잠긴 세션이에요 — 잠금을 풀어 주세요': 'This session is locked — unlock it first',
  '잠긴 세션': 'Locked session',
  '같은 tmux 세션에 잠긴 세션이 있어 터미널로 열 수 없어요 — 그 세션을 풀거나 다른 tmux 세션으로 띄워 주세요': "A locked session is in the same tmux session, so it can't be opened in a terminal — unlock that session or run it in another tmux session",
  '여러 번 틀려서 잠시 막았어요': 'Too many wrong tries — blocked for a while',
  '비밀번호가 맞지 않아요': 'Wrong password',
  '비밀번호는 8자 이상, 두 번 똑같이 넣어 주세요': 'Use at least 8 characters, and enter the same password twice',
  '아직 잠금 비밀번호가 없어요': 'No lock password has been set yet',
  '[잠금] 잠금 비밀번호 틀림({n}번)': '[Lock] Wrong lock password ({n})',
  'lock 다음에 reset 을 붙여 주세요 — 잠금 비밀번호와 잠긴 세션 목록을 모두 지워요': 'Add reset after lock — it deletes the lock password and the list of locked sessions',
  '세션 잠금을 초기화했어요 — 비밀번호와 잠긴 세션 목록을 지웠어요(켜진 대시보드에도 바로)': 'Session lock reset — the password and the list of locked sessions are deleted (a running dashboard sees it right away)',
  '지울 세션 잠금이 없어요': 'There is no session lock to reset',
};
