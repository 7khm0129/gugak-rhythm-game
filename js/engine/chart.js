// 채보 로딩 (SPEC 4.5)
// 파일: data/charts/{stageId}/{difficulty}.json  (예전 위치 data/charts/{stageId}.json 도 읽음)
// 노트 시간 t는 영상 시각(초, 영상 처음 기준).
// 파일이 없으면 null을 돌려주고, 플레이 화면은 자유 연주 모드로 동작한다.
//
// 채보 목록: data/charts/index.json 에 있는 채보만 요청한다.
// (없는 파일을 요청하면 배포본 콘솔에 404 에러가 찍히기 때문)
//   새 형식: { "difficulties": [{id, label}...], "charts": { "gyeonggi": ["easy", "normal", ...] } }
//   예전 형식: { "charts": ["gyeonggi"] }  → data/charts/gyeonggi.json (난이도 없음)

// 난이도 기본 목록 (index.json에 difficulties가 없을 때)
export const DEFAULT_DIFFICULTIES = [
  { id: 'easy', label: '쉬움' },
  { id: 'normal', label: '보통' },
  { id: 'hard', label: '어려움' },
  { id: 'extreme', label: '익스트림' },
];

let indexPromise = null;

// index.json을 읽어 { difficulties, byStage: {stageId: [난이도 id]}, legacy: Set(stageId) } 로 정리
export function loadChartIndex() {
  if (!indexPromise) {
    indexPromise = (async () => {
      let json = {};
      try {
        const res = await fetch('data/charts/index.json', { cache: 'no-cache' });
        if (res.ok) json = await res.json();
      } catch { /* 목록이 없으면 채보 없음 */ }
      const difficulties = Array.isArray(json.difficulties) && json.difficulties.length
        ? json.difficulties.filter((d) => d && typeof d.id === 'string').map((d) => ({ id: d.id, label: d.label || d.id }))
        : DEFAULT_DIFFICULTIES;
      const byStage = {};
      const legacy = new Set();
      if (Array.isArray(json.charts)) {
        json.charts.forEach((id) => legacy.add(id));            // 예전 형식
      } else if (json.charts && typeof json.charts === 'object') {
        for (const [stageId, list] of Object.entries(json.charts)) {
          if (Array.isArray(list)) byStage[stageId] = list.filter((d) => typeof d === 'string');
        }
      }
      return { difficulties, byStage, legacy };
    })();
  }
  return indexPromise;
}

// 스테이지에서 고를 수 있는 난이도 목록
// → { difficulties: [{ id, label, available }], legacy: bool(난이도 없는 예전 채보), hasAny: bool }
export async function listStageDifficulties(stageId) {
  const index = await loadChartIndex();
  const available = new Set(index.byStage[stageId] || []);
  const difficulties = index.difficulties.map((d) => ({ ...d, available: available.has(d.id) }));
  const legacy = index.legacy.has(stageId);
  return { difficulties, legacy, hasAny: available.size > 0 || legacy };
}

// 난이도 id → 이름 (없으면 id 그대로)
export async function difficultyLabel(id) {
  if (!id) return null;
  const index = await loadChartIndex();
  return index.difficulties.find((d) => d.id === id)?.label || id;
}

// difficulty가 없으면 예전 위치(data/charts/{stageId}.json)를 읽는다.
export async function loadChart(stageId, difficulty = null, laneCount = 6) {
  const index = await loadChartIndex();
  let path = null;
  if (difficulty && (index.byStage[stageId] || []).includes(difficulty)) {
    path = `data/charts/${stageId}/${difficulty}.json`;
  } else if (!difficulty && index.legacy.has(stageId)) {
    path = `data/charts/${stageId}.json`;
  }
  if (!path) return null;
  let json;
  try {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) return null;
    json = await res.json();
  } catch {
    return null;
  }
  return normalizeChart(json, laneCount);
}

// 장구 키음 이름 (SPEC 4.5 노트의 sound). 이 밖의 값은 무시한다.
export const NOTE_SOUNDS = ['deong', 'kung', 'deok', 'deo', 'gideok', 'deoreoreo'];

// 채보를 게임이 쓰기 좋은 형태로 바꾼다.
// - chord(여러 레인 동시치기)는 레인마다 하나씩 tap 노트로 펼치고 chord 표시를 남긴다.
//   펼친 tap들은 같은 chordId(원래 chord 묶음 번호)와 같은 sound를 가진다.
//   → 플레이 화면은 같은 chordId 중 처음 맞힌 키에서만 키음을 한 번 낸다 (덩이 두 번 나지 않게).
// - sound(장구 키음)는 tap·hold·chord 모두 그대로 옮긴다. hold는 시작 판정 때 소리를 낸다.
// - 잘못된 노트(시간·레인 이상)는 건너뛴다.
// - 시간순으로 정렬한다.
export function normalizeChart(json, laneCount = 6) {
  const notes = [];
  const isValidLane = (lane) => Number.isInteger(lane) && lane >= 0 && lane < laneCount;

  (json?.notes || []).forEach((raw, index) => {
    const t = Number(raw.t);
    if (!Number.isFinite(t)) return;
    const sound = NOTE_SOUNDS.includes(raw.sound) ? raw.sound : null;
    if (raw.type === 'chord') {
      const lanes = Array.isArray(raw.lane) ? raw.lane : [raw.lane];
      lanes.filter(isValidLane).forEach((lane) => {
        notes.push({ t, lane, type: 'tap', dur: 0, chord: true, chordId: index, sound });
      });
      return;
    }
    if (!isValidLane(raw.lane)) return;
    const dur = Number(raw.dur);
    if (raw.type === 'hold' && Number.isFinite(dur) && dur > 0) {
      notes.push({ t, lane: raw.lane, type: 'hold', dur, chord: false, sound });
    } else {
      notes.push({ t, lane: raw.lane, type: 'tap', dur: 0, chord: false, sound });
    }
  });

  notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  return {
    stageId: json?.stageId,
    offsetMs: Number(json?.offsetMs) || 0,
    section: normalizeSection(json?.section),
    notes,
  };
}

// 재생 구간 { startSec, endSec } (SPEC 4.5, 선택 항목). 올바르지 않으면 null.
// 둘 중 하나만 있어도 된다 (없는 쪽은 영상 처음/끝).
export function normalizeSection(section) {
  if (!section || typeof section !== 'object') return null;
  const start = Number(section.startSec);
  const end = Number(section.endSec);
  const startSec = Number.isFinite(start) && start >= 0 ? start : null;
  const endSec = Number.isFinite(end) && end > 0 ? end : null;
  if (startSec == null && endSec == null) return null;
  if (startSec != null && endSec != null && endSec <= startSec) return null;
  return { startSec, endSec };
}
