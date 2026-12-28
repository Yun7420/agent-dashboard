// 세션 CPU · 메모리 글(다음 계획 6) — 조직도 노드(03-graph) · 터미널 · 읽기 창 머리(06-history renderInfo)가 같이 쓴다. 목록은 세션을 알아보는 곳이라 넣지 않는다.
// 세션 값은 코어 하나 = 100%(활성 상태 보기와 같음). 자식 이름은 서버가 실행 파일 이름만 보낸다 — 글은 그대로 돌려주고, 넣는 쪽이 esc
const fmtMem = (b) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)}GB` : `${Math.round(b / 2 ** 20)}MB`);
// 조직도 카드의 「12% · 410MB」 한 줄: 떠 있고 첫 측정이 끝난 세션만(종료 · CPU null 은 줄 없음). 무거우면(두 번 연속, lib/proc-load) 그 숫자만 강조
const nodeLoad = (s) => (s.load && s.status !== 'ended' && s.load.cpu != null ? { cpu: `${s.load.cpu}%`, mem: fmtMem(s.load.mem), hot: s.load.hot ?? null, tip: t('CPU {c}% (one core = 100%) · Memory {m}', { c: s.load.cpu, m: fmtMem(s.load.mem) }) } : null);
// 창 머리 제목 옆 「CPU 6% · 메모리 317MB」: 노드와 같은 값 · 같은 강조, 바뀔 때만 고친다. 말풍선에 자식 수 · 가장 무거운 자식
function renderLoad(el, s) {
  const n = nodeLoad(s);
  el.hidden = !n;
  if (!n) return;
  const part = (k, name) => `<span class="${n.hot === k ? 'hot' : ''}">${name} ${n[k]}</span>`;
  setHtml(el, `${part('cpu', 'CPU')} <span>· ${part('mem', t('Memory'))}</span>`); // 가운뎃점은 메모리와 한 덩어리 — 좁아서 메모리가 가려지면 같이 가려진다
  const l = s.load, top = l.top ? ` · ${t('heaviest child')} ${l.top.name}${l.top.cpu != null ? `(${l.top.cpu}%)` : ''}` : '';
  el.dataset.tip = `${t('{n} child processes', { n: l.kids })}${top}\n${t('One core = 100% (same as Activity Monitor). Includes child processes such as tests, builds and dev servers')}`;
}
