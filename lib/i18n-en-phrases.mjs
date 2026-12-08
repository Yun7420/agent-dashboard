// 서버 문구의 영어 판 중 「내 문장」(lib/phrases-api.mjs) · 「읽는 규칙」(lib/rules-api.mjs · adapters/claude/rules.mjs) 몫 — lib/i18n-en.mjs 의 EN 에 그대로 합쳐진다
export const EN_PHRASES = {
  '내 문장을 계산하지 못했어요': "Couldn't build My phrases",
  '문장이 너무 길어요': 'Phrase too long',
  '저장한 문장이 너무 많아요 — 안 쓰는 것을 지워 주세요': 'Too many saved phrases — delete ones you no longer use',
  '그 문장을 찾지 못했어요': "Couldn't find that phrase",
  '목록에 없는 세션이에요': 'That session is not in the list',
  '읽는 규칙을 읽지 못했어요': "Couldn't read this session's rules",
  '열 수 없는 파일이에요': "That file can't be opened",
  '파일을 열지 못했어요': "Couldn't open the file",
  'instructions 기록의 files 모양이 다름': 'The files of an instructions record have an unexpected shape',
  'nested_memory 기록의 모양이 다름': 'A nested_memory record has an unexpected shape',
};
