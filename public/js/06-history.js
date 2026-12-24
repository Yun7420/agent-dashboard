// 읽기 창: 프롬프트 기록(깃 로그처럼)
// 기록은 서버에서 80개씩 받는다(검색어가 있으면 서버가 거른 결과). 읽기 창에 보이는 묶음 = hist
const hist = { seq: 0, key: null, q: '', items: [], total: 0, next: null, error: null };
// 실패하면 빈 목록 + 이유(error) — 「프롬프트 없음」으로 보이지 않게 읽기 창이 이유를 보여 준다
const fetchHistory = (key, { offset = 0, limit = 80, q = '' } = {}) => (sealedKey(key) ? Promise.resolve({ items: [], total: 0, nextOffset: null, error: t('Locked session') }) : // 잠긴 세션은 묻지 않는다(02-lock.js)
  apiJson(`/api/history?key=${encodeURIComponent(key)}&offset=${offset}&limit=${limit}${q ? `&q=${encodeURIComponent(q)}` : ''}`)
    .catch((e) => ({ items: [], total: 0, nextOffset: null, error: e.message })));
// more = 다음 묶음을 뒤에 붙이기. 다시 받을 때는 지금까지 펼쳐 본 만큼(최대 200)을 한 번에 → 새 요청이 맨 위에 붙어도 펼친 게 줄지 않게
async function loadHistory(key, more = false) {
  const seq = ++hist.seq;
  const same = hist.key === key, { q } = hist;
  const offset = more ? hist.items.length : 0;
  const limit = more ? 80 : Math.min(200, Math.max(80, same ? hist.items.length : 0));
  const r = await fetchHistory(key, { offset, limit, q });
  if (seq !== hist.seq || selected !== key) return false; // 그사이 다른 세션 · 검색어로 바뀌었으면 늦게 온 응답은 버린다
  Object.assign(hist, { key, items: more ? hist.items.concat(r.items) : r.items, total: r.total, next: r.nextOffset, error: r.error ?? null });
  return true;
}

// 요청 말풍선 하나: 사람이 보냈든 다른 세션이 보냈든 같은 모양 · 같은 함수 — 위 이름표만 다르다(「나」 / 「↙ 세션 이름」).
// 이름표(askWho)는 맨 위 검색 결과도 쓰므로 01-core.js
const askBubble = (text, from) => `<div class="ask">${askWho(from)}<div class="ask-p md">${md(text)}</div></div>`;
// 답변 코드 블록 복사(00-md.js 의 단추): 블록마다 리스너를 달지 않고 위임 하나로. 글자는 <pre> 의 textContent = ``` · 언어 이름 없는 원문
// 1.5초 동안 ✓ 「복사됨」, 권한 등으로 실패하면 「복사하지 못했어요」. <button> 이라 Enter · Space 도 같은 click
async function copyCode(btn) {
  const text = btn.previousElementSibling?.textContent ?? '';
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch { ok = false; }
  btn.classList.add('done');
  btn.innerHTML = ok ? `✓ ${t('Copied')}` : t('Could not copy');
  setTimeout(() => { btn.classList.remove('done'); btn.innerHTML = COPY_ICON; }, 1500);
  return ok;
}
document.addEventListener('click', (e) => {
  const c = e.target.closest?.('.copy-code');
  if (c) copyCode(c);
});

// 읽기 창 열기(터미널로 열 수 없는 세션 · 검색 결과 — q 는 검색어). 지금 목록에 없는 세션(오늘 한 일의 24시간 지난 세션 · 그 사이 사라진 검색 결과)이면 아무것도 바꾸지 않는다 — 고름이 없는 세션을 가리키지 않게
async function select(key, q = '') {
  const s = state?.sessions.find((x) => x.key === key);
  if (!s) return;
  if (sealed(s)) { openSession(key); return; } // 비밀번호부터
  selected = key;
  kbKey = key; // 클릭으로 고른 세션에서 j/k 가 이어지게
  renderList();
  renderGraph();
  if (key !== lastSelected) { hist.key = null; hist.items = []; lastSelected = key; }
  if (hist.q !== q) { hist.key = null; hist.q = q; } // 앞서 찾던 결과를 보여 주지 않게
  renderRead(s);
  renderHistory();
  openModal($('#read-view'), { isConnected: true, focus: () => focusCard(key) }); panelPlace(); // 닫으면 그 세션 카드로
  if (s.orphan) { Object.assign(hist, { key, q: '', items: [], total: 0, next: null }); $('#log-list').innerHTML = `<div class="commit"><span class="m">${t('This session has no log file yet')}</span></div>`; return; }
  await reloadLog(key);
}
// 고른 세션의 기록만 다시 읽어 그린다. 새 요청 · 답 끝남(17-live.js)은 select 대신 이것 — 목록 · 조직도를 한 번 더 그리면 물 차오름 · 빛남 · 메시지 점이 바로 지워졌다
async function reloadLog(key) {
  if (state.sessions.find((x) => x.key === key)?.orphan || !(await loadHistory(key))) return;
  renderHistory();
}
// 켜진 지 얼마나(서버는 켜진 시각만 보낸다 — 경과 시간을 보내면 매번 바뀌어 전체를 다시 보내게 됨). 머리는 상태가 올 때마다 다시 그려 분 단위면 충분
const upFor = (iso) => { const m = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000)); return m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor(m / 60) % 24}h` : `${Math.floor(m / 60)}h ${m % 60}m`; };
// 「새 작업」 창의 모델 셀렉트: 별칭은 서버가 claude --help 에서 읽어 준 목록(state.models, lib/models.mjs), 글자는 고르면 보낼 정식 이름(state.modelIds)에서 「Opus 5.6」
const aliasName = (a) => (state?.modelIds?.[a] ? modelName(state.modelIds[a]).replace(/ \((.+)\)$/, ' $1') : a[0].toUpperCase() + a.slice(1));
function fillModels(sel, first) {
  const html = first + (state?.models ?? []).map((a) => `<option value="${esc(a)}">${esc(aliasName(a))}</option>`).join('');
  if (sel.dataset.html !== html) { sel.dataset.html = html; sel.innerHTML = html; }
}
// 다른 터미널에서 이 세션에 들어가는 명령 — 붙여 넣으면 그대로 되게: 따로 정한 tmux 서버면 -S(target 이 「소켓 경로 \t %N」, lib/tmux.mjs),
// 셸이 풀어 읽을 글자가 있으면 홑따옴표로. tmux 가 이름으로 안 읽는 첫 글자(= @ % ~ …)는 앞에 =(이름 그대로), $ 는 그래도 번호로만 읽어 창 번호로 간다(3.6b 실측)
const shq = (v) => (/^[\w./-]+$/.test(v) ? v : `'${v.replaceAll("'", "'\\''")}'`);
function attachCommand({ target, session }) {
  const [pane, sock] = target.split('\t').reverse();
  const to = session.startsWith('$') ? pane : /^[\p{L}\p{N}_]/u.test(session) ? session : `=${session}`;
  return `tmux ${sock ? `-S ${shq(sock)} ` : ''}attach -t ${shq(to)}`;
}
// ⋯ → 세션 정보와 창 머리의 CPU · 메모리(메뉴가 가리키는 세션 — 읽기 창이든 터미널 창이든)
function renderInfo() {
  const s = menuSel();
  if (!s) { setHtml($('#d-meta-info'), ''); $('#d-name').value = ''; delete $('#d-name').dataset.dirty; return; } // 잠긴 칸 — 앞 세션 · 잠기기 전의 정보를 남기지 않는다
  if (!termKey) renderLoad($('#rv-load'), s); // 터미널 창은 칸마다 스스로(29-term-split.js)
  // 조직도 · 목록 · 창 머리에 이미 나오는 것(도구 · 모델 · 상태 · CPU · 대화 창)은 넣지 않는다
  setHtml($('#d-meta-info'), `<span class="path">${esc(s.cwd || '')}</span>${s.tool === 'term' ? '' : `<span class="mono">${t('Session')} ${esc(s.id.slice(0, 8))}</span>`}${s.pid ? `<span>PID ${s.pid}</span>${s.startedAt ? `<span tabindex="0" data-tip="${esc(new Date(s.startedAt).toLocaleString())}">${t('Up')} ${upFor(s.startedAt)}</span>` : ''}` : ''}${s.tool === 'term' ? '' : `<span>${t('Log')} ${s.sizeMB ?? 0}MB</span>`}${s.turnClipped ? `<span tabindex="0" data-tip="${t('The last request is more than 8MB before the end of the log, so only the last 8MB of this turn was read')}">${t('Start of this turn skipped')}</span>` : ''}${s.tmux?.session ? `<span class="attach">${t('View in another terminal')}<code>${esc(attachCommand(s.tmux))}</code>${COPY_BTN()}</span>` : ''}`);
}
// 읽기 창의 머리 · 안내. 안내(보기만 · 끝남)를 보던 세션이 tmux 로 다시 열리면 그대로 터미널로 바꾼다
function renderRead(s) {
  if (!$('#view-note').hidden && termable(s)) { openSession(s.key); return; }
  $('#rv-t').textContent = s.title;
  $('#rv-note').textContent = hist.q ? t('Results for “{q}”', { q: hist.q }) : STATUS_KO[s.status]; // 검색으로 열면 왜 일부만 보이는지
  renderInfo();
  const note = viewNoteHtml(s);
  setHtml($('#view-note'), note);
  $('#view-note').hidden = !note;
}
// tmux 밖(보기만) Claude 세션 · 다시 열 수 있는 끝난 세션: 읽기 창 아래에 이 안내를 둔다.
// 제목 + 오른쪽 「다시 열기」(목록 끝난 카드와 같은 .reopen, 16-restore.js 의 data-reopen 길) + 흐린 설명. 까닭 문장(viewWhy)은 꼬리표 말풍선 한 곳에만 —
// 말풍선에서 까닭을 읽고 「세션을 열면 방법이 나와요」를 따라 온 사람에게 같은 말을 또 하지 않고, 이어지는 말(할 일)만(사용자).
// 떠 있는 동안은 단추를 꺼 둔다 — 같은 대화를 두 곳에서 열면 한 기록에 두 프로세스가 쓰고, 서버도 떠 있는 세션은 거절한다(lib/recent.mjs pick). 끝나면 켜진다
function viewNoteHtml(s) {
  const live = s.status !== 'ended';
  if (s.tool !== 'claude' || (live ? s.tmux : !s.reopen)) return '';
  const desc = !live ? t('This session has ended. Reopen it to continue in the terminal.')
    : `${s.ide ? t('Close it in the editor and you can reopen it in tmux.') : t('Close it in its original terminal and you can reopen it in tmux.')} ${t('After it closes, reopen it here or from the Ended tab on the left.')}`; // 끄면 조직도에서 빠져 「없어졌네」 할 수 있어 미리(사용자)
  const off = live ? (s.ide ? t('Turns on once you close the session in the editor') : t('Turns on once you close the session in its original terminal')) : '';
  const btn = live ? `<button type="button" class="reopen" disabled title="${off}" aria-describedby="vn-off">` : `<button type="button" class="reopen" data-reopen="${esc(s.id)}">`;
  return `<b class="vn-title">${live ? t('View-only session') : t('Ended session')}</b><p>${desc}</p>${btn}${t('Reopen')}</button>${live ? `<span id="vn-off" hidden>${off}</span>` : ''}`;
}
