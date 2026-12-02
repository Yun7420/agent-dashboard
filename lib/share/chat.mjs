// 대시보드 보기 공유의 「함께 보기」 — 채팅: 위치와 상관없이 늘 전달되는 짧은 글. 공유 서버 메모리의 최근 50개만(저장 안 함 · 공유를 끄면 사라짐).
// 표시 전용 — 글은 Claude · tmux · 명령 · 기록에 절대 닿지 않는다(이 모듈은 가림(redact) 하나만 부른다 — 시험이 import 를 막음).
// 글 규칙: NFC · 제어 문자와 양방향 제어 문자 빼기 · 앞뒤 공백 정리 · 120자 · 가림 통과. 빈도: 한 사람 3초에 1개 · 10분에 40개, 전체 10분 400개.
// 화면은 글자로만 넣는다(textContent — 마크다운 · 링크 자동 변환 없음)
import { redact } from './redact.mjs';

export const CHAT_LIMITS = { max: 120, keep: 50, gapMs: 3_000, perTenMin: 40, allTenMin: 400, body: 512, bodyMs: 1_000 };
// 제어 문자(줄바꿈 포함) · 양방향 제어(글 방향을 뒤집어 다른 글처럼 보이게 하는 것) · 폭 없는 문자
const STRIP = /[\p{Cc}​-‏‪-‮⁠-⁩﻿؜]/gu;

// 글 정리: 꼴이 틀리거나 비었거나 길면 null
export function cleanText(raw, names = []) {
  if (typeof raw !== 'string') return null;
  const t = raw.normalize('NFC').replace(STRIP, ' ').replace(/\s+/g, ' ').trim();
  if (!t || [...t].length > CHAT_LIMITS.max) return null;
  return redact(t, names);
}

/**
 * names  가릴 낱말(이 Mac 사용자 · 호스트 이름 — 본체가 넘김)
 * 돌려줌 { on(), set(on), add(key, who, raw) → { n } | { bad } | { busy }, since(n), clear() }
 *   who: 'owner' | { name } | { anon } — 서버가 정한 이름표(보내는 쪽 글이 아님)
 */
export function createChat({ names = [], now = Date.now, limits = CHAT_LIMITS } = {}) {
  let isOn = true, seq = 0;
  const list = []; // 최근 글 { n, who, text, at }
  const sent = new Map(); // 보낸 사람 key → 보낸 시각들(10분 안)
  const all = [];
  function add(key, who, raw) {
    const text = cleanText(raw, names);
    if (!text) return { bad: true };
    const t = now();
    const mine = (sent.get(key) ?? []).filter((x) => t - x < 600_000);
    while (all.length && t - all[0] >= 600_000) all.shift();
    if ((mine.length && t - mine.at(-1) < limits.gapMs) || mine.length >= limits.perTenMin || all.length >= limits.allTenMin) return { busy: true };
    mine.push(t);
    sent.set(key, mine);
    if (sent.size > 500) sent.delete(sent.keys().next().value);
    all.push(t);
    list.push({ n: ++seq, who, text, at: t });
    if (list.length > limits.keep) list.shift();
    return { n: seq };
  }
  // since: 0 이상 정수 — 그 뒤 글만(그 밖이면 처음부터)
  const since = (n) => { const k = Number.isInteger(n) && n >= 0 ? n : 0; return list.filter((m) => m.n > k); };
  return { on: () => isOn, set: (v) => { isOn = Boolean(v); }, add, since, clear: () => { list.length = 0; sent.clear(); all.length = 0; } };
}
