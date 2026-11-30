// 영상 기준 보간 시계 (SPEC 4.3)
//
// 게임의 모든 시간(노트 위치, 판정, 녹화)은 이 시계가 알려 주는 "영상 시각(초)"을 쓴다.
// player.getCurrentTime()은 값이 띄엄띄엄 바뀌기 때문에 그대로 쓰면 노트가 덜컥거린다.
// 그래서 값이 바뀔 때마다 (영상 시각, performance.now()) 한 쌍을 기준점으로 잡고,
// 그 사이 시간은 "기준 영상 시각 + 경과 시간 × 재생 속도"로 계산(보간)한다.

import { PLAYER_STATE } from './youtubePlayer.js';

// 새로 읽은 값과 보간값의 차이가 이보다 작으면 천천히 맞추고, 크면 즉시 다시 맞춘다 (SPEC: 약 30ms).
export const SMALL_DRIFT_SEC = 0.03;
// 작은 오차를 한 번 읽을 때마다 얼마나 따라갈지 (0~1). 작을수록 부드럽다.
export const DRIFT_CORRECTION_RATE = 0.2;

export class YoutubeClock {
  constructor(player) {
    this.player = player;
    this.running = false;       // PLAYING 상태일 때만 true
    this.anchorVideoSec = 0;    // 기준점의 영상 시각
    this.anchorPerfMs = 0;      // 기준점의 performance.now()
    this.playbackRate = 1;
    this.lastRawSec = null;     // 마지막으로 읽은 getCurrentTime() 값
    this.frozenSec = 0;         // 멈춰 있을 때 보여 줄 시각
    this.hasAdvanced = false;   // PLAYING이 된 뒤 영상 시각이 실제로 움직였는지 (광고·시작 지연 판단용)
    this.stats = { softFixes: 0, hardFixes: 0, lastDriftMs: 0, maxDriftMs: 0 };
  }

  // 플레이어 상태가 바뀔 때 부른다. PLAYING일 때만 시계가 간다.
  handleStateChange(state) {
    if (state === PLAYER_STATE.PLAYING) {
      this.resyncAnchor();
      this.running = true;
    } else {
      // 버퍼링·정지·종료: 지금 시각에서 멈춘다.
      if (this.running) this.frozenSec = this.timeAt(performance.now());
      this.running = false;
      this.hasAdvanced = false;
    }
  }

  // 기준점을 지금 영상 시각으로 새로 잡는다.
  resyncAnchor(perfMs = performance.now()) {
    const raw = this.readRawTime();
    this.anchorVideoSec = raw;
    this.anchorPerfMs = perfMs;
    this.lastRawSec = raw;
    this.frozenSec = raw;
    const rate = this.player.getPlaybackRate?.();
    this.playbackRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
  }

  readRawTime() {
    const t = this.player.getCurrentTime?.();
    return Number.isFinite(t) ? t : 0;
  }

  // 매 프레임 부른다. getCurrentTime() 값이 새로 바뀌었으면 보간값과 비교해 보정한다.
  sample(perfMs = performance.now()) {
    if (!this.running) return;
    const raw = this.readRawTime();
    if (raw === this.lastRawSec) return;   // 값이 안 바뀌었으면 보간만 계속
    if (raw > this.lastRawSec) this.hasAdvanced = true;
    this.lastRawSec = raw;

    const predicted = this.timeAt(perfMs);
    const drift = raw - predicted;
    this.stats.lastDriftMs = drift * 1000;
    this.stats.maxDriftMs = Math.max(this.stats.maxDriftMs, Math.abs(drift * 1000));

    if (Math.abs(drift) < SMALL_DRIFT_SEC) {
      // 작은 차이: 조금씩만 따라가서 노트가 튀지 않게 한다.
      this.anchorVideoSec = predicted + drift * DRIFT_CORRECTION_RATE;
      this.anchorPerfMs = perfMs;
      this.stats.softFixes += 1;
    } else {
      // 큰 차이(시킹, 끊김): 즉시 새 값으로 맞춘다.
      this.anchorVideoSec = raw;
      this.anchorPerfMs = perfMs;
      this.stats.hardFixes += 1;
    }
  }

  // 특정 순간(performance.now() 기준 ms)의 영상 시각. 키 입력 이벤트의 timeStamp를 넣으면 누른 순간의 시각이 나온다.
  timeAt(perfMs) {
    if (!this.running) return this.frozenSec;
    return this.anchorVideoSec + ((perfMs - this.anchorPerfMs) / 1000) * this.playbackRate;
  }

  now() {
    return this.timeAt(performance.now());
  }
}
