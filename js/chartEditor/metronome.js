// 메트로놈 (채보 편집기 전용, SPEC 4.8). 게임에는 소리가 없다(SPEC 4.6).
//
// 영상과 맞추는 방법:
//   매 프레임, 지금 영상 시각부터 LOOKAHEAD_SEC 앞까지 들어오는 박을 찾아
//   "Web Audio 시계로 몇 초 뒤에 울릴지"를 계산해 미리 예약한다.
//     울릴 시각(오디오) = 지금 오디오 시각 + (박의 영상 시각 - 지금 영상 시각) ÷ 재생 속도
//   지금 영상 시각은 게임과 같은 유튜브 보간 시계(youtubeClock.js)에서 온다.
//   한 번 예약한 박은 다시 예약하지 않고, 이동(시킹)·정지하면 예약 기록을 지운다.
// 마디 첫 박은 높은 소리, 나머지 박은 낮은 소리.

const LOOKAHEAD_SEC = 0.2;
const CLICK = {
  measure: { freq: 1760, gain: 0.5 },
  beat: { freq: 1046, gain: 0.35 },
};

export class Metronome {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.scheduled = new Set();   // 이미 예약한 박의 시각(ms 정수)
    this.lastVideoTime = null;
  }

  // 사용자 클릭 안에서 불러야 소리가 막히지 않는다
  setEnabled(on) {
    this.enabled = on;
    if (on) {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      }
      this.ctx?.resume?.();
    }
    this.reset();
  }

  reset() {
    this.scheduled.clear();
    this.lastVideoTime = null;
  }

  // 매 프레임 호출
  // beatsAhead(from, to): [{ t(영상 시각), kind: 'measure'|'beat' }]
  tick({ playing, videoTime, rate, beatsAhead }) {
    if (!this.enabled || !this.ctx) return;
    if (!playing) { this.reset(); return; }
    // 뒤로 가거나 크게 건너뛰면(시킹) 예약 기록을 새로 시작
    if (this.lastVideoTime != null && (videoTime < this.lastVideoTime - 0.05 || videoTime > this.lastVideoTime + 1)) {
      this.scheduled.clear();
    }
    this.lastVideoTime = videoTime;
    const audioNow = this.ctx.currentTime;
    for (const b of beatsAhead(videoTime, videoTime + LOOKAHEAD_SEC * rate)) {
      const key = Math.round(b.t * 1000);
      if (this.scheduled.has(key) || b.t < videoTime - 0.01) continue;
      this.scheduled.add(key);
      this.click(audioNow + Math.max(0, (b.t - videoTime) / rate), b.kind === 'measure' ? CLICK.measure : CLICK.beat);
    }
    // 오래된 예약 기록 정리
    if (this.scheduled.size > 200) {
      const limit = Math.round((videoTime - 2) * 1000);
      for (const key of this.scheduled) if (key < limit) this.scheduled.delete(key);
    }
  }

  click(when, { freq, gain }) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(gain, when + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    osc.connect(env).connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.06);
  }
}
