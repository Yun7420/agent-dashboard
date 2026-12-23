// 붙여넣은 · 끌어 놓은 파일 올리기 — 터미널 창(28-term.js)이 저장된 경로를 터미널에 넣는다
// 붙여넣은 화면 캡처는 모두 image.png 라 서로 구분되는 이름으로
const pastedFiles = (dt) => [...(dt?.files ?? [])].map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${Date.now()}-${i}.${f.type.split('/')[1] || 'png'}`, { type: f.type })));
// 파일 하나를 올리고 저장된 경로를 받는다
async function uploadFile(f) {
  const res = await apiFetch(`/api/upload?name=${encodeURIComponent(f.name || 'pasted.png')}`, { method: 'POST', body: f });
  if (!res.ok) throw new Error((await res.text()) || t('Upload failed'));
  return (await res.json()).path;
}
