// 실시간 읽기 공유(본체 화면): 세션 패널 ⋯ 「공유…」 → 창 하나가 세 모습 — cloudflared 가 없으면 설치 안내,
// 있으면 방식(초대한 사람만 · 게시) · 시간(15분 · 1시간 · 4시간) 고르기, 켜진 뒤엔 링크 · 남은 시간 · 보는 사람 수 · 「공유 끄기」.
// 공유 중에는 머리줄에 늘 보이는 「공유 중」 표시(누르면 이 창) — 꺼졌는지 · 켜져 있는지 모르고 지나가지 않게.
// 동시에 공유는 하나 — 다른 세션을 공유 중이면 창이 먼저 알리고, 「그 공유 끄고 공유」 로만 바꾼다. 서버 쪽은 lib/share-api.mjs
let share = null; // GET /api/share 결과 + fetchedAt(남은 시간 계산용)
let shareFor = null; // 창이 다루는 세션 열쇠
let sharePoll = null;
let shareStarting = false; // 링크를 만드는 중 — 이때 창을 닫으면(취소 · ✕ · Esc) 서버에 끄기를 보내 켜지지 않게

// 서버 시계 기준 남은 ms(받은 뒤 흐른 시간만큼 빼서 — 이 화면은 5초마다만 묻는다)
const shareLeftMs = () => (share?.on ? share.expiresAt - share.now - (Date.now() - share.fetchedAt) : 0);
const shareLeftText = () => { const ms = shareLeftMs(); return ms < 60_000 ? t('Under a minute left') : t('{n} min left', { n: Math.ceil(ms / 60_000) }); };
// 링크가 나온 뒤 30초는 「준비 중」: 빠른 터널 주소가 퍼지기 전에 열면 휴대폰 DNS 가 「없는 주소」를 한동안 기억해 안 열렸다(2026-12-02 실사용).
// 서버 시계 기준(startedAt · now)으로 세고, 바깥으로 확인 요청은 하지 않는다. 복사는 그대로 누를 수 있다
const SHARE_READY_MS = 30_000;
const shareReadyLeft = () => (share?.on && share.startedAt ? share.startedAt + SHARE_READY_MS - share.now - (Date.now() - share.fetchedAt) : 0);
let shareTick = null;
function renderShareReady() {
  const left = shareReadyLeft();
  const el = $('#shd-ready');
  el.textContent = left > 0 ? t('Getting ready — open it in about {s}s', { s: Math.ceil(left / 1000) }) : t('Ready to open');
  el.classList.toggle('wait', left > 0);
  clearTimeout(shareTick);
  if (left > 0 && $('#share-dlg').open) shareTick = setTimeout(renderShareReady, 1000);
}
const shareErr = (err) => { try { return JSON.parse(err.message); } catch { return { error: err.message }; } };

async function loadShare(refresh = false) {
  clearTimeout(sharePoll);
  try {
    share = { ...JSON.parse(await api(`/api/share${refresh ? '?refresh' : ''}`)), fetchedAt: Date.now() };
  } catch { /* 로그인 필요 등 — 다음 열 때 다시 */ }
  renderSharePill();
  if ($('#share-dlg').open) renderShareDlg();
  if (share?.on || $('#share-dlg').open) sharePoll = setTimeout(loadShare, 5000); // 켜져 있을 때 · 창이 열려 있을 때만 묻는다
}

function renderSharePill() {
  const pill = $('#share-pill');
  pill.hidden = !share?.on;
  if (!share?.on) return;
  $('#share-left').textContent = shareLeftText();
  pill.title = t('Sharing {title} — click to manage', { title: shareName(share) });
  pill.setAttribute('aria-label', pill.title);
}

const sessionTitle = (key) => state?.sessions?.find((s) => s.key === key)?.title ?? key ?? '';

// 대시보드 보기 공유는 shareFor = DASH(세션 열쇠 대신). 이름은 「대시보드(보기 전용)」
const DASH = '__dash';
const shareName = (sh) => (sh?.kind === 'dash' ? t('Dashboard (view only)') : sh?.title ?? '');
// 「이렇게 보여요」: 대시보드 공유를 켜기 전에 보일 세션(이름 · 폴더)과 잠겨서 가려질 수 — 줄마다 「잠그기」(23-lock.js 가 [data-lock-key] 를 받음)
function renderDashPreview() {
  const live = (state?.sessions ?? []).filter((x) => x.status !== 'ended');
  const shown = live.filter((x) => !x.locked), hiddenN = live.length - shown.length;
  $('#shd-preview').hidden = shareFor !== DASH;
  if (shareFor !== DASH) return;
  $('#shd-preview-list').innerHTML = shown.map((x) => `<li><span class="pv-t">${esc(x.title)}</span><span class="pv-f">${esc(x.project)}</span><button type="button" class="ghost" data-lock-key="${esc(x.key)}">${t('Lock')}</button></li>`).join('') || `<li class="empty">${t('None')}</li>`;
  $('#shd-preview-locked').textContent = t('{n} locked sessions are hidden (status dot only)', { n: hiddenN });
}

function renderShareDlg() {
  const cf = share?.cloudflared;
  const live = Boolean(share?.on && (share.kind === 'dash' ? shareFor === DASH : share.key === shareFor));
  $('#shd-install').hidden = !cf || cf.installed;
  $('#shd-form').hidden = !cf?.installed || live;
  $('#shd-live').hidden = !live;
  $('#shd-safety').hidden = !cf?.installed; // 「어떻게 보호되나요?」 — 고르기 · 켜진 뒤에(설치 안내엔 없음)
  if (cf && !cf.installed) {
    $('#shd-cmd').textContent = cf.installCmd;
    $('#shd-url').href = cf.installUrl;
  }
  if (!$('#shd-form').hidden) {
    $('#shd-sess').textContent = shareFor === DASH ? t('Dashboard (view only)') : t('Session: {title}', { title: sessionTitle(shareFor) });
    renderDashPreview();
    const other = Boolean(share?.on);
    $('#shd-busy').hidden = !other;
    if (other) $('#shd-busy').textContent = t('Another session is being shared ({title}). Starting this one stops that share.', { title: shareName(share) });
    $('#shd-start').textContent = other ? t('Stop it and share') : t('Start sharing');
    syncShareMode();
  }
  if (live) {
    $('#shd-live-sess').textContent = share.kind === 'dash' ? t('Dashboard (view only)') : t('Session: {title}', { title: share.title });
    $('#shd-link').value = share.link;
    $('#shd-invite-note').hidden = share.mode !== 'invite'; // Cloudflare 이메일 인증은 초대 모드에만
    renderShareReady();
    $('#shd-pin-box').hidden = share.mode !== 'pin';
    $('#shd-pin').textContent = share.pin ?? '';
    $('#shd-frozen').hidden = !share.frozen; // 전체로 많이 틀려 새 입장을 얼림 — 「새 PIN 발급」 또는 「공유 끄기」는 주인이
    const how = share.mode === 'invite' ? t('Email invite · {list}', { list: share.emails.join(', ') }) : t('Link + PIN');
    $('#shd-stat').textContent = `${shareLeftText()} · ${t('{n} viewers', { n: share.viewers })} · ${how}`;
    // 보는 사람 목록(공유 창에만): PIN 입장 닉네임은 「직접 입력」, 이메일 초대는 Cloudflare 가 인증한 이메일에 ✓ — 글자로만 넣는다(textContent)
    const who = (share.viewerList ?? []).map((v) => (v.kind === 'email' ? `✓ ${v.name}` : `${v.kind === 'anon' ? t('Anonymous {n}', { n: v.anon }) : v.name} ${t('(typed)')}`));
    $('#shd-viewers').textContent = who.length ? t('Viewers: {list}', { list: who.join(', ') }) : '';
    window.onShareRender?.(); // 내보내기 · 커서 함께 보기(뒤 번호 24-cursor.js 가 건다 — 앞 파일이 뒤 파일 함수를 직접 부르지 않게)
  }
}

// 초대 모드일 때만 이메일 칸
function syncShareMode() {
  const invite = $('#shd-form').querySelector('input[name="shd-mode"]:checked').value === 'invite';
  $('#shd-emails').hidden = $('#shd-emails-l').hidden = !invite;
}
$('#shd-form').addEventListener('change', (e) => { if (e.target.name === 'shd-mode') syncShareMode(); });

function openShareDlg(key) {
  shareFor = key;
  $('#shd-msg').textContent = '';
  openModal($('#share-dlg'));
  renderShareDlg();
  loadShare(); // 지금 상태 · cloudflared 를 다시 묻는다(창이 열려 있는 동안 5초마다)
}
$('#share-open').addEventListener('click', () => { if (selected) openShareDlg(selected); });
$('#share-pill').addEventListener('click', () => { if (share?.on) openShareDlg(share.kind === 'dash' ? DASH : share.key); });
$('#share-dash-open').addEventListener('click', () => openShareDlg(DASH));

$('#shd-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = $('#shd-form').querySelector('input[name="shd-mode"]:checked').value;
  const emails = mode === 'invite' ? $('#shd-emails').value.split(/[\s,;]+/).filter(Boolean) : [];
  const btn = $('#shd-start');
  btn.disabled = true;
  shareStarting = true;
  $('#shd-msg').textContent = t('Creating the link… (a few seconds)');
  // Cloudflare 가 잠깐 바쁘면 서버가 다시 시도한다(최대 3번) — 그동안 1초마다 몇 번째인지 보여 준다
  const retryTick = setInterval(async () => {
    try { const st = JSON.parse(await api('/api/share')); if (st.retry && shareStarting) $('#shd-msg').textContent = t('Cloudflare is briefly busy — retrying ({n}/{of})', st.retry); } catch { /* 다음에 */ }
  }, 1000);
  try {
    const what = shareFor === DASH ? { kind: 'dash' } : { key: shareFor };
    const r = JSON.parse(await api('/api/share/start', { ...what, mode, emails, minutes: Number($('#shd-min').value), replace: Boolean(share?.on) }));
    share = { ...r, cloudflared: share?.cloudflared, fetchedAt: Date.now() };
    $('#shd-msg').textContent = '';
  } catch (err) {
    const j = shareErr(err);
    $('#shd-msg').textContent = j.error ?? '';
    if (j.code === 'no-cloudflared') await loadShare(true);
  } finally {
    clearInterval(retryTick);
    btn.disabled = false;
    shareStarting = false;
  }
  loadShare();
});

$('#shd-stop').addEventListener('click', async () => {
  try { await api('/api/share/stop', {}); toast(t('Sharing stopped')); } catch (err) { toast(shareErr(err).error); }
  $('#share-dlg').close();
  loadShare();
});

async function copyShare(text, ok) {
  try { await navigator.clipboard.writeText(text); toast(ok); } catch { toast(t('Could not copy')); }
}
$('#shd-copy').addEventListener('click', () => copyShare(share?.link ?? '', t('Link copied')));
$('#shd-copy-pin').addEventListener('click', () => copyShare(share?.pin ?? '', t('PIN copied')));
$('#shd-new-pin').addEventListener('click', async () => {
  try { share = { ...JSON.parse(await api('/api/share/new-pin', {})), cloudflared: share?.cloudflared, fetchedAt: Date.now() }; toast(t('New PIN issued — send it to viewers again')); } catch (err) { toast(shareErr(err).error); }
  renderShareDlg();
});
// 팀원에게 보낼 메시지: 링크 · 만료 · 안내만 — PIN 은 넣지 않는다(링크와 다른 곳으로 따로 전하게)
function shareMessage(s) {
  const time = new Date(s.expiresAt - s.now + s.fetchedAt).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  return [t('I\'m sharing an Agent Dashboard session (read-only).'), t('Link: {link}', { link: s.link }), t('Expires: {time}', { time }),
    s.mode === 'pin' ? t('I\'ll send the PIN separately.') : t('Sign in with the email I invited.'), t('It may not open for the first 30 seconds or so.'),
    t('If a page asks for an ID and password, don\'t enter anything — open the link again.')].join('\n');
}
$('#shd-copy-msg').addEventListener('click', () => { if (share?.on) copyShare(shareMessage(share), t('Message copied — send the PIN separately')); });
$('#shd-copy-cmd').addEventListener('click', () => copyShare($('#shd-cmd').textContent, t('Command copied')));
$('#shd-recheck').addEventListener('click', async () => {
  await loadShare(true);
  if (!share?.cloudflared?.installed) toast(t('Still not found — install it, then check again'));
});
$('#share-dlg').addEventListener('close', () => {
  if (shareStarting) api('/api/share/stop', {}).then(() => toast(t('Sharing stopped')), () => {}); // 켜는 중에 닫음 = 취소(lib/share-api.mjs 가 터널이 뜨자마자 정리)
  if (!share?.on) clearTimeout(sharePoll);
});

loadShare();
