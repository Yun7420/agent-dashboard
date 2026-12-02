// 서버 문구의 영어 판 중 실시간 읽기 공유(lib/share-api.mjs · share-tunnel.mjs · 환경 점검 「실시간 공유」 줄) 몫.
// lib/i18n-en.mjs 가 300줄에 가까워 구역별로 나눴다 — i18n-en.mjs 의 EN 에 그대로 합쳐진다
export const EN_SHARE = {
  // 환경 점검
  '실시간 공유': 'Live sharing',
  'cloudflared {v} — 세션을 읽기 전용 링크로 공유할 수 있어요(공유할 때만 바깥 연결)': 'cloudflared {v} — you can share a session as a read-only link (outside connection only while sharing)',
  'cloudflared 없음 — 쓰려면 brew install cloudflared (안 쓰면 바깥 연결 없음 그대로)': 'cloudflared not found — to use it: brew install cloudflared (nothing connects out if you don\'t)',
  'cloudflared 는 있지만 실행되지 않아요(다시 설치 필요)': "cloudflared is installed but doesn't run (reinstall needed)",
  // 켜기 · 끄기 응답
  '목록에 없는 세션이에요': 'That session is not in the list',
  '공유 방식을 골라 주세요': 'Choose how to share',
  '공유 시간은 15분 · 1시간 · 4시간 중 하나예요': 'Share time must be 15 minutes, 1 hour or 4 hours',
  'cloudflared 가 없어요 — brew install cloudflared 로 설치해 주세요': 'cloudflared is missing — install it with brew install cloudflared',
  '공유 링크를 만들지 못했어요 — 인터넷 연결을 확인하고 다시 해 주세요': "Couldn't create the share link — check the internet connection and try again",
  '공유를 켜는 중이에요': 'A share is starting',
  '이미 다른 공유가 켜져 있어요': 'Another share is already on',
  '이메일 목록 형식이 잘못됐어요': 'Malformed email list',
  '초대할 이메일을 하나 이상 적어 주세요': 'Enter at least one email to invite',
  '이메일은 {n}개까지예요': 'Up to {n} emails',
  '이메일 꼴이 아니에요: {e}': 'Not an email address: {e}',
  // 터미널 로그
  '[공유] 켰어요 — {how} · {m}분': '[Share] On — {how} · {m} min',
  '[공유] 껐어요 — {why}': '[Share] Off — {why}',
  '[공유] 켜지 못했어요:': "[Share] Couldn't start:",
  '[공유] 켜는 중에 꺼서 정리했어요': '[Share] Stopped while starting — cleaned up',
  '켜는 중에 공유를 껐어요': 'Sharing was turned off while it was starting',
  '초대 {n}명': 'invite {n}',
  '게시': 'public',
  '끄기': 'turned off',
  '만료': 'expired',
  '터널이 끝남': 'tunnel ended',
  '공유 서버 오류': 'share server error',
  '새 공유': 'new share',
  '터널 주소가 {s}초 안에 나오지 않았어요': 'The tunnel address did not appear within {s}s',
  'cloudflared 가 끝났어요(코드 {code}) {tail}': 'cloudflared exited (code {code}) {tail}',
  'cloudflared 가 끝났어요(코드 {code})': 'cloudflared exited (code {code})',
  '지난번 공유 터널이 남아 있어 껐어요 [{pid}]': 'Stopped a share tunnel left over from last time [{pid}]',
};
