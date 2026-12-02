// 넓은 화면 대시보드 보기의 4545 모양 조각(dash.js 다음에 불러옴 — dashSnap · isWide · lockedHtml · dashUsage · focus 를 쓴다):
// 머리줄(로고 · 「대시보드(보기 전용)」 · 컴퓨터 전체 CPU/메모리 칩 · 남은 시간 · 보는 사람) · 왼쪽 세션 목록(카드 · 맨 아래 「잠긴 세션 N개」) ·
// 조직도 위 상태 칩(누를 수 없음) · 아래 사용 한도 띠. 읽기 전용 — 검색 · 새 작업 · ⋯ · 정렬 · 끌기 없음. 글은 모두 esc
const WIDE_ST = [['waiting', 'Needs approval'], ['working', 'Working'], ['idle', 'Idle']];
const gbOf = (b, whole) => (whole ? String(Math.round(b / 2 ** 30)) : (b / 2 ** 30).toFixed(1)); // 본체 머리 칩과 같은 꼴(13.7/16GB)
function agoText(at) {
  const s = Math.max(0, Math.round((Date.now() + skew - Date.parse(at)) / 1000));
  if (!Number.isFinite(s)) return '';
  return s < 60 ? t('{n}s ago', { n: s }) : s < 3600 ? t('{n}m ago', { n: Math.floor(s / 60) }) : t('{n}h ago', { n: Math.floor(s / 3600) });
}

function renderWide() {
  const wide = isWide();
  document.body.classList.toggle('focus', wide && Boolean(focus)); // 대화를 열었을 때만 오른쪽 칸(4545 패널처럼)
  $('sh-top').hidden = $('sh-side').hidden = !wide;
  // 남은 시간 · 보는 사람 줄은 넓은 화면에선 머리줄로 옮긴다(대화 칸이 닫혀 있어도 보이게)
  const meta = document.querySelector('.sh-meta');
  if (wide && meta.parentElement !== $('sh-top')) $('sh-top').append(meta);
  if (!wide && meta.parentElement === $('sh-top')) document.querySelector('.sh-head').insertBefore(meta, $('sh-alert'));
  if (!wide || !dashSnap) return;
  const snap = dashSnap;
  // 머리 칩: CPU 18/100% · 메모리 11.2/16GB, 압력이 주의 · 위험이면 글자 색만(본체와 같음)
  const y = snap.sys;
  $('sh-sys').hidden = !y || (y.cpu == null && !y.mem);
  if (y) {
    $('sh-sys').textContent = [`CPU ${y.cpu ?? '—'}/100%`, y.mem ? `${t('Memory')} ${gbOf(y.mem.used)}/${gbOf(y.mem.total, true)}GB` : ''].filter(Boolean).join(' · ');
    $('sh-sys').className = `sh-sys ${y.pressure === 'critical' ? 'crit' : y.pressure === 'warn' ? 'warn' : ''}`;
  }
  // 왼쪽 목록: 4545 카드(이름 · 상태 / 폴더 · 시각 · 서브 N), 고른 세션 강조, 맨 아래 잠긴 세션 한 줄
  const card = (x) => {
    const subs = x.subs ? (x.subs.running || 0) + (x.subs.done || 0) : 0;
    const st = Object.hasOwn(STATUS, x.status) ? x.status : 'idle';
    return `<button type="button" class="card ${st === 'waiting' ? 'waiting' : ''} ${x.id === focus ? 'sel' : ''}" data-sid="${esc(x.id)}">`
      + `<span class="row"><span class="title"><span class="km ${x.tool === 'codex' ? 'codex' : 'claude'}">${x.tool === 'codex' ? 'X' : 'C'}</span>${esc(x.title)}</span><span class="status ${st}"><span class="dot-s ${st}"></span>${esc(t(STATUS[st]))}</span></span>`
      + `<span class="sub">${esc(x.folder || '—')}${x.lastAt ? ` · ${esc(agoText(x.lastAt))}` : ''}${subs ? ` · ${esc(t('{n} subagents', { n: subs }))}` : ''}</span></button>`;
  };
  const locked = lockedHtml(snap.locked);
  $('sh-side').innerHTML = `${snap.sessions.map(card).join('')}${locked.n ? `<div class="card locked">${locked.html}</div>` : ''}`;
  // 상태 칩: 잠긴 세션도 상태 개수에는 들어간다(4545 와 같은 합 — 이름은 없음). 백그라운드는 작업 중에 센다(4545 와 같음)
  const count = { waiting: 0, working: 0, idle: 0 };
  const add = (st, n = 1) => { const k = st === 'background' ? 'working' : st; if (Object.hasOwn(count, k)) count[k] += n; };
  for (const x of snap.sessions) add(x.status);
  for (const [k, n] of Object.entries(snap.locked ?? {})) if (Number.isInteger(n)) add(k, n);
  $('sh-chips').innerHTML = WIDE_ST.map(([k, label]) => `<span class="chip ${count[k] ? '' : 'zero'}"><span class="dot-s ${k}"></span><span class="sl">${esc(t(label))}</span><b>${count[k]}</b></span>`).join('');
  // 아래 사용 한도 띠(4545 범례 자리)
  const usage = dashUsage(snap.usage);
  $('sh-usage').hidden = !usage;
  $('sh-usage').innerHTML = usage ? `<span class="km claude">C</span>Claude Code <span class="u">· ${esc(usage)}</span>` : '';
}
