// 채보 파일 읽기·쓰기 (SPEC 4.5, 4.7)
// 읽을 수 있는 형식
//   1) 채보 형식: { stageId, version, offsetMs, section, timing, beats, notes }  (초안·완성 채보)
//   2) 녹화 파일 형식: { stageId, playbackRate, beats, notes }  ({stageId}-beats.json)
//      - beats가 숫자 배열인 예전 녹화 파일(#4)과 { t } / { t, dur } 객체 배열(#6 이후) 모두 지원
//      - notes에 chord(레인 배열)가 있는 예전 녹화 파일도 지원
// 편집기 안에서는 chord를 레인별 tap으로 펼쳐서 다루고, 저장할 때 같은 시각의 tap을 다시 chord로 묶는다.

import { normalizeSection, NOTE_SOUNDS } from '../engine/chart.js';
import { MIN_BPM, MAX_BPM } from './timingMath.js';

export const LANE_COUNT = 6;
// 편집기가 직접 다루는 항목. 그 밖의 항목(예: 초안의 meta)은 extras로 보존했다가 저장할 때 다시 넣는다.
const KNOWN_KEYS = new Set(['stageId', 'version', 'offsetMs', 'section', 'timing', 'beats', 'notes', 'playbackRate', 'difficulty']);

// timing 한 줄 검사: t ≥ 0, BPM 범위, 마디당 박 수 1~32
export function normalizeTimingEntry(raw) {
  const t = Number(raw?.t);
  const bpm = Number(raw?.bpm);
  const bpmCount = Math.round(Number(raw?.beatsPerMeasure ?? 4));
  if (!Number.isFinite(t) || t < 0) return null;
  if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) return null;
  return { t, bpm, beatsPerMeasure: bpmCount >= 1 && bpmCount <= 32 ? bpmCount : 4 };
}
const round3 = (x) => Math.round(x * 1000) / 1000;
const isValidLane = (lane) => Number.isInteger(lane) && lane >= 0 && lane < LANE_COUNT;

// 파일 JSON → 편집기용 데이터 (id는 아직 없음)
export function parseChartFile(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.notes) && !Array.isArray(json.beats)) {
    throw new Error('채보 파일 형식이 아닙니다. (notes 또는 beats가 없음)');
  }
  const isRecording = 'playbackRate' in json && !('version' in json);

  const beats = [];
  for (const raw of json.beats || []) {
    const t = Number(typeof raw === 'number' ? raw : raw?.t);
    if (!Number.isFinite(t)) continue;
    const dur = Number(raw?.dur);
    beats.push(Number.isFinite(dur) && dur > 0 ? { t, dur } : { t });
  }

  // 노트의 sound(장구 키음, SPEC 4.5)는 그대로 보존한다. chord를 펼친 tap들은 모두 같은 sound를 가진다.
  const withSound = (note, raw) => (NOTE_SOUNDS.includes(raw.sound) ? { ...note, sound: raw.sound } : note);
  const notes = [];
  for (const raw of json.notes || []) {
    const t = Number(raw?.t);
    if (!Number.isFinite(t)) continue;
    if (raw.type === 'chord' || Array.isArray(raw.lane)) {
      const lanes = Array.isArray(raw.lane) ? raw.lane : [raw.lane];
      for (const lane of new Set(lanes)) if (isValidLane(lane)) notes.push(withSound({ t, lane, type: 'tap' }, raw));
      continue;
    }
    if (!isValidLane(raw.lane)) continue;
    const dur = Number(raw.dur);
    notes.push(withSound(raw.type === 'hold' && Number.isFinite(dur) && dur > 0
      ? { t, lane: raw.lane, type: 'hold', dur }
      : { t, lane: raw.lane, type: 'tap' }, raw));
  }

  const timing = (Array.isArray(json.timing) ? json.timing : [])
    .map(normalizeTimingEntry).filter(Boolean).sort((a, b) => a.t - b.t);

  const extras = {};
  for (const [key, value] of Object.entries(json)) if (!KNOWN_KEYS.has(key)) extras[key] = value;

  return {
    sourceFormat: isRecording ? 'recording' : 'chart',
    stageId: typeof json.stageId === 'string' ? json.stageId : null,
    // 난이도: 파일에 적힌 그대로 (id "easy" 또는 이름 "쉬움"). 편집기가 index.json으로 id를 찾는다.
    difficulty: typeof json.difficulty === 'string' && json.difficulty ? json.difficulty : null,
    version: Number.isInteger(json.version) && json.version >= 0 ? json.version : 0,
    offsetMs: Number(json.offsetMs) || 0,
    section: normalizeSection(json.section),
    timing,
    beats,
    notes,
    extras,
  };
}

// 편집기 데이터 → SPEC 4.5 형식 (notes 시간순, 같은 시각의 tap 여러 개는 chord로 묶음)
export function serializeChart({ stageId, version, offsetMs, section, timing, beats, notes, extras, difficulty }) {
  const out = { stageId, version, offsetMs: offsetMs || 0 };
  if (timing?.length) {
    out.timing = [...timing].sort((a, b) => a.t - b.t).map((s) => ({
      t: round3(s.t), bpm: Math.round(s.bpm * 1000) / 1000, beatsPerMeasure: s.beatsPerMeasure,
    }));
  }
  if (section && (section.startSec != null || section.endSec != null)) {
    out.section = {};
    if (section.startSec != null) out.section.startSec = round3(section.startSec);
    if (section.endSec != null) out.section.endSec = round3(section.endSec);
  }
  if (beats.length) {
    out.beats = [...beats].sort((a, b) => a.t - b.t)
      .map((b) => (b.dur ? { t: round3(b.t), dur: round3(b.dur) } : { t: round3(b.t) }));
  }

  // 같은 시각(1ms 단위)의 tap을 모아 chord로 만든다. sound는 묶음 안에서 처음 나온 것을 붙인다
  // (같은 시각에는 sound가 한 노트에만 붙는 규칙, SPEC 4.5).
  const tapsByTime = new Map();
  const result = [];
  const addSound = (note, sound) => (sound ? { ...note, sound } : note);
  for (const n of notes) {
    const t = round3(n.t);
    if (n.type === 'hold') {
      result.push(addSound({ t, lane: n.lane, type: 'hold', dur: round3(n.dur) }, n.sound));
    } else {
      if (!tapsByTime.has(t)) tapsByTime.set(t, { lanes: new Set(), sound: null });
      const group = tapsByTime.get(t);
      group.lanes.add(n.lane);
      if (!group.sound && n.sound) group.sound = n.sound;
    }
  }
  for (const [t, group] of tapsByTime) {
    const lanes = [...group.lanes].sort((a, b) => a - b);
    result.push(addSound(lanes.length > 1 ? { t, lane: lanes, type: 'chord' } : { t, lane: lanes[0], type: 'tap' }, group.sound));
  }
  const firstLane = (n) => (Array.isArray(n.lane) ? n.lane[0] : n.lane);
  result.sort((a, b) => a.t - b.t || firstLane(a) - firstLane(b));
  out.notes = result;
  // 편집기가 모르는 항목은 그대로 돌려놓는다 (예: 초안의 meta)
  for (const [key, value] of Object.entries(extras || {})) if (!(key in out)) out[key] = value;
  if (difficulty) out.difficulty = difficulty;
  return out;
}

// 브라우저 다운로드
export function downloadJson(fileName, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
