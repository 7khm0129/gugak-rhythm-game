// 채보 로딩 (SPEC 4.5)
// 파일: data/charts/{stageId}.json
// 노트 시간 t는 영상 시각(초, 영상 처음 기준). BPM이나 박 단위를 쓰지 않는다.
// 파일이 없으면 null을 돌려주고, 플레이 화면은 자유 연주 모드로 동작한다.
//
// 채보 목록: data/charts/index.json 의 "charts" 배열에 있는 스테이지만 채보 파일을 요청한다.
// (없는 파일을 요청하면 배포본 콘솔에 404 에러가 찍히기 때문)
// 새 채보를 넣을 때는 파일을 넣고 index.json의 charts에 스테이지 id를 추가한다.

async function listAvailableCharts() {
  try {
    const res = await fetch('data/charts/index.json', { cache: 'no-cache' });
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.charts) ? json.charts : [];
  } catch {
    return [];
  }
}

export async function loadChart(stageId, laneCount = 6) {
  const available = await listAvailableCharts();
  if (!available.includes(stageId)) return null;
  let json;
  try {
    const res = await fetch(`data/charts/${stageId}.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    json = await res.json();
  } catch {
    return null;
  }
  return normalizeChart(json, laneCount);
}

// 채보를 게임이 쓰기 좋은 형태로 바꾼다.
// - chord(여러 레인 동시치기)는 레인마다 하나씩 tap 노트로 펼치고 chord 표시를 남긴다.
// - 잘못된 노트(시간·레인 이상)는 건너뛴다.
// - 시간순으로 정렬한다.
export function normalizeChart(json, laneCount = 6) {
  const notes = [];
  const isValidLane = (lane) => Number.isInteger(lane) && lane >= 0 && lane < laneCount;

  (json?.notes || []).forEach((raw, index) => {
    const t = Number(raw.t);
    if (!Number.isFinite(t)) return;
    if (raw.type === 'chord') {
      const lanes = Array.isArray(raw.lane) ? raw.lane : [raw.lane];
      lanes.filter(isValidLane).forEach((lane) => {
        notes.push({ t, lane, type: 'tap', dur: 0, chord: true, chordId: index });
      });
      return;
    }
    if (!isValidLane(raw.lane)) return;
    const dur = Number(raw.dur);
    if (raw.type === 'hold' && Number.isFinite(dur) && dur > 0) {
      notes.push({ t, lane: raw.lane, type: 'hold', dur, chord: false });
    } else {
      notes.push({ t, lane: raw.lane, type: 'tap', dur: 0, chord: false });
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
