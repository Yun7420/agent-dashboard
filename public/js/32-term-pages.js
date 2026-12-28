// 터미널 창의 페이지 넘기기: 칸들 아래의 「‹ 1/2 ›」(화살표와 지금 위치). 한 페이지뿐이면 없다.
// 넘기는 일은 paneLay(29-term-split.js)가 한다 — 앞 페이지는 보기만 끊고, 새 페이지의 칸만 연결한다
const tvTurn = { '#tv-prev': -1, '#tv-next': 1 };
window.addEventListener('pane-page', () => {
  const last = pageOf(deck.length - 1);
  $('#tv-nav').hidden = !last;
  for (const [q, step] of Object.entries(tvTurn)) $(q).disabled = pageAt + step < 0 || pageAt + step > last;
  $('#tv-page').textContent = last ? `${pageAt + 1}/${last + 1}` : '';
});
for (const [q, step] of Object.entries(tvTurn)) $(q).addEventListener('click', () => {
  paneLay(keysOf(deck), pageAt + step);
  if ($(q).disabled) $(step < 0 ? '#tv-next' : '#tv-prev').focus(); // 끝 페이지면 누르던 화살표가 꺼진다 — 키보드 자리는 반대쪽으로
});
