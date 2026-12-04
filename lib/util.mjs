// 어댑터가 같이 쓰는 기록 읽기 도구: 파일 끝(readTailLines) · 조건에 맞는 첫 줄(findHeadLine) · JSONL 한 줄씩(readJsonLines · parse) · 답변 이어 붙이기(joinReply).
// 기록 파일은 수백 MB 가 될 수 있어 전체를 한 번에 읽지 않는다
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import readline from 'node:readline';

export async function readTailLines(file, bytes = 256 * 1024) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift(); // 잘린 첫 줄 버림
    return lines;
  } finally {
    await fh.close();
  }
}

// 앞에서부터 덩어리로 이어 읽다 pick(줄) 이 값을 주는 첫 줄에서 멈춘다. 한 줄이 덩어리보다 길어도 이어 붙여 본다
// (Claude 기록 맨 앞의 file-history-snapshot 한 줄이 600KB 를 넘어 첫 cwd 가 앞 256KB 밖에 있던 일).
// limit 까지 못 찾으면 capped: true(파일이 그보다 큼 — 다시 읽어도 같음), 파일 끝이면 false(아직 자라는 중일 수 있음)
export async function findHeadLine(file, pick, { chunk = 256 * 1024, limit = 8 * 1024 * 1024 } = {}) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(chunk);
    let rest = Buffer.alloc(0), pos = 0;
    while (pos < limit) {
      const { bytesRead } = await fh.read(buf, 0, Math.min(chunk, limit - pos), pos);
      if (!bytesRead) {
        const v = rest.length ? pick(rest.toString('utf8')) : null; // 끝 줄바꿈이 없는 마지막 줄
        return { value: v ?? null, capped: false };
      }
      pos += bytesRead;
      let data = Buffer.concat([rest, buf.subarray(0, bytesRead)]);
      for (let nl; (nl = data.indexOf(10)) !== -1; data = data.subarray(nl + 1)) {
        const v = pick(data.subarray(0, nl).toString('utf8'));
        if (v != null) return { value: v, capped: false };
      }
      rest = Buffer.from(data); // buf 는 다음 덩어리에 다시 쓰니 남은 조각은 복사해 둔다
    }
    return { value: null, capped: true };
  } finally {
    await fh.close();
  }
}

// items 를 fn 으로 동시에 처리하되 한 번에 limit 개까지(파일 수천 개를 한꺼번에 열지 않게), 결과는 items 순서 그대로
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// 큰 기록 파일을 한 줄씩 훑는다. filter 문자열이 하나도 없는 줄은 JSON 파싱을 건너뛴다.
export async function* readJsonLines(file, filters = []) {
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) {
    if (filters.length && !filters.some((f) => line.includes(f))) continue;
    const d = parse(line);
    if (d) yield d;
  }
}

export function parse(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export async function statOrNull(file) {
  return fsp.stat(file).catch(() => null);
}

export async function readJsonOrNull(file) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

// 한 턴의 답변은 도구 호출 사이사이에 글이 여러 덩어리로 나뉜다(Claude 의 text 블록 · Codex 의 commentary/final_answer).
// 마지막 덩어리만 남기면 앞의 설명이 사라지므로 이어 붙인다(너무 길면 앞쪽을 남긴다). 어댑터들이 같이 쓴다
export const joinReply = (prev, text, max = 20000) => clip(prev ? `${prev}\n\n${text.trim()}` : text.trim(), max);

export const clip = (s, n = 160) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}…` : t; }; // 글자가 아닌 값(숫자 등)도 글자로
