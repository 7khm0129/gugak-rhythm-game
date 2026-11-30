// 편집기의 영상 재생 제어 (유튜브 플레이어 + 영상 기준 시계)
//
// 게임과 같은 youtubeClock.js(SPEC 4.3)를 그대로 쓴다. 편집기에서 다른 점:
//   - 일시정지 중에는 "커서 시각"이 기준이다. 휠·방향키·진행 막대로 커서를 옮기면 영상도 그 자리로 이동한다.
//   - 유튜브는 처음(재생 전) 상태에서 seekTo를 부르면 재생을 시작해 버린다.
//     그래서 "재생하려는 상태인지(wantPlaying)"를 따로 두고, 원치 않는 재생은 바로 멈춘다.
//   - A–B 구간 반복: 재생 중 B를 넘으면 A로 돌아간다.

import { loadYouTubeApi, createYoutubePlayer, PLAYER_STATE } from '../engine/youtubePlayer.js';
import { YoutubeClock } from '../engine/youtubeClock.js';

const PAUSED_SEEK_DELAY_MS = 120;   // 일시정지 중 연속 이동 시 영상 이동 요청을 모아서 보냄

export class EditorPlayback {
  constructor(hostEl, { onChange, onError } = {}) {
    this.hostEl = hostEl;
    this.onChange = onChange;   // 재생/정지 등 상태가 바뀌면 호출
    this.onError = onError;
    this.player = null;
    this.clock = null;
    this.ready = false;
    this.wantPlaying = false;
    this.cursor = 0;            // 일시정지 중 기준 시각 (영상 시각, 초)
    this.loopA = null;
    this.loopB = null;
    this.seekTimer = 0;
    this.videoId = null;
  }

  async load(videoId, startAt = 0) {
    await loadYouTubeApi();
    this.destroy();
    this.videoId = videoId;
    this.cursor = Math.max(0, startAt);
    this.wantPlaying = false;
    this.ready = false;
    const inner = document.createElement('div');
    inner.className = 'yt-host';
    this.hostEl.replaceChildren(inner);
    this.player = createYoutubePlayer(inner, {
      videoId,
      onReady: () => this.handleReady(),
      onStateChange: (e) => this.handleStateChange(e.data),
      onError: (e) => this.onError?.(e.data),
      onPlaybackRateChange: () => {
        if (this.clock?.running) this.clock.resyncAnchor();   // 속도가 바뀐 순간부터 새 속도로 보간
        this.onChange?.();
      },
    });
  }

  // 노래 소리(영상 음량) 0~100. 플레이어가 준비되기 전에 정해도 준비되면 적용한다.
  setMusicVolume(volume) {
    this.musicVolume = volume;
    try { if (this.ready) this.player.setVolume(volume); } catch { /* 무시 */ }
  }

  handleReady() {
    this.ready = true;
    this.clock = new YoutubeClock(this.player);
    if (this.musicVolume != null) this.player.setVolume(this.musicVolume);
    this.player.getIframe().setAttribute('tabindex', '-1');
    if (this.cursor > 0) this.player.seekTo(this.cursor, true);
    this.onChange?.();
  }

  handleStateChange(state) {
    if (!this.clock) return;
    this.clock.handleStateChange(state);
    if (state === PLAYER_STATE.PLAYING && !this.wantPlaying) {
      this.player.pauseVideo();   // seekTo 때문에 저절로 재생된 경우
    } else if (state === PLAYER_STATE.PAUSED && this.wantPlaying) {
      // 영상을 직접 눌러 멈춘 경우
      this.wantPlaying = false;
      this.cursor = this.clock.now();
    } else if (state === PLAYER_STATE.ENDED) {
      this.wantPlaying = false;
      this.cursor = this.duration || this.cursor;
    }
    this.onChange?.();
  }

  get isPlaying() {
    return this.wantPlaying;
  }

  // 지금 영상 시각
  now() {
    if (this.wantPlaying && this.clock?.running) return this.clock.now();
    return this.cursor;
  }

  // 키 입력 이벤트 순간의 영상 시각
  timeAt(perfMs) {
    if (this.wantPlaying && this.clock?.running) return this.clock.timeAt(perfMs);
    return this.cursor;
  }

  get duration() {
    const d = this.player?.getDuration?.();
    return Number.isFinite(d) && d > 0 ? d : 0;
  }

  get rate() {
    return this.player?.getPlaybackRate?.() || 1;
  }

  play() {
    if (!this.ready) return;
    clearTimeout(this.seekTimer);
    // 영상 위치가 커서와 다르면 먼저 맞춘다
    const actual = this.player.getCurrentTime();
    if (Math.abs(actual - this.cursor) > 0.05) this.player.seekTo(this.cursor, true);
    this.wantPlaying = true;
    this.player.playVideo();
    this.onChange?.();
  }

  pause() {
    if (!this.ready) return;
    if (this.wantPlaying) this.cursor = this.now();
    this.wantPlaying = false;
    this.player.pauseVideo();
    this.onChange?.();
  }

  toggle() {
    if (this.wantPlaying) this.pause(); else this.play();
  }

  // 원하는 영상 시각으로 이동
  seek(t) {
    const max = this.duration || Infinity;
    const target = Math.min(max, Math.max(0, t));
    this.cursor = target;
    if (!this.ready) return;
    clearTimeout(this.seekTimer);
    if (this.wantPlaying) {
      this.player.seekTo(target, true);   // 시계는 큰 차이를 감지해 즉시 다시 맞춘다
    } else {
      this.seekTimer = setTimeout(() => this.player?.seekTo(this.cursor, true), PAUSED_SEEK_DELAY_MS);
    }
    this.onChange?.();
  }

  setRate(rate) {
    try { this.player?.setPlaybackRate(rate); } catch { /* 준비 전 */ }
  }

  // 매 프레임: 시계 보정과 A–B 반복
  tick() {
    if (!this.clock) return;
    this.clock.sample();
    if (this.wantPlaying && this.loopA != null && this.loopB != null && this.loopB > this.loopA) {
      if (this.now() >= this.loopB) this.seek(this.loopA);
    }
  }

  destroy() {
    clearTimeout(this.seekTimer);
    try { this.player?.destroy(); } catch { /* 무시 */ }
    this.player = null;
    this.clock = null;
    this.ready = false;
  }
}
