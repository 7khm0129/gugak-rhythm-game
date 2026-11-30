// 장구 키음 재생 (SPEC 4.6) — Web Audio API
//
// - 소리 6종(덩·쿵·덕·더·기덕·더러러러)을 플레이 시작 전에 미리 불러와 decode 해 둔다.
// - 키를 눌러 판정이 난 그 순간 바로 재생한다 (start(0), 미리 예약하지 않음).
//   그래서 키 입력 → 소리 사이에는 브라우저·스피커의 출력 지연만 남는다.
// - 소리가 겹쳐도 되지만 동시에 MAX_VOICES개까지만 둔다. 넘치면 가장 오래된 소리를 끈다.
// - AudioContext는 사용자 입력(클릭·키) 안에서 만들거나 다시 켠다 (브라우저 자동 재생 정책).
// - 켜기/끄기와 음량은 설정(settings.js)을 따른다.

export const KEYSOUND_NAMES = ['deong', 'kung', 'deok', 'deo', 'gideok', 'deoreoreo'];
export const MAX_VOICES = 8;
const keysoundPath = (name) => `assets/keysounds/${name}.wav`;

export class KeysoundPlayer {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buffers = new Map();   // 이름 → AudioBuffer (불러오기 실패면 null)
    this.voices = [];           // 지금 울리는 소리
    this.enabled = true;
    this.volume = 0.7;          // 0 ~ 1
    this.loading = null;
  }

  // 사용자 입력 안에서 부른다: AudioContext를 만들거나 멈춰 있으면 다시 켠다.
  ensureContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (!this.enabled) this.stopAll();
  }

  // percent: 0 ~ 100
  setVolume(percent) {
    this.volume = Math.min(1, Math.max(0, percent / 100));
    if (this.master) this.master.gain.value = this.volume;
  }

  // 6개 소리를 한 번만 불러온다. AudioContext가 아직 없으면(사용자 입력 전)
  // 오프라인 컨텍스트로 decode 한다 — AudioBuffer는 어느 컨텍스트에서나 재생할 수 있다.
  preload(names = KEYSOUND_NAMES) {
    if (!this.loading) {
      const decoder = this.ctx || new OfflineAudioContext(1, 1, 44100);
      this.loading = Promise.all(names.map(async (name) => {
        try {
          const res = await fetch(keysoundPath(name));
          if (!res.ok) throw new Error(String(res.status));
          this.buffers.set(name, await decoder.decodeAudioData(await res.arrayBuffer()));
        } catch {
          this.buffers.set(name, null);   // 없는 소리는 조용히 건너뛴다
        }
      }));
    }
    return this.loading;
  }

  // 판정이 난 순간 바로 재생
  play(name) {
    if (!this.enabled || !name) return;
    const buffer = this.buffers.get(name);
    const ctx = this.ensureContext();
    if (!buffer || !ctx) return;
    // 동시에 울리는 소리 수 제한: 넘치면 가장 오래된 것부터 끈다
    while (this.voices.length >= MAX_VOICES) {
      const oldest = this.voices.shift();
      try { oldest.stop(); } catch { /* 이미 끝남 */ }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    source.onended = () => {
      const i = this.voices.indexOf(source);
      if (i >= 0) this.voices.splice(i, 1);
    };
    this.voices.push(source);
    source.start(0);
  }

  stopAll() {
    for (const v of this.voices) { try { v.stop(); } catch { /* 무시 */ } }
    this.voices = [];
  }

  // 불러오기 결과 (확인용)
  get loadedNames() {
    return [...this.buffers.entries()].filter(([, b]) => b).map(([n]) => n);
  }
}
