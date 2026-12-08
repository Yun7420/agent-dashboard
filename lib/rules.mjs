// 「이 세션이 읽는 규칙」: 목록 만들기. 주 출처는 도구가 기록에 남긴 목록(어댑터 rules — Claude Code 의 instructions · nested_memory),
// 기록이 아직 없는 세션만 공식 문서 규칙으로 어림(estimate). 파일 내용은 화면에 보내지 않는다 — 경로 · 종류 · 글자 수 · 토큰 어림 · 고친 날 · 읽은 뒤 바뀜만.
// 문서 규칙(https://code.claude.com/docs/en/memory.md, 2026-12-08): 관리 정책 파일 · ~/.claude/CLAUDE.md · ~/.claude/rules/*.md · 작업 폴더와 그 위의
// CLAUDE.md · CLAUDE.local.md · .claude/CLAUDE.md · .claude/rules/*.md(paths 앞머리 없는 것) · @가져오기 4단계 · AGENTS.md(CLAUDE.md 가 없을 때) · 기억 MEMORY.md(앞 200줄 · 25KB)
// 위로 어디까지 올라가는지는 문서에 없다 — 어림은 홈 폴더(홈 밖이면 맨 위)에서 멈춘다
import fs from 'node:fs';
import path from 'node:path';

const MANAGED = { darwin: '/Library/Application Support/ClaudeCode/CLAUDE.md', linux: '/etc/claude-code/CLAUDE.md' };
export const managedPath = (platform = process.platform) => MANAGED[platform] ?? null;
const isFile = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const IMPORT = /(?:^|\s)@((?:~\/|\/|\.{1,2}\/)?[\w.\-/]+\.[\w]+)/g; // 확장자가 있는 경로만(「@yun7420/패키지」 같은 이름에 속지 않게)

// 기록이 없는 세션의 어림 목록 [{ path, type }] — 종류 이름은 기록과 같게(User · Project · AutoMem · Managed)
export function estimateRules(cwd, { home, claudeDir, platform = process.platform }) {
  const out = new Map();
  const add = (p, type) => { if (p && isFile(p) && !out.has(p)) { out.set(p, type); imports(p, 1); } };
  // @가져오기: 코드 블록 · 코드 글자 안은 빼고, 가져온 파일 기준 상대 경로, 4단계까지
  const imports = (file, depth) => {
    if (depth > 4) return;
    const text = read(file).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    for (const m of text.matchAll(IMPORT)) {
      const p = m[1].startsWith('~/') ? path.join(home, m[1].slice(2)) : path.resolve(path.dirname(file), m[1]);
      if (isFile(p) && !out.has(p)) { out.set(p, 'Project'); imports(p, depth + 1); }
    }
  };
  const rulesIn = (dir, type) => {
    let names = [];
    try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort(); } catch { return; }
    for (const f of names) if (!/^---[\s\S]*?\npaths\s*:/m.test(read(path.join(dir, f)).slice(0, 4000))) add(path.join(dir, f), type); // paths 가 있으면 맞는 파일을 열 때만
  };
  add(managedPath(platform), 'Managed');
  const userFile = path.join(claudeDir, 'CLAUDE.md');
  add(userFile, 'User');
  rulesIn(path.join(claudeDir, 'rules'), 'User');
  const top = cwd.startsWith(home + path.sep) || cwd === home ? home : path.parse(cwd).root;
  const dirs = [];
  for (let d = path.resolve(cwd); ; d = path.dirname(d)) { dirs.unshift(d); if (d === top || d === path.dirname(d)) break; }
  let found = false;
  for (const d of dirs) {
    // 홈 폴더의 .claude/CLAUDE.md 는 곧 나 파일 — 「프로젝트 CLAUDE.md 있음」으로 세지 않는다(AGENTS.md 를 가리면 안 됨)
    for (const f of ['CLAUDE.md', 'CLAUDE.local.md', path.join('.claude', 'CLAUDE.md')]) { const p = path.join(d, f); if (p !== userFile && isFile(p)) { found = true; add(p, 'Project'); } }
    rulesIn(path.join(d, '.claude', 'rules'), 'Project');
  }
  if (!found) for (const d of dirs) add(path.join(d, 'AGENTS.md'), 'Project');
  add(path.join(claudeDir, 'projects', path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-'), 'memory', 'MEMORY.md'), 'AutoMem');
  return [...out].map(([p, type]) => ({ path: p, type, chars: read(p).length }));
}

// 화면에 줄 항목: 디스크에서 고친 날 · 없어짐 · 읽은 뒤 바뀜(파일을 고친 때 > 기록 시각). 토큰은 글자 수 ÷ 3 어림(한 · 영 섞인 글 기준 — 정확한 값은 /context)
const KIND = { User: 'user', Project: 'project', AutoMem: 'memory', Managed: 'managed', Local: 'project', Nested: 'nested' };
export function ruleItems({ files, nested = [], at = null }, { now = Date.now() } = {}) {
  return [...files.map((f) => ({ ...f, when: 'start' })), ...nested.map((f) => ({ ...f, when: 'opened' }))].map((f, i) => {
    const st = fs.statSync(f.path, { throwIfNoEntry: false });
    return {
      i, path: f.path, kind: KIND[f.type] ?? 'project', when: f.when, chars: f.chars, tokens: Math.round(f.chars / 3),
      ageDays: st ? Math.floor((now - st.mtimeMs) / 864e5) : null, missing: !st, changed: Boolean(st && at && st.mtimeMs > at),
    };
  });
}
