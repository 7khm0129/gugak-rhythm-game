// 채보 녹화 (SPEC 4.7)
// - 레인 키: 짧게 누르면 { t, lane, type: 'tap' }, 길게 누르면 { t, lane, type: 'hold', dur }으로 notes에 기록
// - Space: 짧게 누르면 박 { t }, 길게 누르면 롱노트 구간 { t, dur }으로 beats에 기록
//   (Backspace로 마지막 박/롱노트 삭제)
// - 모든 시각과 dur는 영상 시각(초) 기준이라 재생 속도(0.5·0.75·1.0배)와 무관하다.
// 다운로드 형식: { stageId, playbackRate, beats: [{ t } 또는 { t, dur }...], notes: [...] }

// 레인 키와 Space를 이 시간 이상 누르고 있으면 롱노트로 기록 (SPEC 4.7)
// 실제로 손가락으로 누른 시간(벽시계 기준)으로 판단한다. 느리게 재생해도 같은 손동작이 같게 분류되도록.
// (#7 버그: 예전에는 레인 키만 "영상 시각 0.3초"로 따로 판단해서, 느린 재생에서 길게 눌러도 tap이 됐다)
export const LONG_PRESS_SEC = 0.25;

// 누른 시간(벽시계, 초)으로 롱노트인지 판단
export function isLongPress(heldSec) {
  return heldSec >= LONG_PRESS_SEC;
}

const round3 = (x) => Math.round(x * 1000) / 1000;

export class ChartRecorder {
  constructor(stageId, laneCount = 6) {
    this.stageId = stageId;
    this.pressStart = new Array(laneCount).fill(null);
    this.presses = [];   // { t, lane, type: 'tap' } 또는 { t, lane, type: 'hold', dur }
    this.beats = [];     // 박자 탭 기록: { t } 또는 { t, dur } (영상 시각, 초)
    this.spaceHold = null;   // Space를 누르고 있는 중이면 { t: 영상 시각, perfMs: 누른 순간 }
    this.playbackRate = 1;
  }

  // ----- 레인 키 -----
  // 누른 순간: 영상 시각과 실제 시각(performance.now 기준 ms)을 기억한다.
  press(lane, timeSec, perfMs) {
    if (this.pressStart[lane]) return;
    this.pressStart[lane] = { t: timeSec, perfMs };
  }

  // 뗀 순간: Space와 같은 기준으로 tap / hold를 나눈다. dur는 영상 시각의 차이.
  release(lane, timeSec, perfMs) {
    const start = this.pressStart[lane];
    if (!start) return null;
    this.pressStart[lane] = null;
    const entry = isLongPress((perfMs - start.perfMs) / 1000)
      ? { t: start.t, lane, type: 'hold', dur: Math.max(0, timeSec - start.t) }
      : { t: start.t, lane, type: 'tap' };
    this.presses.push(entry);
    return entry;
  }

  // 지금 길게 누르고 있는 레인 (화면 표시용)
  heldLongLanes(perfMs) {
    return this.pressStart
      .map((s, lane) => (s && isLongPress((perfMs - s.perfMs) / 1000) ? lane : -1))
      .filter((lane) => lane >= 0);
  }

  get count() {
    return this.presses.length;
  }

  get tapCount() {
    return this.presses.filter((p) => p.type === 'tap').length;
  }

  get holdCount() {
    return this.presses.filter((p) => p.type === 'hold').length;
  }

  // 최근 레인 기록 n개 (최신이 앞)
  recentNotes(n = 6) {
    return this.presses.slice(-n).reverse();
  }

  // ----- 박자 탭 (Space) -----
  // 누른 순간: 영상 시각과 실제 시각(performance.now 기준 ms)을 기억한다.
  startSpace(timeSec, perfMs) {
    if (this.spaceHold) return;
    this.spaceHold = { t: timeSec, perfMs };
  }

  // 뗀 순간: 누른 시간이 LONG_PRESS_SEC 미만이면 박, 이상이면 롱노트 구간.
  // dur는 영상 시각의 차이라서 0.75배속으로 녹화해도 영상 시간으로 저장된다.
  endSpace(timeSec, perfMs) {
    const hold = this.spaceHold;
    if (!hold) return null;
    this.spaceHold = null;
    const entry = isLongPress((perfMs - hold.perfMs) / 1000)
      ? { t: hold.t, dur: Math.max(0, timeSec - hold.t) }
      : { t: hold.t };
    this.beats.push(entry);
    return entry;
  }

  // 누르고 있는 중인지, 그리고 롱노트로 분류될 만큼 오래 눌렀는지
  isSpaceHeld() {
    return this.spaceHold != null;
  }

  isLongPressInProgress(perfMs) {
    return this.spaceHold != null && isLongPress((perfMs - this.spaceHold.perfMs) / 1000);
  }

  // 누르고 있는 동안의 경과 시간(영상 시각 기준, 초)
  spaceElapsed(timeSec) {
    return this.spaceHold ? Math.max(0, timeSec - this.spaceHold.t) : 0;
  }

  // Backspace: 누르는 중이면 그 기록을 취소, 아니면 마지막 항목(박 또는 롱노트) 삭제
  undoBeat() {
    if (this.spaceHold) { this.spaceHold = null; return; }
    this.beats.pop();
  }

  get beatCount() {
    return this.beats.length;
  }

  get tapBeatCount() {
    return this.beats.filter((b) => b.dur == null).length;
  }

  get longBeatCount() {
    return this.beats.filter((b) => b.dur != null).length;
  }

  // 최근 기록 n개 (최신이 앞)
  recentBeats(n = 6) {
    return this.beats.slice(-n).reverse();
  }

  // 마지막 두 항목의 시작 시각 간격(초, 영상 시각 기준). 2개 미만이면 null
  get lastBeatInterval() {
    const n = this.beats.length;
    return n >= 2 ? this.beats[n - 1].t - this.beats[n - 2].t : null;
  }

  reset() {
    this.pressStart.fill(null);
    this.presses = [];
    this.beats = [];
    this.spaceHold = null;
  }

  // 레인 기록을 SPEC 4.7 notes 형식으로 변환 (tap / hold, 시간순)
  // 동시에 누른 키는 각각 tap으로 남는다 (채보를 불러올 때 같은 시각의 노트로 처리됨)
  buildNotes() {
    return [...this.presses]
      .sort((a, b) => a.t - b.t || a.lane - b.lane)
      .map((p) => (p.type === 'hold'
        ? { t: round3(p.t), lane: p.lane, type: 'hold', dur: round3(p.dur) }
        : { t: round3(p.t), lane: p.lane, type: 'tap' }));
  }

  // SPEC 4.7 다운로드 형식
  toJson() {
    return {
      stageId: this.stageId,
      playbackRate: this.playbackRate,
      beats: [...this.beats]
        .sort((a, b) => a.t - b.t)
        .map((b) => (b.dur == null ? { t: round3(b.t) } : { t: round3(b.t), dur: round3(b.dur) })),
      notes: this.buildNotes(),
    };
  }

  get fileName() {
    return `${this.stageId}-beats.json`;
  }

  // 브라우저 다운로드로 저장
  download() {
    const json = JSON.stringify(this.toJson(), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = this.fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
