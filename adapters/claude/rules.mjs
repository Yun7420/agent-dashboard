// 「이 세션이 읽는 규칙」 몫: Claude Code 가 기록에 직접 남긴 목록을 읽는다(계산보다 정확 — 0단계 실측 12세션 중 계산은 7개만 맞았다, ROADMAP).
//   attachment 「instructions」  켤 때(그리고 자동 요약 뒤 다시) 읽은 파일 { path, type: User | Project | AutoMem | …, content }
//   attachment 「nested_memory」 그 뒤 하위 폴더 파일을 열면서 읽은 CLAUDE.md { path, content }
// 처음엔 끝에서부터 1MB 씩 거꾸로 마지막 instructions 줄을 찾고(최대 64MB — 실측 12세션 107ms), 그다음부터는 새로 붙은 줄만(lib/history-core.mjs).
// 내용은 들고 있지 않는다 — 글자 수만. 「읽은 뒤 바뀜」은 파일을 고친 때 > 기록 시각(읽지 않고 stat 만, lib/rules.mjs)
import fsp from 'node:fs/promises';
import { createIncremental } from '../../lib/history-core.mjs';
import { parse } from '../../lib/util.mjs';
import { noteRecordIssue } from './format.mjs';

const STEP = 1024 * 1024, BACK_MAX = 64 * 1024 * 1024;
const MARK = Buffer.from('"type":"instructions"');

// 마지막 instructions 줄의 시작 위치(없으면 끝 — 그 뒤에 붙는 줄만 본다)
async function lastMark(file, size) {
  const fh = await fsp.open(file, 'r');
  try {
    for (let end = size; end > 0 && size - end < BACK_MAX;) {
      const start = Math.max(0, end - STEP);
      const buf = Buffer.alloc(end - start + MARK.length); // 덩어리 경계에 걸린 표식도 잡게 조금 겹쳐 읽는다
      const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, size - start), start);
      const at = buf.subarray(0, bytesRead).lastIndexOf(MARK);
      if (at >= 0) {
        // 표식이 든 줄의 시작 = 표식 앞 가장 가까운 줄바꿈 다음(1MB 안에 없으면 그 앞 1MB 지점 — 그 줄은 풀리지 않고 다음 기록부터)
        const pos = start + at, from = Math.max(0, pos - STEP);
        const head = Buffer.alloc(pos - from);
        await fh.read(head, 0, head.length, from);
        const nl = head.lastIndexOf(10);
        return { offset: nl >= 0 ? from + nl + 1 : from };
      }
      end = start;
    }
    return { offset: size };
  } finally {
    await fh.close();
  }
}

const entry = (x) => ({ path: String(x.path), type: String(x.type ?? 'Nested'), chars: String(x.content ?? '').length });
const reader = createIncremental({
  name: 'rules',
  max: 200,
  start: lastMark,
  init: () => ({ files: null, nested: [], at: null }),
  onLine(st, line) {
    if (!line.includes('"attachment"')) return;
    const isMain = line.includes('"type":"instructions"'), isNested = line.includes('"type":"nested_memory"');
    if (!isMain && !isNested) return;
    const d = parse(line);
    const a = d?.attachment;
    if (!a) return;
    if (isMain && a.type === 'instructions') {
      if (!Array.isArray(a.files) || !a.files.every((x) => typeof x?.path === 'string' && typeof x?.content === 'string')) return void noteRecordIssue('instructions 기록의 files 모양이 다름');
      Object.assign(st, { files: a.files.map(entry), nested: [], at: Date.parse(d.timestamp ?? '') || null }); // 다시 읽으면(자동 요약 뒤) 열면서 읽은 것도 새로
    } else if (isNested && a.type === 'nested_memory') {
      if (typeof a.path !== 'string' || typeof a.content !== 'string') return void noteRecordIssue('nested_memory 기록의 모양이 다름');
      if (!st.nested.some((x) => x.path === a.path)) st.nested.push({ ...entry(a), type: 'Nested' });
    }
  },
});
// { files: [{ path, type, chars }] | null(기록 없음), nested: [{ path, type: 'Nested', chars }], at(그 instructions 기록 시각) }
export const readRules = (s) => reader.read(s);
