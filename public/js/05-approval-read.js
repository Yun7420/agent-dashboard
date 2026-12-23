// 승인 창의 터미널 화면 읽기: 화면 글자 → 번호 선택지 · 이전/다음 질문 · 글 칸(그리기는 05-approval.js)
// 순수 판정(test/approval-ui.test.mjs): 터미널 화면 글자 → 단추로 만들 번호 선택지 · 여러 질문 창의 이전/다음.
// 서버의 lib/dialog.mjs dialogOptions 와 같은 규칙(같은 화면 예시로 시험 — 서버는 승인 직전에 화면을 다시 읽어 번호 · 글자를 맞춰 본다):
//   선택지는 화면 맨 아래 선택창 안에서만(여러 질문 창이면 "← … →" 줄 아래, 아니면 마지막 40줄),
//   커서(❯ › >) 줄을 기준으로 번호가 1씩 이어지는 묶음만 — 승인 창 속 명령 본문의 가짜 「1. No」 줄은 빠진다(점검 B1).
//   줄 끝 상자 테두리(│) 떼기 · 고른 답(✔)은 화면 쪽만.
//   질문 창(Claude Code 2.1.311 실측, test/fixtures/ask): 「[ ]」 · 「[✔]」 = 여러 개 고르기(숫자는 고르기만 — 넘어가기는 →),
//   「Type something」 · 「Chat about this」(그 바로 앞 번호 포함) = 글을 치는 칸이라 단추로 두지 않는다(누르면 숫자가 그 칸에 쳐져 안 넘어갔다)
//   2.1.356 부터(test/fixtures/dialog-2.1.356): 탭 줄 「Ask  Fruit ✔   Color   Submit」 · 질문 창의 마지막 선택지가 글 칸 · 번호 없는 창(폴더 신뢰 확인)
const TAB_LINE = /^[\s│]*(←.*(Submit|→)|Ask {2,}\S.* {2,}Submit)[\s│]*$/; // 줄 앞뒤 테두리 │ 허용(lib/dialog.mjs 와 같게)
const OPTION_LINE = /^[\s│|]*(❯|›|>)?\s*([1-9])\.\s+(.+?)[\s│|]*$/;
// 번호 없는 선택창(서버 plainOptions 와 같게): 맨 끝이 안내 문구이고, 커서(❯) 줄과 글자 시작 칸이 같은 위아래 줄만. 번호는 위에서부터 센 차례
function plainChoices(lines) {
  const ls = lines.filter((l) => l.trim()).slice(-10);
  if (!/(^|·)\s*esc to cancel[\s│]*$/i.test(ls.slice(-2).join(' '))) return [];
  const at = ls.findLastIndex((l) => /^[\s│]*❯\s+\S/.test(l));
  if (at < 0) return [];
  const col = ls[at].match(/^[\s│]*❯\s+/)[0].length;
  const same = (l) => l !== undefined && /^[\s│]*$/.test(l.slice(0, col)) && /[^\s│]/.test(l[col] ?? '');
  let a = at, b = at;
  while (same(ls[a - 1])) a--;
  while (same(ls[b + 1])) b++;
  return a === b || b - a > 8 ? [] : ls.slice(a, b + 1).map((l, i) => ({ n: String(i + 1), label: l.slice(col).replace(/[\s│]+$/, ''), picked: false, box: false, cursor: a + i === at }));
}
function approvalChoices(text, focus = '') {
  const lines = String(text ?? '').split('\n').map((l) => l.slice(0, 500)); // 아주 긴 줄은 앞만 — 선택지 정규식이 오래 걸리지 않게(점검 B7)
  const tabIdx = lines.map((l) => TAB_LINE.test(l)).lastIndexOf(true);
  const entries = [];
  const area = tabIdx >= 0 ? lines.slice(tabIdx + 1) : lines.slice(-40);
  for (const [i, line] of area.entries()) {
    const m = line.match(OPTION_LINE);
    if (!m) continue;
    // 미리보기 상자가 옆에 붙은 질문 창: 선택지 뒤의 상자 테두리(│ ┌ └ …)는 떼어 낸다
    const raw = m[3].replace(/\s{2,}[│┌└├].*$/, '').trim();
    entries.push({ n: m[2], raw, cursor: Boolean(m[1]), feedback: /with this feedback[\s│]*$/.test(area[i + 1] ?? '') });
  }
  const BOX = /^\[([ ✔])\]\s+/;
  // 커서 줄(없으면 맨 아래 줄)에서 앞뒤로 번호가 1씩 이어지는 데까지(서버 cursorRun 과 같게)
  let a = entries.findLastIndex((x) => x.cursor);
  if (a < 0) a = entries.length - 1;
  let b = a;
  while (a > 0 && Number(entries[a - 1].n) === Number(entries[a].n) - 1) a--;
  while (b >= 0 && b < entries.length - 1 && Number(entries[b + 1].n) === Number(entries[b].n) + 1) b++;
  let all = (a < 0 ? [] : entries.slice(a, b + 1)).map(({ n, raw, cursor, feedback }) => {
    const box = raw.match(BOX);
    const label = raw.replace(BOX, '').replace(/\s*✔\s*$/, '');
    return { n, label, picked: box ? box[1] === '✔' : /✔\s*$/.test(raw), box: Boolean(box), cursor, feedback };
  });
  const plain = all.some((o) => o.cursor) ? [] : plainChoices(lines);
  if (plain.length) all = plain;
  const head = lines.slice(lines.findLastIndex((l) => /^\s*─{10,}/.test(l)) + 1).find((l) => l.trim()) ?? '';
  const ask = !plain.length && all[0]?.label !== 'Submit answers' && /^[\s│]*Ask( ·| {2})/.test(head);
  const chat = all.find((o) => o.label === 'Chat about this');
  for (const o of all) o.free = /^(Type something( else)?\.?|Chat about this|Tell Claude what to change)$/.test(o.label) || Boolean(o.feedback || (chat && Number(o.n) === Number(chat.n) - 1) || (ask && o === all.at(-1)));
  const options = all.filter((o) => !o.free).map(({ n, label, picked, box }) => ({ n, label, picked, box }));
  const multi = all.some((o) => o.box);
  const typing = all.some((o) => o.cursor && o.free); // 커서가 글 칸에 있다 — 숫자가 그 칸에 쳐진다
  const adv = lines.slice(-40).map((l) => /^[\s│]*(❯)?\s{2,}(Submit|Next)[\s│]*$/.exec(l)).filter(Boolean).at(-1);
  const advance = adv?.[2].toLowerCase() ?? null;
  // 질문이 여러 개인 선택창: 맨 위 "←  ☒ 질문1  ☐ 질문2 … ✔ Submit  →" 줄이 보이면 이전/다음 질문으로 오갈 수 있게
  const tabLine = lines.find((l) => TAB_LINE.test(l));
  let tabs = null;
  if (tabLine) {
    // 2.1.356: 답한 질문은 이름 뒤에 ✔, 안 한 질문은 표시 없음
    const steps = (/←/.test(tabLine) ? [...tabLine.matchAll(/([☐☒✔])\s+([^☐☒✔→]+?)(?=\s{2,}|\s*→|$)/g)].map((m) => ({ done: m[1] !== '☐', label: m[2].trim() }))
      : tabLine.replace(/[\s│]+$/, '').split(/\s{2,}/).filter((x) => x && x.trim() !== 'Ask').map((x) => ({ done: /✔$/.test(x), label: x.replace(/\s*✔$/, '') }))).filter((st) => st.label !== 'Submit');
    const cur = steps.findIndex((st) => st.label === focus);
    // 다음: 답한 질문(여러 개 고르기는 고르지 않아도) → 다음 질문, 마지막이면 제출 화면(「✔ Submit」 칸)으로 — 예전엔 마지막에서 막혀 제출로 못 갔다
    const toSubmit = /Submit/.test(tabLine);
    tabs = { steps, cur, canNext: cur >= 0 && (steps[cur].done || multi) && (cur < steps.length - 1 || toSubmit), canPrev: cur > 0 || (cur < 0 && focus === 'Submit') };
  }
  return { options, tabs, multi, advance, onAdvance: Boolean(adv?.[1]), typing, free: all.some((o) => o.free) };
}
