// 테스트 플레이 (SPEC 4.8)
// 게임과 같은 판정(judge.js)을 그대로 쓴다. 판정 규칙은 바꾸지 않고,
// 어느 노트가 어떤 판정을 받았는지만 옆에서 지켜보며 기록한다(노트 위에 표시하기 위해).

import { Judge } from '../engine/judge.js';
import { LANE_COUNT } from './chartFile.js';

export const TEST_LEAD_IN_SEC = 2;      // 현재 위치 몇 초 전부터 시작할지
export const TEST_TAIL_SEC = 1.5;       // 마지막 노트 뒤 이만큼 지나면 자동 종료

export class TestPlaySession {
  constructor(notes, startChartTime) {
    // 시작 시각 이후의 노트만 판정한다 (그 전 노트는 시작하자마자 MISS가 되므로)
    const playable = notes
      .filter((n) => n.t >= startChartTime)
      .map((n) => ({ id: n.id, t: n.t, lane: n.lane, type: n.type, dur: n.type === 'hold' ? n.dur : 0, chord: false, sound: n.sound }));
    this.judge = new Judge(playable, LANE_COUNT);
    this.soundedKeys = new Set();   // 키음을 낸 (시각, 소리) — 덩처럼 같은 시각 여러 레인은 한 번만
    this.results = new Map();   // 노트 id → { name, atPerf }
    this.startChartTime = startChartTime;
    const last = playable[playable.length - 1];
    this.endChartTime = last ? last.t + (last.dur || 0) + TEST_TAIL_SEC : startChartTime + 5;
    this.prevStates = new Map(this.judge.notes.map((n) => [n.id, n.state]));
  }

  // 판정 직후 상태가 바뀐 노트를 찾아 결과를 기록한다
  collect(nameForNewHits) {
    for (const n of this.judge.notes) {
      const before = this.prevStates.get(n.id);
      if (before === n.state) continue;
      this.prevStates.set(n.id, n.state);
      if (before === 'pending' && (n.state === 'done' || n.state === 'holding') && nameForNewHits) {
        this.results.set(n.id, { name: nameForNewHits, atPerf: performance.now() });
      } else if (n.state === 'missed') {
        // 롱노트를 일찍 떼면 머리 판정 대신 MISS로 표시
        this.results.set(n.id, { name: 'MISS', atPerf: performance.now() });
      }
    }
  }

  press(lane, chartTime) {
    const name = this.judge.press(lane, chartTime);
    this.collect(name);
    return name;
  }

  // 방금 맞힌 노트의 키음 이름 (없거나 같은 시각에 이미 냈으면 null). 편집기 안에서는 chord가
  // 레인별 tap으로 펼쳐져 있으므로 "같은 시각 + 같은 소리"를 한 묶음으로 본다.
  takeHitSound() {
    const note = this.judge.lastHitNote;
    if (!note?.sound) return null;
    const key = `${Math.round(note.t * 1000)}|${note.sound}`;
    if (this.soundedKeys.has(key)) return null;
    this.soundedKeys.add(key);
    return note.sound;
  }

  release(lane, chartTime) {
    this.judge.release(lane, chartTime);
    this.collect(null);
  }

  update(chartTime) {
    this.judge.update(chartTime);
    this.collect(null);
  }

  isFinished(chartTime) {
    return chartTime >= this.endChartTime;
  }

  get stats() {
    return this.judge.getStats();
  }
}
