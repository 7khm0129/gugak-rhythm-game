// 작업 내용 자동 저장 (localStorage). 접근은 try/catch로 감싼다 (SPEC 7장).
// 브라우저를 닫거나 새로고침해도 이어서 작업할 수 있게, 편집할 때마다 잠시 뒤 저장한다.

const AUTOSAVE_KEY = 'gugak-rhythm.chartEditor.autosave.v1';
const SAVE_DELAY_MS = 400;

let timer = 0;

export function readAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && data.chart ? data : null;
  } catch {
    return null;
  }
}

// data: { chart: {...4.5 형식에 가까운 편집 데이터}, cursorVideo, savedAt }
export function scheduleAutosave(getData) {
  clearTimeout(timer);
  timer = setTimeout(() => writeAutosave(getData()), SAVE_DELAY_MS);
}

export function writeAutosave(data) {
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ ...data, savedAt: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}

export function clearAutosave() {
  clearTimeout(timer);
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch { /* 무시 */ }
}
