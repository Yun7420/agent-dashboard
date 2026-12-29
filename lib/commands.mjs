// 명령(/api/cmd/<이름>): 닫기 · 이름 바꾸기 · 사용 한도 · 폴더 · 터미널 열기 · 복구 · 새 세션.
// 130줄 if 사슬이던 것을 「이름 → 처리 함수」 표로 두고, tmux 세션이 필요한 명령은 세션 찾기 · tmux 확인을 앞에서 한 번에 한다.
// 서버 상태는 createCommands(deps) 로 필요한 것만 이름 붙여 받는다 — 바뀌는 값(latest 등)은 함수로 받아 늘 지금 값을 본다.
// 돌려주는 값은 [응답 코드, 한국어 문장](spawn 만 JSON 글자)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, expandHome, isInside, isInsideReal, tildify } from './paths.mjs';
import { newSessionArgs, deliverFirstPrompt, NO_CLAUDE } from './spawn.mjs';
import { SettingsError } from './claude-settings.mjs';
import { friendly, logTime } from './respond.mjs';
import { sessionName } from './validate.mjs';
import { LOCK_BROKEN } from './session-lock.mjs';
import { newTerm, packInfo, readMark } from './term-sessions.mjs';

/**
 * deps:
 *   demo, demoRecentRestore(body)          데모 모드면 실제로 실행하지 않는다
 *   tmux                                    lib/tmux.mjs(sendText · sendKey · capture · newSession)
 *   claudeBin()                             claude 의 절대 경로(없으면 null — 새 세션 · 복구는 이유를 알리고 멈춘다)
 *   findSession(key), sessions()            지금 상태(latest)에서 세션 찾기 · 목록
 *   hasState(), liveIdSet()                 첫 상태를 만들었는지 · 떠 있는 세션 ID 모음
 *   enableUsage(), disableUsage(), openDir(dir, app)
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
  const BUSY = [409, '다시 여는 중이에요. 잠시 뒤에 다시 눌러 주세요'];
  const TERM_GONE = [409, '이미 끝난 터미널이에요'];
  const NO_BIN = [409, NO_CLAUDE]; // 띄울 claude 가 없으면 창이 바로 닫혀 조용히 실패했다(호환성 검토 C9)

  // session: tmux 세션이 필요하면 없을 때 보낼 문장. check: 세션을 찾기 전에 할 값 검사(예전 순서 그대로)
  const COMMANDS = {
    // 정상 종료: 사람이 치듯 /exit 를 보낸다. 대화 기록은 남아 --resume 으로 다시 열 수 있다.
    // 루프 같은 백그라운드 작업이 있으면 Claude 가 확인 창을 띄우고, 그건 터미널에서 고른다.
    close: {
      session: 'tmux 로 띄운 세션만 여기서 닫을 수 있어요',
      async run(body, s) {
        if (s.tool === 'term') return (await d.tmux.closeTerm(s.tmux.target, s.id)) ? [200, 'ok'] : TERM_GONE; // 돌던 명령도 같이 끝난다(화면의 확인 창이 알린다)
        if (s.status === 'waiting') return [409, '선택 창이 떠 있어요. 먼저 승인/거절하세요'];
        await d.tmux.sendKey(s.tmux.target, 'Escape'); // 입력 중이던 글자·자동완성 정리
        await d.tmux.sendText(s.tmux.target, '/exit');
        d.recent?.markClosed(s.id); // 복구 목록에선 「직접 닫은 세션」으로 따로 보인다
        return [200, 'ok'];
      },
    },
    // 세션 이름 바꾸기: 사람이 치듯 /rename <이름> 을 보낸다 — 대시보드만의 별명이 아니라 Claude Code 자체 이름(터미널 · remote-control · /resume 목록과 같게).
    // 작업 중에도 바로 바뀐다(2.1.323 실측 — custom-title.json · 대화에 「이름을 바꿨다」 안내). 줄바꿈 · 제어 문자는 check 에서 거절(다른 입력이 끼어들지 않게)
    rename: {
      check: (body) => (sessionName(body.name) ? null : [400, '쓸 수 없는 이름이에요(빈 이름 · 줄바꿈 · 제어 문자 · 60자 넘음)']),
      session: 'tmux 로 띄운 세션만 여기서 이름을 바꿀 수 있어요',
      async run(body, s) {
        if (s.tool === 'term') return renameTerm(s, sessionName(body.name));
        if (s.tool !== 'claude') return [409, 'Claude Code 세션만 이름을 바꿀 수 있어요'];
        if (s.status === 'waiting') return [409, '선택 창이 떠 있어요. 먼저 승인/거절하세요'];
        if (s.status === 'ended') return [409, '끝난 세션이에요'];
        const name = sessionName(body.name);
        if (d.lockRenamed?.(s, name) === 'broken') return [409, LOCK_BROKEN];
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
    // 새 세션: 홈 아래 실제 폴더에서 tmux 로 claude 를 띄운다(권한 모드는 기본값 그대로).
    // kind 'term' 이면 일반 터미널 — 늘 홈 폴더에서. 폴더 · 셸 · 이름 · 명령은 서버가 정하고, 본문의 다른 값은 읽지 않는다
    spawn: {
      check: (body) => (body.kind === undefined || body.kind === 'claude' || body.kind === 'term' ? null : [400, '요청 형식이 잘못됐어요']),
      async run(body) {
        if (body.kind === 'term') return spawnTerm();
        const cwd = path.resolve(expandHome(body.cwd ?? ''));
        // 글자로 홈 아래 + 링크를 푼 실제 폴더도 홈 아래(~/x → /etc 같은 링크로 홈 밖에서 띄우지 않게)
        if (!isInside(HOME, cwd) || !isInsideReal(HOME, cwd) || !fs.statSync(cwd).isDirectory()) return [400, '홈 폴더 아래에 있는 폴더만 열 수 있어요'];
        const bin = d.claudeBin();
        if (!bin) return NO_BIN;
        const name = String(body.name ?? '').trim().slice(0, 60);
        const sessionId = crypto.randomUUID();
        const command = newSessionArgs({ sessionId, name, model: String(body.model ?? ''), bin });
        const pane = await d.tmux.newSession({ name: tmuxName(name || path.basename(cwd), sessionId), cwd, command });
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

  // tmux 세션 이름. 앞뒤 - 를 떼야 쓸 글자가 없는 이름(「!!!」 · 이모지만)이 「-」 하나가 아니라 session 이 된다
  const tmuxName = (text, id) => `dash-${text.replace(/[^a-zA-Z0-9가-힣_-]+/g, '-').slice(0, 30).replace(/^-+|-+$/g, '') || 'session'}-${id.slice(0, 4)}`;

  // 일반 터미널(lib/term-sessions.mjs): 이름이 겹치는지는 지금 tmux 의 표식으로 본다
  async function spawnTerm() {
    const t = newTerm({ panes: await d.tmux.listPanes() });
    await d.tmux.newSession({ name: tmuxName('terminal', t.id), cwd: t.info.cwd, command: t.command, mark: { id: t.id, info: packInfo(t.info) } });
    return [200, JSON.stringify({ key: `term:${t.id}` })];
  }
  // 이름은 그 tmux 창의 표식에만 있다 → 표식을 새로 읽어 이름만 바꿔 적는다. 잠금은 표식을 바꾼 뒤 따라간다
  async function renameTerm(s, name) {
    const mark = (await d.tmux.listPanes()).map(readMark).find((m) => m?.id === s.id);
    if (!mark) return TERM_GONE;
    const { id, ...info } = mark;
    if (!(await d.tmux.renameTerm(s.tmux.target, id, packInfo({ ...info, name })))) return TERM_GONE;
    d.lockRenamed?.(s, name);
    return [200, 'ok'];
  }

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
    if (d.demo) return [200, action === 'spawn' ? JSON.stringify({ key: body.kind === 'term' ? 'term:demo-shell' : 'claude:demo-lead' }) : '데모 모드라 실제로 실행하지 않았어요'];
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
