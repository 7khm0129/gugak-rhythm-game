// 악기 연주 듣기 (SPEC 2.4)
// sample.file을 처음부터 최대 maxSec초까지만 재생한다. 한 번에 하나만 재생한다.
// 단순한 <audio> 재생기다. (게임 플레이 중에는 소리를 내지 않는다: SPEC 4.6)

export class SamplePlayer {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.currentId = null;
    this.maxSec = 30;
    this.rafId = 0;
    this.onProgress = null;   // (id, elapsedSec, limitSec) → 화면 갱신
    this.onStop = null;       // (id) → 버튼 원래대로
    this.audio.addEventListener('ended', () => this.stop());
    // 화면이 가려져 프레임 갱신이 느려질 때를 대비한 한도 확인
    this.audio.addEventListener('timeupdate', () => {
      if (this.currentId && this.audio.currentTime >= this.limitSec) this.stop();
    });
    this.audio.addEventListener('error', () => {
      const id = this.currentId;
      this.stop();
      if (id) this.onError?.(id);
    });
  }

  // 파일이 있는지 미리 확인 (없으면 버튼을 끔)
  static async exists(path) {
    try {
      const res = await fetch(path, { method: 'HEAD', cache: 'no-cache' });
      return res.ok;
    } catch {
      return false;
    }
  }

  // 재생 한도: maxSec과 실제 파일 길이 중 짧은 쪽
  get limitSec() {
    const d = this.audio.duration;
    return Number.isFinite(d) && d > 0 ? Math.min(this.maxSec, d) : this.maxSec;
  }

  isPlaying(id) {
    return this.currentId === id;
  }

  async play(id, file, maxSec = 30) {
    this.stop();                    // 다른 악기는 멈춘다
    this.currentId = id;
    this.maxSec = maxSec;
    this.audio.src = file;
    this.audio.currentTime = 0;
    try {
      await this.audio.play();
    } catch {
      if (this.currentId === id) this.stop();
      return;
    }
    this.watchLimit();
  }

  // 매 프레임 재생 시각을 확인해 maxSec이 되면 멈춘다.
  watchLimit() {
    cancelAnimationFrame(this.rafId);
    const tick = () => {
      if (!this.currentId) return;
      const elapsed = this.audio.currentTime;
      const limit = this.limitSec;
      if (elapsed >= limit) { this.stop(); return; }
      this.onProgress?.(this.currentId, elapsed, limit);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    cancelAnimationFrame(this.rafId);
    const id = this.currentId;
    this.currentId = null;
    this.audio.pause();
    if (id) this.onStop?.(id);
  }
}
