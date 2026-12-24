// 왼쪽 세션 목록 — 넓은 화면은 접는 패널, 좁은 화면(태블릿 세로 · 휴대폰)은 띠 · 서랍(14-collapse.js)
// 카드는 이름 · 상태 · 흐린 한 줄(폴더 · 시간)만 — 대화 창은 조직도 물 채우기(전체 비교)와 ⋯ → 세션 정보(정확한 숫자)가 맡는다.
// 꼬리표는 기본값이 아닐 때만: tmux 밖(보기만 되는) 세션에만 「보기만」. 에이전트 종류는 이름 앞 표식(02-kinds.js 의 kmark)
// 꼬리표는 기본값이 아닐 때만: tmux 밖(보기만 — 떠 있는 세션만, 종료 세션은 tmux 칸이 늘 비어 붙던 것을 뺌) · 다른 계정(DASHBOARD_CLAUDE_DIRS) · 다른 tmux 서버(DASHBOARD_TMUX_SOCKETS)
// 보기만(tmux 밖) 까닭 한 문장 — 꼬리표 말풍선에만. 읽기 창 안내는 이어지는 말(할 일)만(06-history.js viewNoteHtml)
const viewWhy = (s) => (s.ide ? t('Started from an editor extension, so its terminal cannot open here') : t('Started outside tmux, so its terminal cannot open here'));
const tags = (s) => [
  s.tmux || s.status === 'ended' ? '' : `<span class="badge badge-view" tabindex="0" data-tip="${viewWhy(s)}. ${t('Open the session to see how to reopen it in tmux')}">${t('View only')}</span>`,
  s.account ? `<span class="badge badge-view" tabindex="0" data-tip="${t('Claude account (CLAUDE_CONFIG_DIR)')}: ${esc(s.configDir ?? '')}">${esc(s.account)}</span>` : '',
  s.tmux?.socket ? `<span class="badge badge-view" tabindex="0" data-tip="${t('tmux server (socket)')}">${esc(s.tmux.socket)}</span>` : '',
].join('');
// 띠에 함께 보이는 세션끼리 겹치면 겹친 것만 늘린다 — 첫 두 낱말 + 마지막 낱말(Agent-Dashboard manager · builder → ADM · ADB),
// 그래도 겹치면 두 글자 뒤에 번호(AD1 · AD2 — key 순서라 정렬을 바꿔도 번호는 그대로). 안 겹치는 세션은 두 글자 그대로
function stripInitials(list) {
  const count = (vals) => vals.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map());
  const base = new Map(list.map((s) => [s.key, initials(s.title)]));
  const nBase = count([...base.values()]);
  const out = new Map(list.map((s) => [s.key, nBase.get(base.get(s.key)) > 1 ? initials(s.title, true) : base.get(s.key)]));
  const nOut = count([...out.values()]);
  const num = new Map();
  for (const s of [...list].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    if (nOut.get(out.get(s.key)) < 2) continue;
    const b = base.get(s.key);
    num.set(b, (num.get(b) ?? 0) + 1);
    out.set(s.key, b + num.get(b));
  }
  return out;
}
// 탭: 활성 = 지금 떠 있는 세션(정렬 · 끌기) / 종료 = 최근 24시간에 끝난 세션(서버가 24시간만 보낸다) + 그보다 오래된 것(이 파일 끝) · 다시 열기.
// 탭의 개수는 24시간 것만 센다 — 오래된 것은 탭을 열어야 물어보니, 함께 세면 열기 전 숫자가 틀린다
// 접힌 띠는 탭과 상관없이 활성만(띠의 점 · 머리글자로 지금 일을 보는 자리)
pref.listTab = pref.listTab === 'ended' ? 'ended' : 'live';
const endedTab = () => pref.listTab === 'ended' && !document.body.classList.contains('aside-folded');
let olderWant = true; // 종료 탭이 새로 보이면 오래된 세션을 한 번 묻는다(2초마다 묻지 않게)
function renderList() {
  const list = $('#list');
  if (dragKey || !state) return; // 끌고 있는 동안은 다시 그리지 않는다 · 첫 상태 전(정렬 바꿈)
  if (endedTab() && olderWant) { olderWant = false; loadOlder(); }
  const live = visible().filter((s) => s.status !== 'ended');
  const ini = stripInitials(live); // 접힌 띠는 활성만 보인다
  const endedAll = ordered(state.sessions.filter((s) => s.status === 'ended' && !pref.hidden.includes(s.key)));
  for (const [tab, n] of [['live', live.length], ['ended', endedAll.length]]) {
    $(`#tab-${tab}-n`).textContent = n;
    $(`#tab-${tab}-n`).classList.toggle('zero', !n); // 0 이면 더 흐리게
    $(`#tab-${tab}`).setAttribute('aria-selected', String(pref.listTab === tab));
  }
  const groups = endedTab() ? [[null, endedAll]]
    : pref.sort === 'status'
      ? ['waiting', 'working', 'background', 'idle'].map((st) => [st, STATUS_KO[st]]).map(([st, label]) => [label, live.filter((s) => s.status === st)])
      : [[null, live]];
  const manual = pref.sort === 'manual', now = selected ?? termSeen.at; // 밝은 카드: 읽기 창의 세션, 아니면 터미널 창에서 누른 칸
  let html = '';
  for (const [label, items] of groups) {
    if (!items.length) continue;
    if (label) html += `<div class="group-h">${label} · ${items.length}</div>`;
    for (const s of items) {
      // 카드는 Tab 으로 닿고 Enter · Space 로 연다(아래 keydown). 안의 닫기(✕) 단추는 따로 Tab 으로 닿는다
      html += `<div class="card ${esc(s.status)} ${now === s.key ? 'sel' : termSeen.keys.includes(s.key) ? 'in' : ''} ${kbKey === s.key ? 'kb' : ''}" data-key="${esc(s.key)}" title="${esc(s.title)} · ${STATUS_KO[s.status]}" tabindex="0" role="button" aria-label="${esc(s.title)} · ${STATUS_KO[s.status]}${now === s.key || termSeen.keys.includes(s.key) ? ` · ${t('open')}` : ''}" ${manual && s.status !== 'ended' ? 'draggable="true"' : ''}>
        <span class="ini"><span class="dot-s ${esc(s.status)} ${['working', 'waiting', 'background'].includes(s.status) ? 'pulse' : ''}"></span>${esc(ini.get(s.key) ?? initials(s.title))}</span>
        <div class="row"><div class="title">${kmark(s.tool)}${lockMark(s)}${esc(s.title)}</div><span class="status ${esc(s.status)}"><span class="dot-s ${esc(s.status)} ${['working', 'waiting', 'background'].includes(s.status) ? 'pulse' : ''}"></span>${STATUS_KO[s.status]}</span></div>
        <button class="x" data-close="${esc(s.key)}" title="${s.status === 'ended' ? t('Hide from list') : t('End session')}" aria-label="${esc(s.title)} ${s.status === 'ended' ? t('Hide from list') : t('End session')}">✕</button>
        <div class="sub"><span class="proj">${esc(s.project)}</span><span class="ago" data-key="${esc(s.key)}"></span>${s.subagents?.length ? `<span class="ago">· ${t('sub {n}', { n: s.subagents.length })}</span>` : ''}${tags(s) ? `<span class="ago">·</span>${tags(s)}` : ''}</div>
        ${s.reopen ? `<div class="re"><button type="button" class="reopen" data-reopen="${esc(s.id)}" aria-label="${esc(s.title)} ${t('Reopen')}">${t('Reopen')}</button></div>` : ''}
      </div>`;
    }
  }
  // 기록 폴더가 아예 없으면(처음 설치) 「떠 있는 세션이 없어요」 대신 무엇을 하면 되는지 안내
  const noRecords = !state.sessions.length && envData?.tools?.claudeRecords === false;
  const emptyHint = noRecords ? emptyLine(t('No Claude Code session logs yet — run claude once in a terminal and it shows up here')) : emptyLine(t('No sessions running'), newSessionBtn());
  const listHtml = endedTab() ? html + olderHtml(!html) : (live.length ? '' : emptyHint) + html;
  // 다시 그리면 요소가 바뀌어 키보드 위치(포커스)가 사라진다 → 같은 카드(또는 그 ✕)로 돌려놓는다
  // ✕ 로 치운 카드면 그 자리로 온 다음 ✕, 하나도 안 남았으면 탭으로
  const f = document.activeElement?.closest?.('#list .card'), id = (c) => c.dataset.key ?? c.dataset.older;
  const onX = Boolean(document.activeElement?.closest?.('#list .card .x')), at = f ? [...list.querySelectorAll('.card')].indexOf(f) : -1;
  if (setHtml(list, listHtml) && f) {
    const cards = [...list.querySelectorAll('.card')], again = cards.find((c) => id(c) === id(f));
    (onX ? (again ?? cards[Math.min(at, cards.length - 1)])?.querySelector('.x') ?? $(`#tab-${pref.listTab}`) : again)?.focus({ preventScroll: true });
  }
  updateAgo();
}
// 「N초 전」은 카드 HTML 에 넣지 않고 따로 채운다 — 넣으면 시간 글자만 바뀌어도 갱신마다 목록 전체를 다시 그렸다(포커스 · 호버도 날아감)
function updateAgo() {
  if (!state) return;
  const at = new Map(state.sessions.map((s) => [s.key, s.lastAt]));
  for (const el of document.querySelectorAll('#list .ago[data-key]')) {
    const t = `· ${ago(at.get(el.dataset.key))}`;
    if (el.textContent !== t) el.textContent = t;
  }
}
// 카드에서 Enter · Space = 그 세션 열기(카드 안 ✕ 단추는 단추 몫)
$('#list').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const card = e.target.closest?.('.card');
  if (!card || e.target !== card) return;
  e.preventDefault();
  openSession(card.dataset.key);
});

let dragKey = null;
$('#list').addEventListener('dragstart', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  dragKey = card.dataset.key;
  card.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
});
$('#list').addEventListener('dragover', (e) => {
  const card = e.target.closest('.card[data-key]'); // 오래된 세션 사이에는 놓지 않는다(순서가 없다)
  if (!dragKey || !card || card.dataset.key === dragKey) return;
  e.preventDefault();
  const r = card.getBoundingClientRect();
  const before = e.clientY < r.top + r.height / 2;
  $('#list').querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
  card.classList.add(before ? 'drop-before' : 'drop-after');
});
$('#list').addEventListener('drop', (e) => {
  const card = e.target.closest('.card');
  if (!dragKey || !card || card.dataset.key === dragKey) return;
  e.preventDefault();
  const before = card.classList.contains('drop-before');
  const order = pref.order.filter((k) => k !== dragKey);
  order.splice(order.indexOf(card.dataset.key) + (before ? 0 : 1), 0, dragKey);
  pref.order = order;
  savePref();
});
$('#list').addEventListener('dragend', () => {
  dragKey = null;
  renderList();
  renderGraph();
});
$('#sort').value = pref.sort;
$('#sort').addEventListener('change', (e) => { pref.sort = e.target.value; savePref(); view.init = false; renderList(); renderGraph(); });

// ---------- 종료 탭: 24시간보다 오래된 세션(최대 30일, lib/recent.mjs) ----------
// 상태에는 24시간 것만 와서, 종료 탭이 보일 때와 다시 연 뒤에만 묻는다(olderWant). 이미 카드가 있는 것은 뺀다
const older = { items: null, err: '' };
const olderKey = (id) => `claude:${id}`;
async function loadOlder() {
  try { older.items = await apiJson('/api/recent/list'); older.err = ''; }
  catch (err) { older.err = `${t('Could not read')} — ${esc(err.message)}`; }
  renderList();
}
const olderAgain = () => { olderWant = true; renderList(); };
// 상태에 없어 기록을 열 수 없으니 누르는 카드가 아니다(data-key 없음) — 「다시 열기」와 ✕ 만. alone: 위에 24시간 카드가 없나
function olderHtml(alone) {
  const has = new Set([...state.sessions.map((s) => s.key), ...pref.hidden]);
  const rows = (older.items ?? []).filter((x) => !has.has(olderKey(x.id))).map((x) => {
    const who = x.locked ? t('Locked session') : esc(x.title || x.id.slice(0, 8));
    return `<div class="card ended" data-older="${esc(olderKey(x.id))}">
        <div class="row"><div class="title">${kmark('claude')}${x.locked ? LOCK_ICON : ''}${who}</div><span class="status ended"><span class="dot-s ended"></span>${STATUS_KO.ended}</span></div>
        <button class="x" data-older-hide title="${t('Hide from list')}" aria-label="${who} ${t('Hide from list')}">✕</button>
        <div class="sub">${x.cwd ? `<span class="proj" title="${esc(x.cwd)}">${esc(tilde(x.cwd).split('/').pop())}</span>` : ''}<span class="ago">${x.cwd ? '· ' : ''}${ago(new Date(x.lastSeen).toISOString())}</span></div>
        <div class="re"><button type="button" class="reopen" data-reopen="${esc(x.id)}" aria-label="${who} ${t('Reopen')}">${t('Reopen')}</button></div>
      </div>`;
  }).join('');
  return rows + (older.err ? emptyLine(older.err) : alone && !rows && older.items ? emptyLine(t('No ended sessions')) : '');
}
// ✕ 는 이 브라우저의 목록에서만 숨긴다 — 기록 파일은 건드리지 않는다(24시간 카드는 12-panel.js askClose)
$('#list').addEventListener('click', (e) => {
  if (!e.target.closest('[data-older-hide]')) return;
  pref.hidden = [...new Set([...pref.hidden, e.target.closest('.card').dataset.older])]; savePref(); renderList();
  toast(t('Hidden from the list (the log is kept)'));
});
