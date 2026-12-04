// 세션 이름 바꾸기(세션 정보 창): 저장하면 서버가 그 tmux 세션에 /rename 을 보낸다(lib/commands.mjs rename) — 대시보드만의 별명은 없다.
// 보낸 뒤 새 이름이 목록(기록의 custom-title.json)에 보일 때까지 「바꾸는 중」을 둔다 — 작업 중에도 바로 바뀐다(2.1.323 실측, 대기열에 두지 않음).
// 막는 일(빈 이름 · 줄바꿈 · 제어 문자 · 60자 · 잠긴 세션 · tmux 밖)은 서버가 다시 본다 — 여기서는 미리 알려 주기만
const RENAME_WAIT_MS = 2 * 60_000; // 보통 2~4초(다음 틱) — 그래도 안 바뀌면 「바꾸는 중」을 거둔다(실패를 계속 기다리는 것처럼 보이지 않게)
const renaming = new Map(); // 세션 key → { name, at }
let renameKey = null; // 칸이 지금 보여 주는 세션(다른 세션을 고르면 칸을 그 세션 이름으로)

const renameSel = () => state?.sessions?.find((s) => s.key === selected) ?? null;
// 고칠 수 없는 이유(없으면 '') — 서버 거절 문구와 같은 뜻
function renameBlock(s) {
  if (sealed(s)) return t('Locked session — unlock it to rename');
  if (s.tool !== 'claude') return t('Only Claude Code sessions can be renamed');
  if (!s.tmux) return t('Only sessions started in tmux can be renamed here');
  if (s.status === 'ended') return t('This session has ended');
  return '';
}

function syncRename() {
  const s = renameSel();
  const input = $('#d-name');
  if (!s) return;
  const p = renaming.get(s.key);
  if (p && (s.title === p.name || Date.now() - p.at > RENAME_WAIT_MS)) renaming.delete(s.key); // 기록에 새 이름이 보이면(또는 너무 오래면) 끝
  if (renameKey !== s.key || (document.activeElement !== input && !input.dataset.dirty)) {
    renameKey = s.key;
    input.value = s.title ?? '';
    delete input.dataset.dirty;
  }
  const block = renameBlock(s);
  input.readOnly = Boolean(block);
  const name = input.value.trim();
  const waiting = s.status === 'waiting';
  $('#d-name-save').hidden = Boolean(block);
  $('#d-name-save').disabled = !name || name === s.title || waiting;
  const pend = renaming.get(s.key);
  // 한 줄 안내: 고칠 수 없는 이유 → 바꾸는 중 → 승인 대기 → (고치는 중이면) 저장 전 주의
  const [text, warn] = block ? [block, false]
    : pend ? [t('Renaming to "{name}"…', { name: pend.name }), false]
    : waiting ? [t('Approve or deny first'), false]
    : name && name !== s.title ? [t('Sessions that message this one by name (SendMessage) may lose the connection'), true]
    : ['', false];
  $('#d-name-note').textContent = text;
  $('#d-name-note').hidden = !text;
  $('#d-name-note').classList.toggle('warn', warn);
}

$('#d-name').addEventListener('input', () => { $('#d-name').dataset.dirty = '1'; syncRename(); });
$('#d-name').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !$('#d-name').dataset.dirty) return;
  e.stopPropagation(); // 고치던 글만 되돌리고 창은 그대로
  delete $('#d-name').dataset.dirty;
  $('#d-name').blur();
  renameKey = null;
  syncRename();
});
$('#d-rename').addEventListener('submit', async (e) => {
  e.preventDefault();
  const s = renameSel();
  const name = $('#d-name').value.trim();
  if (!s || renameBlock(s) || !name || name === s.title) return;
  $('#d-name-save').disabled = true;
  try {
    await api('/api/cmd/rename', { key: s.key, name });
    renaming.set(s.key, { name, at: Date.now() });
    delete $('#d-name').dataset.dirty;
    $('#d-name').blur();
  } catch (err) { toast(err.message); }
  syncRename();
});
$('#d-info-btn').addEventListener('click', syncRename); // 12-panel.js 가 창을 연 뒤
setInterval(() => { if ($('#d-meta').classList.contains('show') || renaming.size) syncRename(); }, 1000);
