// 채보 녹화 (SPEC 4.7)
// - S D F J K L: 영상 기준 시계로 키를 누른 시각·레인·누른 시간을 notes에 기록
// - Space: 박자 탭. 그 시각을 beats에 기록 (Backspace로 마지막 박 삭제)
// - 모든 시각은 영상 시각(초) 기준이라 재생 속도(0.5·0.75·1.0배)와 무관하다.
// 다운로드 형식: { stageId, playbackRate, beats: [초...], notes: [...] }

// 이 시간(영상 시각 기준)보다 오래 누르면 hold로 기록 (임시값)
export const HOLD_MIN_SEC = 0.3;
// 이 간격 안에 여러 레인을 누르면 chord로 묶음 (임시값)
export const CHORD_WINDOW_SEC = 0.03;

const round3 = (x) => Math.round(x * 1000) / 1000;

export class ChartRecorder {
  constructor(stageId, laneCount = 6) {
    this.stageId = stageId;
    this.pressStart = new Array(laneCount).fill(null);
    this.presses = [];   // { t, lane, dur }
    this.beats = [];     // 박자 탭 시각(초)
    this.playbackRate = 1;
  }

  // ----- 레인 키 -----
  press(lane, timeSec) {
    this.pressStart[lane] = timeSec;
  }

  release(lane, timeSec) {
    const start = this.pressStart[lane];
    if (start == null) return;
    this.pressStart[lane] = null;
    this.presses.push({ t: start, lane, dur: Math.max(0, timeSec - start) });
  }

  get count() {
    return this.presses.length;
  }

  // ----- 박자 탭 -----
  addBeat(timeSec) {
    this.beats.push(timeSec);
  }

  undoBeat() {
    this.beats.pop();
  }

  get beatCount() {
    return this.beats.length;
  }

  // 마지막 두 박 사이 간격(초, 영상 시각 기준). 박이 2개 미만이면 null
  get lastBeatInterval() {
    const n = this.beats.length;
    return n >= 2 ? this.beats[n - 1] - this.beats[n - 2] : null;
  }

  reset() {
    this.pressStart.fill(null);
    this.presses = [];
    this.beats = [];
  }

  // 레인 기록을 SPEC 4.5의 notes 형식으로 변환
  buildNotes() {
    const sorted = [...this.presses].sort((a, b) => a.t - b.t);
    const notes = [];
    let i = 0;
    while (i < sorted.length) {
      const first = sorted[i];
      if (first.dur >= HOLD_MIN_SEC) {
        notes.push({ t: round3(first.t), lane: first.lane, type: 'hold', dur: round3(first.dur) });
        i += 1;
        continue;
      }
      // 짧게 누른 키들 중 거의 동시에 누른 것은 chord로 묶는다.
      const group = [first];
      let j = i + 1;
      while (j < sorted.length && sorted[j].t - first.t <= CHORD_WINDOW_SEC && sorted[j].dur < HOLD_MIN_SEC) {
        if (!group.some((g) => g.lane === sorted[j].lane)) group.push(sorted[j]);
        j += 1;
      }
      if (group.length > 1) {
        notes.push({ t: round3(first.t), lane: group.map((g) => g.lane).sort((a, b) => a - b), type: 'chord' });
      } else {
        notes.push({ t: round3(first.t), lane: first.lane, type: 'tap' });
      }
      i = j;
    }
    return notes;
  }

  // SPEC 4.7 다운로드 형식
  toJson() {
    return {
      stageId: this.stageId,
      playbackRate: this.playbackRate,
      beats: [...this.beats].sort((a, b) => a - b).map(round3),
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
