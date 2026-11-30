// 편집 중인 채보 (노트·박·구간)와 선택 상태
//
// 모든 편집은 change() 또는 beginLiveChange()~endLiveChange()를 거친다.
// 그래야 편집 직전 상태가 되돌리기 기록에 남는다 (editHistory.js).
// 노트는 항상 시간순으로 정렬해 둔다 (renderer.js가 정렬된 목록을 전제로 그린다).

import { EditHistory } from './editHistory.js';
import { LANE_COUNT } from './chartFile.js';

export const MIN_HOLD_SEC = 0.05;   // 롱노트 최소 길이

export class ChartDocument {
  constructor() {
    this.stageId = null;
    this.version = 0;
    this.offsetMs = 0;
    this.section = null;      // { startSec, endSec } (영상 시각)
    this.timing = [];         // [{ id, t, bpm, beatsPerMeasure }] BPM 구간 (timingMath.js)
    this.extras = {};         // 편집기가 모르는 항목 (그대로 보존)
    this.difficulty = null;   // 파일의 difficulty 값 그대로 ("쉬움" 또는 "easy")
    this.beats = [];          // [{ id, t, dur? }]
    this.notes = [];          // [{ id, t, lane, type: 'tap'|'hold', dur? }]
    this.nextId = 1;
    this.selection = new Set();   // 선택된 노트 id
    this.history = new EditHistory();
    this.listeners = new Set();
    this.liveSnapshot = null;
  }

  get isLoaded() {
    return this.stageId != null;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    this.listeners.forEach((fn) => fn(this));
  }

  // 파일에서 읽은 데이터로 새로 시작 (되돌리기 기록도 비움)
  load(parsed) {
    this.stageId = parsed.stageId;
    this.version = parsed.version || 0;
    this.offsetMs = parsed.offsetMs || 0;
    this.section = parsed.section ? { ...parsed.section } : null;
    this.extras = { ...(parsed.extras || {}) };
    this.difficulty = parsed.difficulty || null;
    this.nextId = 1;
    this.timing = (parsed.timing || []).map((s) => ({ ...s, id: this.nextId++ }));
    this.beats = (parsed.beats || []).map((b) => ({ ...b, id: this.nextId++ }));
    this.notes = (parsed.notes || []).map((n) => ({ ...n, id: this.nextId++ }));
    this.selection.clear();
    this.history.clear();
    this.sortAll();
    this.emit();
  }

  // ----- 되돌리기용 스냅샷 -----
  snapshot() {
    return JSON.stringify({
      offsetMs: this.offsetMs, section: this.section, timing: this.timing, beats: this.beats, notes: this.notes, nextId: this.nextId,
    });
  }

  restore(snapshot) {
    const s = JSON.parse(snapshot);
    this.offsetMs = s.offsetMs;
    this.section = s.section;
    this.timing = s.timing || [];
    this.beats = s.beats;
    this.notes = s.notes;
    this.nextId = s.nextId;
    const ids = new Set(this.notes.map((n) => n.id));
    for (const id of [...this.selection]) if (!ids.has(id)) this.selection.delete(id);
  }

  // 한 번에 끝나는 편집: fn 안에서 데이터를 바꾼다
  change(fn) {
    this.history.record(this.snapshot());
    fn(this);
    this.sortAll();
    this.emit();
  }

  // 드래그처럼 여러 프레임에 걸친 편집: 시작할 때 한 번만 기록
  beginLiveChange() {
    this.liveSnapshot = this.snapshot();
    this.history.record(this.liveSnapshot);
  }

  updateLive() {
    this.sortAll();
    this.emit();
  }

  endLiveChange() {
    if (this.liveSnapshot != null && this.snapshot() === this.liveSnapshot) this.history.dropLast();   // 바뀐 게 없으면 기록 취소
    this.liveSnapshot = null;
    this.sortAll();
    this.emit();
  }

  undo() {
    const prev = this.history.undo(this.snapshot());
    if (prev == null) return false;
    this.restore(prev);
    this.emit();
    return true;
  }

  redo() {
    const next = this.history.redo(this.snapshot());
    if (next == null) return false;
    this.restore(next);
    this.emit();
    return true;
  }

  sortAll() {
    this.notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
    this.beats.sort((a, b) => a.t - b.t);
    this.timing.sort((a, b) => a.t - b.t);
  }

  // ----- BPM 구간 -----
  addTimingSegment({ t, bpm, beatsPerMeasure = 4 }) {
    if (this.timing.some((s) => Math.abs(s.t - t) < 0.001)) return null;
    const seg = { id: this.nextId++, t: Math.max(0, t), bpm, beatsPerMeasure };
    this.timing.push(seg);
    return seg;
  }

  removeTimingSegment(id) {
    this.timing = this.timing.filter((s) => s.id !== id);
  }

  timingById(id) {
    return this.timing.find((s) => s.id === id) || null;
  }

  // ----- 노트 -----
  addNote({ t, lane, type = 'tap', dur, sound }) {
    const note = { id: this.nextId++, t: Math.max(0, t), lane: clampLane(lane), type };
    if (sound) note.sound = sound;   // 장구 키음 (복사·붙여넣기 때 함께 옮김)
    if (type === 'hold') note.dur = Math.max(MIN_HOLD_SEC, dur || 0.5);
    // 같은 레인·같은 시각(1ms 이내)에 이미 노트가 있으면 추가하지 않는다
    if (this.notes.some((n) => n.lane === note.lane && Math.abs(n.t - note.t) < 0.001)) return null;
    this.notes.push(note);
    return note;
  }

  removeNotes(ids) {
    const set = new Set(ids);
    this.notes = this.notes.filter((n) => !set.has(n.id));
    for (const id of set) this.selection.delete(id);
  }

  noteById(id) {
    return this.notes.find((n) => n.id === id) || null;
  }

  selectedNotes() {
    return this.notes.filter((n) => this.selection.has(n.id));
  }

  // tap ↔ hold 전환. tap을 hold로 바꿀 때 길이는 defaultDur
  toggleHold(ids, defaultDur) {
    for (const n of this.notes) {
      if (!ids.includes(n.id)) continue;
      if (n.type === 'hold') { n.type = 'tap'; delete n.dur; }
      else { n.type = 'hold'; n.dur = Math.max(MIN_HOLD_SEC, defaultDur); }
    }
  }

  // ----- 박 -----
  addBeat(t) {
    if (this.beats.some((b) => Math.abs(b.t - t) < 0.01)) return null;
    const beat = { id: this.nextId++, t: Math.max(0, t) };
    this.beats.push(beat);
    return beat;
  }

  removeBeat(id) {
    this.beats = this.beats.filter((b) => b.id !== id);
  }

  // ----- 통계 -----
  get tapCount() { return this.notes.filter((n) => n.type === 'tap').length; }
  get holdCount() { return this.notes.filter((n) => n.type === 'hold').length; }
}

export function clampLane(lane) {
  return Math.min(LANE_COUNT - 1, Math.max(0, Math.round(lane)));
}
