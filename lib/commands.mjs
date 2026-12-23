// 명령(/api/cmd/<이름>): 채팅 보내기 · 승인 · 멈추기 · 닫기 · 모델 · 사용 한도 · 폴더 · 터미널 열기 · 복구 · 새 세션.
// 130줄 if 사슬이던 것을 「이름 → 처리 함수」 표로 두고, tmux 세션이 필요한 명령은 세션 찾기 · tmux 확인을 앞에서 한 번에 한다.
// 서버 상태는 createCommands(deps) 로 필요한 것만 이름 붙여 받는다 — 바뀌는 값(latest 등)은 함수로 받아 늘 지금 값을 본다.
// 돌려주는 값은 [응답 코드, 한국어 문장](spawn 만 JSON 글자)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, expandHome, isInside, isInsideReal, allInside, tildify } from './paths.mjs';
import { newSessionArgs, deliverFirstPrompt, NO_CLAUDE } from './spawn.mjs';
import { models, fullModel } from './models.mjs';
import { parseOptions, dialogOptions, dialogMode } from './dialog.mjs';
import { SettingsError } from './claude-settings.mjs';
import { friendly, logTime } from './respond.mjs';
import { sessionName } from './validate.mjs';

const APPROVE_KEYS = { esc: 'Escape', up: 'Up', down: 'Down', enter: 'Enter', left: 'Left', right: 'Right' };

/**
 * deps:
 *   demo, demoRecentRestore(body)          데모 모드면 실제로 실행하지 않는다
 *   tmux                                    lib/tmux.mjs(sendText · sendKey · capture · newSession)
 *   claudeBin()                             claude 의 절대 경로(없으면 null — 새 세션 · 복구는 이유를 알리고 멈춘다)
 *   findSession(key), sessions()            지금 상태(latest)에서 세션 찾기 · 목록
 *   hasState(), liveIdSet()                 첫 상태를 만들었는지 · 떠 있는 세션 ID 모음
 *   uploadDir                               첨부가 있어야 하는 폴더
 *   readDefaultModel(opts), restoreDefaultModel(before)
 *   enableUsage(), disableUsage(), openDir(dir, app)
 *   terminals(), openTerminal(target, app)  설치된 터미널 앱 목록 · 세션의 tmux 창을 그 앱에서 열기(lib/open-dir.mjs, macOS 만)
 *   recent, restoreLock, restoreSessions(entries), restoreCandidates(liveIds)
 *   spawned, onChanged()                    새 세션 이름 · 첫 프롬프트 상태(lib/spawn.mjs createSpawned) · 화면을 바로 다시 그리게
 *   lockRenamed(s, name)                    이름을 바꾸기 전에 그 세션의 잠금 항목이 새 이름을 따라가게(lib/session-lock.mjs renamed)
 */
export function createCommands(d) {
  // 복구 두 경로(재시동 배너 · 복구 단추)가 같은 잠금 · 같은 「방금 띄운 것」 목록을 쓴다 — 겹쳐도 같은 세션을 두 번 띄우지 않게
  const restoreWith = async (entriesOf) => {
    const r = await d.restoreLock.run(async () => {
      const done = await d.restoreSessions(entriesOf());
      for (const x of done) d.recent.noteLaunched(x.id, { title: x.title, tmuxSession: x.tmuxSession });
      return done;
    });
    if (!r.busy) d.onChanged();
    return r;
  };
  const READING = [503, '세션 목록을 읽는 중이에요. 잠시 뒤에 다시 눌러 주세요'];
  const CHANGED = [409, '화면이 바뀌었어요 — 다시 확인해 주세요'];
  // 화살표로 옮긴 커서가 고른 선택지에 닿았는지 — Enter 직전에 화면으로 확인한다. 다시 그려질 시간을 0.6초까지 기다리고, 아니면 누르지 않는다
  const cursorOn = async (target, n, label) => {
    for (let i = 0; i < 10; i++) {
      const at = dialogOptions(await d.tmux.capture(target, 60).catch(() => '')).find((o) => o.cursor);
      if (at?.n === n && at.label === label) return true;
      await new Promise((r) => setTimeout(r, 60));
    }
    return false;
  };
  const BUSY = [409, '다시 여는 중이에요. 잠시 뒤에 다시 눌러 주세요'];
  const NO_BIN = [409, NO_CLAUDE]; // 띄울 claude 가 없으면 창이 바로 닫혀 조용히 실패했다(호환성 검토 C9)

  // session: tmux 세션이 필요하면 없을 때 보낼 문장. check: 세션을 찾기 전에 할 값 검사(예전 순서 그대로)
  const COMMANDS = {
    send: {
      session: 'tmux 로 띄운 세션에만 보낼 수 있어요',
      async run(body, s) {
        const text = String(body.text ?? '').trim();
        if (s.status === 'waiting') return [409, '승인을 기다리는 중이라 보내지 않았어요. 먼저 승인/거절하세요'];
        if (!text) return [400, '빈 메시지'];
        // 첨부 경로가 업로드 폴더 밖을 가리키지 않게 (화면에서 만든 경로만 받는다)
        if (body.files != null && !allInside(d.uploadDir, body.files)) return [400, '잘못된 첨부 경로'];
        if (text.length > 20000) return [400, '메시지가 너무 길어요'];
        await d.tmux.sendText(s.tmux.target, text, { paste: !!body.files?.length }); // 첨부가 붙은 글은 슬래시로 시작해도 붙여넣기 그대로
        return [200, 'ok'];
      },
    },
    approve: {
      session: 'tmux 로 띄운 세션만 여기서 승인할 수 있어요',
      async run(body, s) {
        if (s.status !== 'waiting') return [409, '지금은 승인 요청이 없어요'];
        const choice = String(body.choice ?? '');
        // 질문 창 「Submit」 줄의 Enter 는 커서가 아직 그 줄에 있을 때만 — 그사이 다음 창이 떴으면 Enter 가 첫 선택지를 고른다
        if (choice === 'enter' && body.label !== undefined) {
          const m = dialogMode(await d.tmux.capture(s.tmux.target, 60).catch(() => ''));
          if (!m.onAdvance || m.advance !== body.label) return CHANGED;
        }
        if (APPROVE_KEYS[choice]) await d.tmux.sendKey(s.tmux.target, APPROVE_KEYS[choice]);
        else if (/^[1-9]$/.test(choice)) {
          // 보내기 직전 화면을 다시 읽어, 사용자가 본 단추(번호 + 글자)가 지금 선택창에 그대로 있을 때만 누른다.
          // 그사이 다음 선택창이 떴거나(최대 2초 전 화면을 보고 누름 — 점검 B6) 단추 글자가 바뀌었으면 같은 숫자가 다른 것을 허락하게 된다
          const screen = await d.tmux.capture(s.tmux.target, 60).catch(() => '');
          const opts = dialogOptions(screen);
          const want = typeof body.label === 'string' ? body.label.trim() : null;
          if (want === null || opts.find((o) => o.n === choice)?.label !== want) return CHANGED;
          // 글을 치는 칸(Type something · Chat about this)을 고르거나 커서가 그 칸에 있으면 숫자가 그 칸에 쳐진다 — 터미널에서 답하게
          if (opts.find((o) => o.n === choice)?.free || dialogMode(screen).typing) return [409, '글을 치는 칸이에요 — 터미널에서 답해 주세요'];
          // 번호 없는 창(폴더 신뢰 확인)과 오른쪽에 미리보기가 붙은 질문 창은 숫자 키를 받지 않는다(↑/↓ + Enter 만).
          // 그 경우엔 지금 커서(❯) 위치에서 고른 번호까지 화살표로 옮긴 뒤 Enter 를 보낸다.
          const { preview } = parseOptions(screen);
          const cur = Number(opts.find((o) => o.cursor)?.n) || null;
          if ((preview || opts[0].plain) && cur) {
            const diff = Number(choice) - cur;
            for (let k = 0; k < Math.abs(diff); k++) {
              await d.tmux.sendKey(s.tmux.target, diff > 0 ? 'Down' : 'Up');
              await new Promise((r) => setTimeout(r, 60));
            }
            if (!(await cursorOn(s.tmux.target, choice, want))) return CHANGED;
            await d.tmux.sendKey(s.tmux.target, 'Enter');
          } else await d.tmux.sendKey(s.tmux.target, choice);
        } else return [400, '알 수 없는 선택'];
        return [200, 'ok'];
      },
    },
    // 작업 멈추기: Claude Code 의 "중단" 키(Esc)를 보낸다. 세션은 그대로 두고 지금 하던 응답·도구 실행만 멈춘다.
    stop: {
      session: 'tmux 로 띄운 세션만 여기서 멈출 수 있어요',
      async run(body, s) {
        if (s.status !== 'working') return [409, '지금 작업 중이 아니에요'];
        await d.tmux.sendKey(s.tmux.target, 'Escape');
        return [200, 'ok'];
      },
    },
    // 정상 종료: 사람이 치듯 /exit 를 보낸다. 대화 기록은 남아 --resume 으로 다시 열 수 있다.
    // 루프 같은 백그라운드 작업이 있으면 Claude 가 확인 창을 띄우고, 그건 승인 패널에서 고른다.
    close: {
      session: 'tmux 로 띄운 세션만 여기서 닫을 수 있어요',
      async run(body, s) {
        if (s.status === 'waiting') return [409, '선택 창이 떠 있어요. 먼저 승인/거절하세요'];
        await d.tmux.sendKey(s.tmux.target, 'Escape'); // 입력 중이던 글자·자동완성 정리
        await d.tmux.sendText(s.tmux.target, '/exit');
        d.recent?.markClosed(s.id); // 복구 목록에선 「직접 닫은 세션」으로 따로 보인다
        return [200, 'ok'];
      },
    },
    // 떠 있는 세션의 모델 바꾸기: 사람이 치듯 /model <정식 이름> 을 보낸다(받는 것은 별칭 — lib/models.mjs LATEST)
    model: {
      check: (body) => (models.has(String(body.model ?? '')) ? null : [400, '알 수 없는 모델']),
      session: 'tmux 로 띄운 세션만 여기서 모델을 바꿀 수 있어요',
      async run(body, s) {
        if (s.status === 'waiting') return [409, '선택 창이 떠 있어요. 먼저 승인/거절하세요'];
        // /model 은 "앞으로 새 세션의 기본 모델"까지 바꿔 저장한다. 이 세션만 바꾸려는 것이므로 기본값은 원래대로 되돌린다.
        const before = d.readDefaultModel({ fresh: true });
        await d.tmux.sendKey(s.tmux.target, 'Escape');
        await d.tmux.sendText(s.tmux.target, `/model ${fullModel(String(body.model))}`);
        d.restoreDefaultModel(before);
        return [200, 'ok'];
      },
    },
    // 세션 이름 바꾸기: 사람이 치듯 /rename <이름> 을 보낸다 — 대시보드만의 별명이 아니라 Claude Code 자체 이름(터미널 · remote-control · /resume 목록과 같게).
    // 작업 중에도 바로 바뀐다(2.1.323 실측 — custom-title.json · 대화에 「이름을 바꿨다」 안내). 줄바꿈 · 제어 문자는 check 에서 거절(다른 입력이 끼어들지 않게)
    rename: {
      check: (body) => (sessionName(body.name) ? null : [400, '쓸 수 없는 이름이에요(빈 이름 · 줄바꿈 · 제어 문자 · 60자 넘음)']),
      session: 'tmux 로 띄운 세션만 여기서 이름을 바꿀 수 있어요',
      async run(body, s) {
        if (s.tool !== 'claude') return [409, 'Claude Code 세션만 이름을 바꿀 수 있어요'];
        if (s.status === 'waiting') return [409, '선택 창이 떠 있어요. 먼저 승인/거절하세요'];
        if (s.status === 'ended') return [409, '끝난 세션이에요'];
        const name = sessionName(body.name);
        d.lockRenamed?.(s, name);
        await d.tmux.sendText(s.tmux.target, `/rename ${name}`);
        return [200, 'ok'];
      },
    },
    'usage-on': { run: () => usage(d.enableUsage) },
    'usage-off': { run: () => usage(d.disableUsage) },
    // 지금 목록에 있는 세션의 작업 폴더만 연다(아무 경로나 열지 않게)
    'open-dir': {
      async run(body) {
        const dir = path.resolve(String(body.dir ?? ''));
        const known = d.sessions().some((s) => s.cwd && path.resolve(s.cwd) === dir);
        if (!known || !isInside(HOME, dir) || !isInsideReal(HOME, dir)) return [400, '목록에 있는 세션의 폴더만 열 수 있어요'];
        try {
          await d.openDir(dir, String(body.app ?? ''));
        } catch (e) {
          return friendly(e, '폴더를 열지 못했어요');
        }
        return [200, `${tildify(dir)} 를 열었어요`];
      },
    },
    // 세션의 tmux 창을 터미널 앱에서 연다(macOS · 설치된 앱만). 브라우저는 key · 앱 id 만 보낸다 — 창 · 소켓은 서버 상태(s.tmux)에서 꺼낸다(open-dir 과 같은 원칙)
    'open-terminal': {
      check: (body) => (d.terminals().some((x) => x.id === body.app) ? null : [400, '이 Mac 에 설치된 터미널 앱만 열 수 있어요']),
      session: 'tmux 로 띄운 세션만 터미널에서 열 수 있어요',
      async run(body, s, denied) {
        if (s.status === 'ended') return [409, '끝난 세션은 터미널에서 열 수 없어요'];
        // 터미널로 붙으면 tmux 안에서 다른 창 · 칸으로 옮겨 갈 수 있다(prefix w · s) — 같은 tmux 세션(서버 · 세션 이름)에 잠긴 세션이 있으면 열지 않는다
        const sameTmux = (x) => x.key !== s.key && x.tmux && x.tmux.session === s.tmux.session && (x.tmux.socket ?? '') === (s.tmux.socket ?? '');
        if (d.sessions().some((x) => sameTmux(x) && denied(x))) return [423, '같은 tmux 세션에 잠긴 세션이 있어 터미널로 열 수 없어요 — 그 세션을 풀거나 다른 tmux 세션으로 띄워 주세요'];
        try {
          return [200, `${await d.openTerminal(s.tmux.target, body.app)} 에서 열었어요`];
        } catch (e) {
          return friendly(e, '터미널을 열지 못했어요');
        }
      },
    },
    // 재시동 전에 떠 있던 세션을 --resume 으로 한 번에 다시 띄운다(저장된 목록에 있는 것만)
    restore: {
      async run(body, _s, denied) {
        if (!d.hasState()) return READING;
        if (!d.claudeBin()) return NO_BIN;
        const r = await restoreWith(() => {
          const launched = d.recent.launchedIds();
          return d.restoreCandidates(d.liveIdSet()).filter((e) => !launched.has(e.id) && !denied({ key: `claude:${e.id}`, title: e.title })); // 잠긴 세션은 풀기 전엔 빼고
        });
        if (r.busy) return BUSY;
        return [200, r.value.length ? `세션 ${r.value.length}개를 다시 열었어요. 몇 초 뒤 목록에 나타나요` : '다시 열 세션이 없어요'];
      },
    },
    // 복구 단추: 브라우저는 ID 목록만 보낸다. 폴더 · 이름 · 모델은 기억해 둔 목록(recent.json)에서만 꺼내고, 지금 떠 있는 것은 뺀다
    'recent-restore': {
      async run(body, _s, denied) {
        if (!d.hasState()) return READING;
        if (d.restoreLock.busy) return BUSY;
        if (!d.claudeBin()) return NO_BIN;
        const entries = d.recent.pick(body, d.liveIdSet());
        if (!entries.length) return [400, '다시 열 세션이 없어요(이미 떠 있거나 목록에 없는 세션)'];
        if (entries.some((e) => denied({ key: `claude:${e.id}`, title: e.title }))) return LOCKED;
        const r = await restoreWith(() => entries);
        if (r.busy) return BUSY;
        return [200, r.value.length ? `세션 ${r.value.length}개를 다시 열었어요. 몇 초 뒤 목록에 나타나요` : '다시 열 수 있는 세션이 없어요(폴더가 없거나 홈 밖)'];
      },
    },
    // 새 세션: 홈 아래 실제 폴더에서 tmux 로 claude 를 띄운다(권한 모드는 기본값 그대로)
    spawn: {
      async run(body) {
        const cwd = path.resolve(expandHome(body.cwd ?? ''));
        // 글자로 홈 아래 + 링크를 푼 실제 폴더도 홈 아래(~/x → /etc 같은 링크로 홈 밖에서 띄우지 않게)
        if (!isInside(HOME, cwd) || !isInsideReal(HOME, cwd) || !fs.statSync(cwd).isDirectory()) return [400, '홈 폴더 아래에 있는 폴더만 열 수 있어요'];
        const bin = d.claudeBin();
        if (!bin) return NO_BIN;
        const name = String(body.name ?? '').trim().slice(0, 60);
        const sessionId = crypto.randomUUID();
        // 앞뒤 - 를 떼야 쓸 글자가 없는 이름(「!!!」 · 이모지만)이 「-」 하나가 아니라 session 이 된다
        const slug = (name || path.basename(cwd)).replace(/[^a-zA-Z0-9가-힣_-]+/g, '-').slice(0, 30).replace(/^-+|-+$/g, '') || 'session';
        const command = newSessionArgs({ sessionId, name, model: String(body.model ?? ''), bin });
        const pane = await d.tmux.newSession({ name: `dash-${slug}-${sessionId.slice(0, 4)}`, cwd, command });
        // 첫 프롬프트는 인자가 아니라 입력칸이 뜬 뒤 붙여 넣는다(ps 에 안 보이게, lib/spawn.mjs). 기다리는 동안 응답은 먼저 보낸다
        // 못 넣으면(10분 · 창 닫힘) 글을 상태에 실어 화면이 입력 칸에 돌려놓게 한다 — 로그에는 글을 남기지 않는다
        const prompt = String(body.prompt ?? '').trim();
        const key = `claude:${sessionId}`;
        if (name) d.spawned.names.set(key, name);
        if (prompt && pane) {
          d.spawned.pending(key);
          deliverFirstPrompt({ target: pane, prompt, capture: d.tmux.capture, sendText: d.tmux.sendText })
            .catch(() => false)
            .then((ok) => { if (ok) d.spawned.delivered(key); else { console.error(logTime(), `[새 세션] ${pane} 첫 프롬프트를 넣지 못해 화면 입력 칸으로 돌려보냄`); d.spawned.failed(key, prompt); } d.onChanged(); });
        }
        return [200, JSON.stringify({ key })];
      },
    },
    // 화면이 넣지 못한 첫 프롬프트를 입력 칸에 돌려놨음 → 서버는 글을 지운다
    'first-prompt-ack': {
      async run(body) {
        d.spawned.ack(String(body.key ?? ''));
        return [200, '받았어요'];
      },
    },
  };

  // 사용 한도 켜기/끄기: 링크 · 깨진 JSON · 계속 바뀜은 사용자가 고칠 수 있는 상황이라 409 + 그 문장
  function usage(fn) {
    try {
      return [200, fn()];
    } catch (e) {
      if (e instanceof SettingsError) { console.error(logTime(), '[설정]', e.message); return [409, e.message]; }
      return friendly(e, '설정 파일(~/.claude/settings.json)을 바꾸지 못했어요');
    }
  }

  // ctx.denied(s): 이 요청(브라우저)이 그 세션에 닿으면 안 되는지(세션 잠금, lib/lock-api.mjs) — 데모에서도 먼저 본다
  const LOCKED = [423, '잠긴 세션이에요 — 잠금을 풀어 주세요'];
  return async function handleCommand(action, body, ctx = {}) {
    const denied = ctx.denied ?? (() => false);
    if (body.key != null && denied(d.findSession(body.key) ?? { key: String(body.key) })) return LOCKED;
    // 잠긴(이 브라우저가 안 푼) 세션의 폴더 · 그 상위 폴더는 열지 않는다 — 상위를 열면 에디터에 그 세션 파일이 보여서(보안 검토 L4, 링크를 푼 실제 경로로 견줌)
    const real = (p) => { try { return fs.realpathSync(String(p)); } catch { return path.resolve(String(p)); } };
    if (action === 'open-dir' && d.sessions().some((s) => s.cwd && isInside(real(body.dir ?? ''), real(s.cwd)) && denied(s))) return LOCKED;
    if (d.demo && action === 'recent-restore') return [200, d.demoRecentRestore(body)];
    if (d.demo) return [200, action === 'spawn' ? JSON.stringify({ key: 'claude:demo-lead' }) : '데모 모드라 실제로 실행하지 않았어요'];
    const c = Object.hasOwn(COMMANDS, action) ? COMMANDS[action] : null; // 「constructor」 같은 이름이 표 밖 함수로 가지 않게
    if (!c) return [404, '알 수 없는 명령이에요'];
    const bad = c.check?.(body);
    if (bad) return bad;
    if (!c.session) return c.run(body, null, denied);
    // 서버를 켠 직후 첫 상태(latest)가 아직이면 세션을 못 찾는다 — 「tmux 밖 세션」 409 대신 「읽는 중」으로.
    // 화면은 /events 가 따로 만든 첫 상태로 세션을 먼저 보여 주므로, 켜자마자 누르면 실제로 생기는 일이다
    if (!d.hasState()) return READING;
    const s = d.findSession(body.key);
    if (!s?.tmux) return [409, c.session];
    return c.run(body, s, denied);
  };
}
