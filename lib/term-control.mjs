// 터미널 창(시험)의 tmux 연결 하나: `tmux -C`(control mode)로 세션에 붙어 창 하나의 출력을 그대로 받아 보는 사람들에게 나눠 준다.
// 창(pane)이 아니라 세션 번호($N)로 붙는다 — 창으로 붙으면 사용자가 보던 tmux 창이 바뀐다. 그 세션에 다른 터미널이 붙어 있으면 그쪽 크기를 따른다(ignore-size · 아래 fit).
// 끝낼 때는 우리 연결만 닫는다(stdin 끝 → tmux 가 스스로 끝남). 세션 · 창은 절대 끄지 않는다. 화면 글 · 입력은 로그에 남기지 않는다.
import { spawn } from 'node:child_process';
import { splitTarget, tm, inLine } from './tmux.mjs';

const HISTORY = 2000; // 처음 열 때 같이 보내는 지난 줄
const KEY_BYTES = 1000; // send-keys -H 한 줄에 싣는 바이트
const READY_MS = 2000; // 붙었다는 답이 이만큼 없으면 그만둔다
const KILL_MS = 2000; // stdin 을 닫아도 안 끝나면 우리가 띄운 그 프로세스만 끈다
const NAME_MAX = 1024; // 창 이름이 이보다 길면 끝 표시가 빠진 것으로 본다
const FIELDS = ['pane_width', 'pane_height', 'cursor_x', 'cursor_y', 'alternate_on', 'scroll_region_upper', 'scroll_region_lower', 'cursor_flag', 'wrap_flag', 'insert_flag',
  'origin_flag', 'keypad_cursor_flag', 'keypad_flag', 'mouse_standard_flag', 'mouse_button_flag', 'mouse_all_flag', 'mouse_sgr_flag'];

// tmux 는 32 보다 작은 바이트와 \ 를 \ooo(8진수)로 바꿔 보낸다. latin1 글자 하나 = 바이트 하나
export const unescape = (s) => Buffer.from(s.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))), 'latin1');

/**
 * 창 이름 바꾸기(ESC k 이름 ESC \)만 걷어낸다 — tmux 안의 zsh 꾸밈(oh-my-zsh)이 명령마다 내보내는데 xterm.js 는 이 꼴을 몰라 이름을 글자로 찍는다.
 * 조각나 와도 되게 어디까지 봤는지 이어 간다. 끝 표시가 없으면 줄바꿈 · NAME_MAX 에서 그만둬 뒤의 글을 삼키지 않는다
 */
export function dropNames() {
  let at = 0, size = 0; // 0 글 · 1 ESC 다음 · 2 이름 안 · 3 이름 안의 ESC 다음
  return (buf) => {
    if (!at && buf.at(-1) !== 0x1b && !buf.includes('\x1bk')) return buf;
    const out = [];
    for (const b of buf) {
      if (at === 2) {
        size += 1;
        if (b === 0x1b) at = 3;
        else if (b === 0x18 || b === 0x1a) at = 0; // 취소(CAN · SUB) — tmux 도 여기서 끝낸다
        else if (b === 0x0a || b === 0x0d || (size > NAME_MAX && (b & 0xc0) !== 0x80)) { at = 0; out.push(b); } // 한글 가운데에서는 끊지 않는다
      } else if (at === 3 && b === 0x5c) at = 0;
      else if (at && b === 0x6b) { at = 2; size = 0; }
      else {
        if (at) out.push(0x1b); // 들고 있던 ESC 는 다른 신호의 것이었다
        at = b === 0x1b ? 1 : 0;
        if (!at) out.push(b);
      }
    }
    return Buffer.from(out);
  };
}

/** control mode 글을 줄 단위로 읽는다. on.output(창, Buffer) · on.block(줄들, 오류인가) · on.event(이름, 나머지). 우리 명령의 답(flags 1)만 block 으로 */
export function createParser(on) {
  let rest = '', open = null;
  return (chunk) => {
    const lines = (rest + chunk.toString('latin1')).split('\n');
    rest = lines.pop();
    for (const l of lines) {
      if (open) {
        // 답 안의 글이 %end 처럼 생겨도 같은 번호가 아니면 글이다
        if (l !== `%end ${open.id}` && l !== `%error ${open.id}`) { open.lines.push(l); continue; }
        const { mine, lines: got } = open;
        open = null;
        if (mine) on.block(got, l.startsWith('%error'));
        continue;
      }
      const [name, ...r] = l.split(' ');
      if (name === '%begin') open = { id: r.join(' '), mine: r[2] === '1', lines: [] };
      else if (name === '%output') on.output(r[0], unescape(l.slice(name.length + r[0].length + 2)));
      else if (name.startsWith('%')) on.event(name, r);
    }
  };
}

// 지금 켜진 색 · 모양만 자리마다 하나씩 남긴다(그대로 이어 붙이면 줄마다 길어져 지난 줄이 많은 세션은 첫 화면이 수 MB 가 된다)
const PEN_OFF = { 22: [1, 2], 23: [3], 24: [4], 25: [5], 27: [7], 28: [8], 29: [9], 39: ['fg'], 49: ['bg'], 55: [53], 59: ['ul'] };
const PEN_LONG = { 38: 'fg', 48: 'bg', 58: 'ul' };
function penTake(pen, codes) {
  // 38;5;n · 38;2;r;g;b 는 한 덩어리로(: 로 이은 꼴은 이미 한 덩어리)
  for (const [c] of codes.matchAll(/[345]8;5;\d+|[345]8;2;\d+;\d+;\d+|[\d:]+|^$/g)) {
    const n = parseInt(c, 10) || 0;
    if (!n || c === '4:0') { if (n) pen.delete(4); else pen.clear(); }
    else if (PEN_OFF[n]) for (const k of PEN_OFF[n]) pen.delete(k);
    else pen.set(PEN_LONG[n] ?? ((n >= 30 && n < 38) || (n >= 90 && n < 98) ? 'fg' : (n >= 40 && n < 48) || (n >= 100 && n < 108) ? 'bg' : n), c);
  }
}

/** 답 세 덩어리(상태 · 화면 · 덜 끝난 제어 문자)로 xterm 을 지금과 같은 상태로 만드는 글을 짓는다 → { cols, rows, alt, data } */
export function snapshot([info, screen, pending], names = dropNames()) {
  const f = Object.fromEntries(info[0].split(' ').map((v, i) => [FIELDS[i], Number(v)]));
  // capture-pane -e 는 색을 앞 줄에서 이어 쓴다. 그대로 줄을 넘기면 새 줄이 배경색으로 칠해져서, 줄 끝에서 끄고 다음 줄 앞에서 다시 켠다
  const pen = new Map();
  const lines = screen.map((l) => {
    const out = `${pen.size ? `\x1b[${[...pen.values()].join(';')}m` : ''}${l}\x1b[0m`;
    for (const [, codes] of l.matchAll(/\x1b\[([\d;:]*)m/g)) penTake(pen, codes);
    return out;
  });
  const top = f.alternate_on ? lines.splice(-f.pane_height) : [];
  const at = `\x1b[${f.cursor_y + 1 - (f.origin_flag ? f.scroll_region_upper : 0)};${f.cursor_x + 1}H`;
  const mode = (n, on) => `\x1b[?${n}${on ? 'h' : 'l'}`;
  const data = [
    '\x1b)0', lines.join('\r\n'), f.alternate_on ? `${mode(1049, 1)}\x1b[H${top.join('\r\n')}` : '', // )0: 선 그리기 글자(SO · SI)
    `\x1b[${f.scroll_region_upper + 1};${f.scroll_region_lower + 1}r`, mode(6, f.origin_flag), at, mode(7, f.wrap_flag), `\x1b[4${f.insert_flag ? 'h' : 'l'}`,
    mode(25, f.cursor_flag), mode(1, f.keypad_cursor_flag), f.keypad_flag ? '\x1b=' : '\x1b>',
    f.mouse_standard_flag ? mode(1000, 1) : '', f.mouse_button_flag ? mode(1002, 1) : '', f.mouse_all_flag ? mode(1003, 1) : '', f.mouse_sgr_flag ? mode(1006, 1) : '',
  ].join('');
  return { cols: f.pane_width, rows: f.pane_height, alt: Boolean(f.alternate_on), data: Buffer.concat([Buffer.from(data, 'latin1'), names(unescape(pending.join('\n')))]) };
}

/**
 * target: 세션 목록의 tmux 대상(lib/tmux.mjs — 화면이 보낸 값이 아님). onEnd(): 연결이 끝남(세션 끝 · 창 닫힘 · 우리가 닫음) — 한 번만
 * 다 붙은 뒤에 돌려줌 { add(send) → 빼기, keys(글), settle(), size(cols, rows) → 바뀌면, close() → 프로세스가 끝나면 } — 부르는 쪽이 줄(inLine)을 세운다. send 는 { t: 'snap' | 'out', … } 를 받는다
 */
export async function openControl({ target, onEnd = () => {}, env = process.env }) {
  const { pre, pane } = splitTarget(target);
  if (!/^%\d+$/.test(pane)) throw new Error('tmux 창 번호가 아니에요');
  const { stdout } = await tm(target, (t) => ['display-message', '-p', '-t', t, '#{session_id} #{window_id} #{window_panes} #{window_width} #{window_height} #{destroy-unattached} #{exit-unattached}']);
  const [session, win, panes, width, height, destroy, exitUn] = stdout.trim().split(' ');
  // 아무도 안 붙으면 세션(서버)을 없애는 설정이면 우리가 나갈 때 세션이 꺼진다 → 붙지 않는다
  if (destroy !== 'off' || exitUn !== '0') throw Object.assign(new Error('unattached'), { refuse: true });

  const childEnv = { ...env };
  delete childEnv.TMUX; // tmux 안에서 켠 서버면 「겹쳐 붙기」로 거절된다
  delete childEnv.TMUX_PANE;
  // -u: 자동 실행(launchd)은 LANG 이 없어 한글이 _ 로 나온다. -E: 세션의 환경 변수를 우리 것으로 바꾸지 않게
  const child = spawn('tmux', [...pre, '-u', '-C', 'attach-session', '-E', '-f', 'ignore-size', '-t', session], { env: childEnv, stdio: ['pipe', 'pipe', 'ignore'] });
  const viewers = new Set();
  const waiting = []; // 보낸 명령 차례대로 { left, got, done }
  let out = [], alt = false, dead = false, sized = '', real = true, asking = false, snapping = false, again = false, names = dropNames(), layout = ''; // layout: 보는 모두에게 마지막으로 보낸 화면의 창 배치
  const gone = new Promise((r) => { child.on('close', r); child.on('error', r); });

  const cmd = (line, blocks, done = () => {}) => {
    if (dead) return done(null);
    waiting.push({ left: blocks, got: [], done });
    child.stdin.write(`${line}\n`);
  };
  const flush = () => {
    if (!out.length) return;
    const msg = { t: 'out', d: Buffer.concat(out).toString('base64') };
    out = [];
    for (const v of viewers) v(msg);
  };
  // 세 명령을 한 줄로: tmux 가 그 사이에 다른 출력을 끼우지 않아, 화면과 그 뒤 출력이 겹치거나 비지 않는다(그래서 done 도 바로 부른다)
  const snap = (done) => cmd(`display-message -p -t ${pane} "${FIELDS.map((f) => `#{${f}}`).join(' ')} #{window_layout} #{window_visible_layout}" ; capture-pane -p -e -S -${HISTORY} -t ${pane} ; capture-pane -p -P -C -t ${pane}`, 3, (got) => {
    if (!got) return finish(); // 창이 없어졌다
    flush();
    const { data, ...s } = snapshot(got, names = dropNames()); // 이름 도중에 찍힌 화면이면 그 뒤 출력에서 이어서 걷어낸다
    alt = s.alt;
    done({ t: 'snap', cols: s.cols, rows: s.rows, d: data.toString('base64') }, got[0][0].split(' ').slice(FIELDS.length).join(' '));
  });
  // 크기 · 화면 종류가 바뀌면 모두에게 새 화면을. 잇달아 바뀌면 마지막 것만
  const resnap = () => {
    if (!viewers.size) return; // 보는 사람이 붙을 때 새 화면을 받는다
    if (snapping) { again = true; return; }
    snapping = true;
    snap((msg, now) => { layout = now; for (const v of viewers) v(msg); snapping = false; if (again) { again = false; resnap(); } });
  };
  function finish() {
    if (dead) return;
    dead = true;
    flush();
    for (const w of waiting.splice(0)) w.done(null);
    child.stdin.end();
    const t = setTimeout(() => child.kill('SIGTERM'), KILL_MS);
    gone.then(() => clearTimeout(t));
    onEnd();
  }

  // tmux 는 표시(ignore-size) 없는 연결이 서버 어디든 하나 있으면 표시 있는 연결의 크기를 모두 버린다(세션을 가리지 않는다)
  // → 내 세션(묶인 세션 포함)을 남이 보고 있을 때만 표시를 둔다. 답을 모르면 둔다
  // 표시 있는 control 연결(다른 대시보드)은 목록에서 나보다 앞일 때만 남으로 센다 — 차례가 없으면 둘이 같이 뗐다 붙였다 한다
  const fit = (force = true) => new Promise((r) => cmd('list-clients -F "#{client_pid} #{client_flags} #{session_id} #{session_group}"', 1, (got) => {
    const all = (got?.[0] ?? []).map((l) => l.split(' ')), at = all.findIndex(([pid]) => Number(pid) === child.pid);
    const now = at < 0 || all.some(([, flags, id, group], i) => i !== at && (id === session || (group && group === all[at][3]))
      && (!flags.includes('ignore-size') || (i < at && flags.includes('control-mode'))));
    if (!force && now === real) return r();
    real = now;
    cmd(`refresh-client -f ${real ? '' : '!'}ignore-size ; refresh-client -C ${sized}`, 2, r);
  }));
  const parse = createParser({
    output(p, raw) {
      if (p !== pane) return;
      const buf = names(raw);
      if (buf.length) out.push(buf);
      if (alt && /\x1b\[\?(1049|1047|47)l/.test(buf.toString('latin1'))) resnap(); // 전체 화면 앱이 끝나면 그 아래 원래 화면을 tmux 에게 다시 묻는다
    },
    block(lines, bad) {
      const w = waiting[0];
      if (!w) return;
      w.got.push(lines);
      w.left -= 1;
      if (bad || !w.left) { waiting.shift(); w.done(bad ? null : w.got); } // 묶음 중 하나가 실패하면 tmux 는 나머지를 하지 않는다
    },
    event(name, [id, ...rest]) {
      if (/^%client-(session-changed|detached)$/.test(name) && sized && !asking) {
        asking = true; // 소식이 몰려도 한 번만 묻는다
        inLine(target, () => { asking = false; return dead ? null : fit(false); }).catch(() => {});
      }
      if (name === '%layout-change' && id === win) {
        // tmux 는 다른 세션의 크기만 바뀌어도 모두에게 이 소식을 보낸다 — 우리 배치가 그대로면 넘긴다(다섯 칸이 서로를 다섯 번씩 다시 그리게 했다)
        if (rest.slice(0, 2).join(' ') !== layout) resnap();
      } else if (name === '%exit' || (name === '%session-changed' && id !== session) || (/^%(unlinked-)?window-close$/.test(name) && id === win)) finish();
    },
  });
  child.stdout.on('data', (c) => { parse(c); flush(); });
  child.stdin.on('error', () => {}); // 먼저 끝난 tmux 에 쓴 것 — 끝은 close 가 알린다
  gone.then(finish);

  // 첫 답이 와야 tmux 가 이 연결을 다 갖춘 것이다. 안 오면 이 프로세스를 끄고 끝난 뒤에 알린다
  let slow;
  const settle = () => new Promise((r) => cmd('display-message -p ok', 1, r));
  const ready = await Promise.race([settle(), new Promise((r) => { slow = setTimeout(r, READY_MS, null); })]);
  clearTimeout(slow);
  if (!ready) { finish(); child.kill('SIGTERM'); await gone; throw new Error('tmux 에 붙지 못했어요'); }

  return {
    add(send) {
      let left = false;
      snap((msg, now) => { if (left) return; if (!viewers.size) layout = now; viewers.add(send); send(msg); }); // 먼저 보던 탭이 있으면 그 탭이 받은 배치를 남겨 둔다
      return () => { left = true; viewers.delete(send); };
    },
    // 16진수로만 보낸다 — 글이 tmux 명령 줄로 읽힐 길이 없다
    keys(text) {
      const buf = Buffer.from(text, 'utf8');
      for (let i = 0; i < buf.length; i += KEY_BYTES) cmd(`send-keys -H -t ${pane} ${buf.subarray(i, i + KEY_BYTES).toString('hex').match(/../g).join(' ')}`, 1);
    },
    // 지금까지 보낸 키를 tmux 가 다 받을 때까지 — 다른 tmux 명령(붙여넣기)이 앞지르지 않게
    settle,
    // 나뉜 창은 건드리지 않는다(다른 창까지 줄어든다)
    size(cols, rows) {
      if (panes !== '1') return;
      sized = `${cols}x${rows}`;
      return fit();
    },
    async close() {
      if (!dead && sized) await new Promise((r) => { cmd(`refresh-client -C ${width}x${height}`, 1, r); setTimeout(r, 300).unref(); }); // 열기 전 크기로
      finish();
      await gone;
    },
  };
}
