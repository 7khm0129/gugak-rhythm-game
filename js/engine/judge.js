// 판정 (SPEC 4.3)
// 모든 시간은 초 단위 "게임 시각"(= 영상 시각 - 싱크 오프셋)이다.

// 판정 창 (± 초). 유튜브 재생이라 넓게 시작한다. 🟡 초안 값.
export const JUDGE_WINDOWS = {
  PERFECT: 0.060,
  GREAT: 0.110,
  GOOD: 0.160,
};

// 정확도 가중치 (PERFECT 100 / GREAT 70 / GOOD 40 / MISS 0)
export const JUDGE_WEIGHTS = { PERFECT: 100, GREAT: 70, GOOD: 40, MISS: 0 };
export const JUDGE_NAMES = ['PERFECT', 'GREAT', 'GOOD', 'MISS'];

// 누른 시각과 노트 시각의 차이로 판정 이름을 정한다.
export function gradeByTimingError(errorSec) {
  const abs = Math.abs(errorSec);
  if (abs <= JUDGE_WINDOWS.PERFECT) return 'PERFECT';
  if (abs <= JUDGE_WINDOWS.GREAT) return 'GREAT';
  if (abs <= JUDGE_WINDOWS.GOOD) return 'GOOD';
  return 'MISS';
}

// 노트 상태: pending(아직) → holding(롱노트 누르는 중) → done(처리 끝) / missed(놓침)
export class Judge {
  constructor(notes, laneCount = 6) {
    // 채보 노트를 복사해서 판정 상태를 붙인다. notes는 시간순으로 정렬되어 있어야 한다.
    this.notes = notes.map((n) => ({ ...n, state: 'pending' }));
    this.holdingByLane = new Array(laneCount).fill(null);
    this.counts = { PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0 };
    this.combo = 0;
    this.maxCombo = 0;
    this.lastResult = null;   // 화면에 띄울 마지막 판정 { name, lane, errorMs, atPerf }
  }

  recordResult(name, lane, errorSec = 0) {
    this.counts[name] += 1;
    if (name === 'MISS') this.combo = 0;
    else {
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    }
    this.lastResult = { name, lane, errorMs: Math.round(errorSec * 1000), atPerf: performance.now() };
  }

  // 키를 눌렀을 때: 그 레인에서 판정 창 안에 있는 가장 이른 노트를 처리한다.
  press(lane, timeSec) {
    this.lastHitNote = null;
    for (const note of this.notes) {
      if (note.lane !== lane || note.state !== 'pending') continue;
      const error = timeSec - note.t;
      if (error < -JUDGE_WINDOWS.GOOD) break;          // 아직 너무 이른 노트 → 무시(빈 타격)
      if (error > JUDGE_WINDOWS.GOOD) continue;         // 이미 지나간 노트는 update()가 MISS 처리
      const name = gradeByTimingError(error);
      this.recordResult(name, lane, error);
      this.lastHitNote = note;   // 방금 맞힌 노트 (키음 등에서 씀, 판정 규칙과 무관)
      if (note.type === 'hold') {
        note.state = 'holding';
        this.holdingByLane[lane] = note;
      } else {
        note.state = 'done';
      }
      return name;
    }
    return null;
  }

  // 키를 뗐을 때: 롱노트는 끝 근처(GOOD 창 안)까지 누르고 있었으면 성공, 일찍 떼면 MISS.
  release(lane, timeSec) {
    const note = this.holdingByLane[lane];
    if (!note) return;
    this.holdingByLane[lane] = null;
    const end = note.t + note.dur;
    if (timeSec >= end - JUDGE_WINDOWS.GOOD) {
      this.recordResult('PERFECT', lane);
      note.state = 'done';
    } else {
      this.recordResult('MISS', lane);
      note.state = 'missed';
    }
  }

  // 매 프레임: 지나간 노트는 MISS, 끝까지 누른 롱노트는 성공 처리
  update(timeSec) {
    for (const note of this.notes) {
      if (note.t - JUDGE_WINDOWS.GOOD > timeSec) break;
      if (note.state === 'pending' && timeSec - note.t > JUDGE_WINDOWS.GOOD) {
        this.recordResult('MISS', note.lane);
        if (note.type === 'hold') this.recordResult('MISS', note.lane);   // 롱노트 끝 판정도 놓침
        note.state = 'missed';
      } else if (note.state === 'holding' && timeSec >= note.t + note.dur) {
        this.holdingByLane[note.lane] = null;
        this.recordResult('PERFECT', note.lane);
        note.state = 'done';
      }
    }
  }

  // 결과: 판정별 개수, 최대 콤보, 정확도(가중 평균, %)
  getStats() {
    const total = JUDGE_NAMES.reduce((sum, name) => sum + this.counts[name], 0);
    const weighted = JUDGE_NAMES.reduce((sum, name) => sum + this.counts[name] * JUDGE_WEIGHTS[name], 0);
    return {
      counts: { ...this.counts },
      maxCombo: this.maxCombo,
      judged: total,
      accuracy: total ? weighted / total : 0,
    };
  }
}
