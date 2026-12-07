// 여백 · 글자 크기 단계(docs/CONVENTIONS.md 「화면 디자인 규칙」): 구역 css 의 padding · margin · gap 은 --sp 토큰(또는 0 · 1~2px 글자 맞춤),
// font-size · font 의 크기는 --fs 토큰만. 남긴 값은 아래 허용 목록에 「파일 · 선택자 · 속성 · 값 · 이유」로 — 줄어들기만 한다
//   새 값이 생기면 실패 · 고쳐서 사라졌는데 목록에 남아 있어도 실패(지워 달라는 뜻) · 목록에 더하려면 사용자 확인
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DIR = new URL('../public/css/', import.meta.url);
const ALLOW = [
  // 크기를 정하는 값(여백이 아니라 높이 · 자리)
  { file: '00-base.css', sel: 'button', prop: 'padding', px: 5, why: '높이를 따로 주지 않은 단추의 높이(≈34)를 정한다' },
  { file: '00-base.css', sel: 'select', prop: 'padding', px: 5, why: '높이를 따로 주지 않은 select 의 높이' },
  { file: '00-base.css', sel: 'select', prop: 'padding', px: 28, why: '오른쪽 ▾(--chevron) 자리' },
  { file: '00-base.css', sel: '.seg', prop: 'padding', px: 3, why: '세그먼트 틀 32 ↔ 안 탭 26 한 쌍' },
  { file: '04-drawer.css', sel: '#d-model', prop: 'padding', px: 26, why: '패널 모델 select 의 ▾ 자리' },
  { file: '04-drawer.css', sel: '.code-box pre', prop: 'padding-right', px: 40, why: '코드 블록 복사 단추 자리' },
  { file: '06-dialog.css', sel: 'dialog input[list]', prop: 'padding-right', px: 28, why: '목록 있는 입력 칸의 ▾ 자리(select 와 같게)' },
  { file: '12-narrow.css', sel: '#d-model', prop: 'padding', px: 18, why: '좁은 패널 머리의 모델 select ▾ 자리' },
  // 아이콘 글리프(글이 아니라 그림처럼 쓰는 글자)
  { file: '00-base.css', sel: '.pops::after', prop: 'font-size', px: 10, why: '팝업 여는 칩 끝 ▾' },
  { file: '05-approval.css', sel: '.att img, .att .ic', prop: 'font-size', px: 10, why: '첨부 썸네일(28px) 안 파일 종류 글자' },
  { file: '07-onboarding.css', sel: '.lv', prop: 'font-size', px: 10, why: '환경 점검 16px 동그라미 안 ✓ · ! 표시' },
  { file: '11-center.css', sel: '.zoom-btns button', prop: 'font-size', px: 16, why: '확대 단추 + − 글리프' },
  { file: '11-center.css', sel: '.km text', prop: 'font', px: 9, why: '범례 18px 동그라미 안 C 표시' },
];

// 구역 파일마다 「선택자 { 선언 }」을 읽어 단계 밖 px 를 모은다(주석 · :root 의 토큰 정의는 빼고)
function offScale() {
  const found = [];
  for (const file of fs.readdirSync(DIR).filter((f) => f.endsWith('.css')).sort()) {
    const css = fs.readFileSync(new URL(file, DIR), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, rawSel, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const sel = rawSel.trim().replace(/\s+/g, ' ');
      if (sel === ':root' || sel.startsWith(':root[')) continue;
      for (const [, prop, val] of body.matchAll(/(?:^|[;\s])((?:padding|margin)(?:-[a-z-]+)?|gap|row-gap|column-gap|font-size|font)\s*:\s*([^;]+)/g)) {
        const font = prop.startsWith('font');
        for (const [, n] of val.matchAll(/(-?[\d.]+)px\b/g)) {
          if (!font && Math.abs(Number(n)) <= 2) continue; // 1~2px 글자 맞춤
          found.push(`${file} | ${sel} | ${prop} | ${Math.abs(Number(n))}`);
        }
      }
    }
  }
  return [...new Set(found)];
}

test('여백 · 글자 크기: 구역 css 는 --sp · --fs 토큰만(0 · 1~2px 여백 맞춤 · 허용 목록 빼고), 허용 목록은 줄어들기만', () => {
  const found = offScale();
  const allowed = ALLOW.map((a) => `${a.file} | ${a.sel} | ${a.prop} | ${a.px}`);
  assert.deepEqual(found.filter((x) => !allowed.includes(x)), [], '새 단계 밖 값 — --sp-1~6 · --fs-* 토큰으로(남겨야 하면 사용자 확인 뒤 허용 목록에 이유와 함께)');
  assert.deepEqual(allowed.filter((x) => !found.includes(x)), [], '허용 목록에 남은 값이 사라졌다 — 목록에서 지우기');
  for (const a of ALLOW) assert.ok(a.why, `${a.file} ${a.sel}: 이유 없음`);
});

test('토큰: --fs 는 00-base :root 한 곳에 여덟 단계, 구역 파일에서 새로 정의하지 않는다', () => {
  const base = fs.readFileSync(new URL('00-base.css', DIR), 'utf8');
  assert.deepEqual([...base.matchAll(/--fs-([\w]+):\s*(\d+)px/g)].map((m) => Number(m[2])), [10, 11, 12, 13, 14, 15, 16, 17]);
  for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.css') && n !== '00-base.css')) assert.doesNotMatch(fs.readFileSync(new URL(f, DIR), 'utf8'), /--(fs|sp)-[\w]+\s*:/, f);
});
