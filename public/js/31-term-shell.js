// 일반 터미널(대시보드에서 연 셸, lib/term-sessions.mjs)과 고르는 창(＋):
// ① 셸에서 claude 를 켜면 그 창은 claude 세션 하나로 보이고, 끝나면 터미널로 돌아온다 — 칸이 새 주인을 따라가게(다른 페이지의 칸도)
// ② 고르는 창: 아직 안 연 세션 고르기 · 「+ 새 작업」 「+ 새 터미널」: 만든 세션을 고르던 자리에 더한다
const paneHeir = (p) => {
  if (!p.shell || sessionOf(p.key)?.term?.id === p.shell) return null;
  return state.sessions.find((s) => s.term?.id === p.shell && tmuxLive(s))?.key ?? null;
};
window.addEventListener('live-state', () => {
  const keys = deck.map((p) => paneHeir(p) ?? (p.term?.live || !p.shell || tmuxLive(sessionOf(p.key)) ? p.key : null)); // null: 끊긴 채 · 다른 페이지에서 끝난 터미널
  if (keys.join() === keysOf(deck).join()) return;
  const at = panes[paneAt], held = Boolean(paneHeir(at)) && paneHeld(at);
  paneLay(keys.filter(Boolean));
  if (held) paneOn(panes[paneAt], true); // 같은 tmux 창이라 이어서 쳐도 다른 곳으로 가지 않는다
});

// ＋(세션 추가) → 고르는 창: 살아 있는 tmux 세션 중 아직 안 연 것. 고른 뒤에야 칸이 는다(open-session)
const pickDlg = $('#pick-dlg'), pickList = $('#pick-list');
function pickPaint() {
  const at = pickList.contains(document.activeElement) ? document.activeElement.dataset.open : null;
  const free = ordered((state?.sessions ?? []).filter((s) => tmuxLive(s) && !deck.some((p) => p.key === s.key)));
  const html = free.map((s) => `<button type="button" class="pick" data-open="${esc(s.key)}">${kmark(s.tool)}<b>${lockMark(s)}${esc(s.title)}</b><span class="pick-st"><span class="dot-s ${s.status}"></span>${STATUS_KO[s.status]}</span></button>`).join('') || emptyLine(t('No other tmux sessions running'));
  if (setHtml(pickList, html) && at) [...pickList.querySelectorAll('.pick')].find((b) => b.dataset.open === at)?.focus(); // 다시 그려도 키보드 자리는 그대로
}
pickList.addEventListener('click', (e) => { const b = e.target.closest('.pick'); if (b) { modalOpener.delete(pickDlg); pickDlg.close(); paneNew = b.dataset.open; openSession(paneNew); } }); // 골랐으면 늦게 온 닫힘이 새 터미널의 초점을 ＋ 로 되가져가지 않게
$('#tv-add').addEventListener('click', (e) => { pickPaint(); openModal(pickDlg, e.currentTarget); });
for (const ev of ['live-state', 'pane-page']) window.addEventListener(ev, () => { if (pickDlg.open) pickPaint(); });
pickDlg.addEventListener('click', (e) => {
  const b = e.target.closest('[data-new-pane]');
  if (!b) return;
  modalOpener.delete(pickDlg); pickDlg.close(); // 늦게 온 닫힘이 새 창의 초점을 ＋ 로 가져가지 않게
  const opener = $('#tv-add'), made = (key) => { paneNew = key; };
  if (b.dataset.newPane === 'term') { opener.focus(); spawnNow({ kind: 'term' }, made); return; } // 고를 것이 없다
  const s = sessionOf(panes[paneAt]?.key); // 직전에 누른 칸의 폴더를 채운다
  openSpawn({ cwd: s && !sealed(s) ? s.cwd : '', opener, made });
});
