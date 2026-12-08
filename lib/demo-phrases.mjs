// 「내 문장」 데모(lib/phrases-api.mjs): 지어낸 프로젝트별 자주 쓴 요청(입력 칸 위 「자주」 줄) — 실제 기록은 읽지 않는다. 틀의 빈칸은 { blank: 자리 종류 }
// 화면은 고른 세션의 프로젝트 하나만(byKey: 데모 세션 key → 프로젝트)
// 프로젝트 이름(root)은 데모 세션 폴더(lib/demo.mjs — /Users/me/work/project1 · project2 · 홈)와 같게
const P = (text) => ({ text }), B = (blank) => ({ blank });
const PROJ = {
  ko: {
    '~/work/project2': [
      [14, 1, 'FilterBar.tsx 테스트 돌리고, 실패하면 고치지 말고 원인만 알려 줘', [B('file'), P('테스트 돌리고, 실패하면 고치지 말고 원인만 알려 줘')]],
      [9, 0, 'PR 128 리뷰해 줘 — 보안 · 성능만, 코드 수정은 하지 말고', [P('PR'), B('number'), P('리뷰해 줘 — 보안 · 성능만, 코드 수정은 하지 말고')]],
      [7, 2, '결과 화면을 데모로 띄워 어두운 판 1280 · 390 그림 찍어 줘', [B('text'), P('을 데모로 띄워 어두운 판 1280 · 390 그림 찍어 줘')]],
    ],
    '~/work/project1': [[5, 0, '오늘 한 일 정리해서 커밋 메시지 초안으로', null]],
    '~': [
      [6, 0, '이번 주 회의록을 한 쪽으로 요약해 줘 — 결론 먼저', [B('text'), P('을 한 쪽으로 요약해 줘 — 결론 먼저')]],
      [4, 1, '내일 일정 정리해 줘', null],
    ],
  },
  en: {
    '~/work/project2': [
      [14, 1, 'Run the FilterBar.tsx tests; if they fail, explain the cause only — no fixes', [P('Run the'), B('file'), P('tests; if they fail, explain the cause only — no fixes')]],
      [9, 0, 'Review PR 128 — security and performance only, no code changes', [P('Review PR'), B('number'), P('— security and performance only, no code changes')]],
      [7, 2, 'Open the result screen in demo mode and take dark 1280 · 390 screenshots', [P('Open the'), B('text'), P('in demo mode and take dark 1280 · 390 screenshots')]],
    ],
    '~/work/project1': [[5, 0, "Summarize today's work as a draft commit message", null]],
    '~': [
      [6, 0, "Summarize this week's meeting notes on one page — conclusion first", [P('Summarize'), B('text'), P('on one page — conclusion first')]],
      [4, 1, "Sort out tomorrow's schedule", null],
    ],
  },
};
const KEY = { '~/work/project2': 'claude:demo-builder', '~/work/project1': 'claude:demo-fe', '~': 'claude:demo-lead' };
const BY_KEY = { 'claude:demo-builder': '~/work/project2', 'claude:demo-planner': '~/work/project2', 'claude:demo-fe': '~/work/project1', 'claude:demo-lead': '~', 'claude:demo-ops': '~', 'claude:demo-api': '~/work/project3' };
const group = (root, [count, reask, text, template], i) => ({ id: `gdemo-${root.length}-${i}`, kind: 'dev', count, reask, text, template, keys: [KEY[root]], lastAt: Date.now() - i * 3_600_000 });
export function demoPhrases(lang = 'ko') {
  const l = lang === 'en' ? 'en' : 'ko';
  return {
    byKey: BY_KEY,
    projects: Object.entries(PROJ[l]).map(([root, gs]) => ({
      root, groups: gs.map((g, j) => group(root, g, j)),
    })),
    saved: [],
  };
}
