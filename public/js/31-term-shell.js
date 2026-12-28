// 일반 터미널(대시보드에서 연 셸, lib/term-sessions.mjs)과 터미널 창의 칸:
// ① 셸에서 claude 를 켜면 그 창은 claude 세션 하나로 보이고, 끝나면 터미널로 돌아온다 — 보던 칸이 새 주인을 따라가게
// ② 고르는 창(＋)의 「+ 새 작업」 「+ 새 터미널」: 만든 세션을 고르던 자리에 더한다
const paneHeir = (p) => {
  if (!p.shell || sessionOf(p.key)?.term?.id === p.shell) return null;
  return state.sessions.find((s) => s.term?.id === p.shell && tmuxLive(s))?.key ?? null;
};
window.addEventListener('live-state', () => {
  if (!panes.some(paneHeir)) return;
  const at = panes[paneAt], held = Boolean(paneHeir(at)) && paneHeld(at);
  paneLay(panes.map((p) => paneHeir(p) ?? p.key));
  if (held) paneOn(panes[paneAt], true); // 같은 tmux 창이라 이어서 쳐도 다른 곳으로 가지 않는다
});

pickDlg.addEventListener('click', (e) => {
  const b = e.target.closest('[data-new-pane]');
  if (!b) return;
  modalOpener.delete(pickDlg); pickDlg.close(); // 늦게 온 닫힘이 새 창의 초점을 ＋ 로 가져가지 않게
  const opener = $('#tv-add'), made = (key) => { paneNew = key; };
  if (b.dataset.newPane === 'term') { opener.focus(); spawnNow({ kind: 'term' }, made); return; } // 고를 것이 없다
  const s = sessionOf(panes[paneAt]?.key); // 직전에 누른 칸의 폴더를 채운다
  openSpawn({ cwd: s && !sealed(s) ? s.cwd : '', opener, made });
});
