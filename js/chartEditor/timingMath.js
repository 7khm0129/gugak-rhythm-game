// BPM 격자 계산 (SPEC 4.5 timing, 4.8)
//
// timing = [{ t, bpm, beatsPerMeasure }, ...]
//   t: 그 구간의 첫 박(마디 시작) 시각(초). 다음 구간의 t 전까지 이 BPM이 이어진다.
//   한 박의 길이 = 60 / bpm 초.
//   k번째 박의 시각 = t + k × (60 / bpm)          (k = 0, 1, 2, …)
//   분할 d일 때 격자선 = t + (k + j/d) × (60 / bpm)  (j = 0 … d-1)
//   k가 beatsPerMeasure의 배수이면 마디선, 아니면 박선, j > 0이면 분할선.
// 새 구간이 시작되면 그 구간의 t에서 마디·박을 다시 센다 (앞 구간이 마디 중간에 끝나도).
// 첫 구간 앞쪽은 첫 구간의 BPM을 거꾸로 늘려 그린다 (마디 번호는 0 이하).

export const MIN_BPM = 20;
export const MAX_BPM = 400;
const MAX_LINES = 5000;   // 한 번에 계산할 격자선 수 상한 (안전장치)

const beatSec = (seg) => 60 / seg.bpm;

// 정렬하고 각 구간이 몇 번째 마디에서 시작하는지 미리 계산
export function prepareTiming(timing) {
  const segs = [...(timing || [])]
    .filter((s) => Number.isFinite(s.t) && s.bpm > 0 && s.beatsPerMeasure > 0)
    .sort((a, b) => a.t - b.t)
    .map((s) => ({ ...s }));
  let measure = 1;
  for (let i = 0; i < segs.length; i++) {
    segs[i].startMeasure = measure;
    segs[i].end = i + 1 < segs.length ? segs[i + 1].t : Infinity;
    if (segs[i].end !== Infinity) {
      const beats = (segs[i].end - segs[i].t) / beatSec(segs[i]);
      measure += Math.max(1, Math.ceil(beats / segs[i].beatsPerMeasure - 1e-6));
    }
  }
  return segs;
}

// 시각 t가 속한 구간 (첫 구간 앞이면 첫 구간)
export function segmentAt(segs, t) {
  if (!segs.length) return null;
  let found = segs[0];
  for (const s of segs) if (s.t <= t + 1e-9) found = s;
  return found;
}

// [from, to] 범위의 격자선: [{ t, kind: 'measure' | 'beat' | 'sub', segment }]
export function timingLines(timing, division, from, to) {
  const segs = prepareTiming(timing);
  const lines = [];
  segs.forEach((seg, i) => {
    const beat = beatSec(seg);
    const lo = i === 0 ? -Infinity : seg.t;          // 첫 구간만 앞으로 늘린다
    const a = Math.max(from, lo, 0);
    const b = Math.min(to, seg.end);
    if (b < a) return;
    const kStart = Math.floor((a - seg.t) / beat) - 1;
    const kEnd = Math.ceil((b - seg.t) / beat) + 1;
    for (let k = kStart; k <= kEnd && lines.length < MAX_LINES; k++) {
      for (let j = 0; j < division; j++) {
        const t = seg.t + (k + j / division) * beat;
        if (t < a - 1e-9 || t > b + 1e-9 || t >= seg.end - 1e-9) continue;
        const kind = j > 0 ? 'sub' : (mod(k, seg.beatsPerMeasure) === 0 ? 'measure' : 'beat');
        lines.push({ t, kind, segment: seg });
      }
    }
  });
  return lines;
}

// 현재 위치의 마디·박 (1부터). 첫 구간 앞이면 0 이하의 마디.
export function measureBeatAt(timing, t) {
  const segs = prepareTiming(timing);
  const seg = segmentAt(segs, t);
  if (!seg) return null;
  const k = Math.floor((t - seg.t) / beatSec(seg) + 1e-6);
  const measure = seg.startMeasure + Math.floor(k / seg.beatsPerMeasure);
  const beat = mod(k, seg.beatsPerMeasure) + 1;
  return { measure, beat, bpm: seg.bpm };
}

function mod(a, n) {
  return ((a % n) + n) % n;
}

// ----- 탭 BPM -----
// 탭 시각(영상 시각, 초) 목록으로 BPM 계산. 간격의 중앙값을 써서 한두 번 어긋난 탭에 덜 흔들린다.
export function bpmFromTaps(taps) {
  if (taps.length < 2) return null;
  const intervals = [];
  for (let i = 1; i < taps.length; i++) intervals.push(taps[i] - taps[i - 1]);
  const sorted = [...intervals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  // 중앙값에서 크게 벗어난 간격은 빼고 평균
  const kept = intervals.filter((x) => Math.abs(x - median) <= median * 0.25);
  const avg = kept.reduce((s, x) => s + x, 0) / kept.length;
  return avg > 0 ? 60 / avg : null;
}

// ----- 박 기록으로 맞추기 (직선 맞춤) -----
// Space로 찍은 박(beats)은 꼭 한 박에 하나씩이 아니다 (장구 가락처럼 길고 짧게 찍기도 한다).
// 그래서 "지금 BPM과 분할로 만든 격자 중 가장 가까운 칸"에 각 박을 배정한 뒤,
//   박 시각 = 시작 시각 + 칸 번호 × (한 박 길이 / 분할)
// 이라는 직선에 최소제곱법으로 맞춰 시작 시각과 한 박 길이(→ BPM)를 구한다.
// 칸에서 너무 먼 박(칸 간격의 1/3 이상)은 빼고 다시 맞춘다. 3번 반복한다.
export function fitTimingToBeats(beatTimes, guess, division) {
  const times = [...beatTimes].sort((a, b) => a - b);
  if (times.length < 3) return { error: '박 기록이 3개 이상 있어야 맞출 수 있습니다.' };
  let start = guess.t;
  let step = 60 / guess.bpm / division;   // 칸 하나의 길이
  let used = times;
  let fit = null;
  for (let round = 0; round < 3; round++) {
    const pairs = used.map((t) => ({ t, n: Math.round((t - start) / step) }));
    const distinct = new Set(pairs.map((p) => p.n));
    if (distinct.size < 2) return { error: '서로 다른 박 칸이 2개 이상 필요합니다. BPM을 대략 맞춘 뒤 다시 해 보세요.' };
    // 최소제곱: t = start + n × step
    const m = pairs.length;
    const sn = pairs.reduce((s, p) => s + p.n, 0);
    const st = pairs.reduce((s, p) => s + p.t, 0);
    const snn = pairs.reduce((s, p) => s + p.n * p.n, 0);
    const snt = pairs.reduce((s, p) => s + p.n * p.t, 0);
    const denom = m * snn - sn * sn;
    if (Math.abs(denom) < 1e-12) return { error: '맞출 수 없습니다 (박 배치가 한 칸에 몰림).' };
    step = (m * snt - sn * st) / denom;
    start = (st - step * sn) / m;
    const residuals = pairs.map((p) => p.t - (start + p.n * step));
    fit = { pairs, residuals };
    // 다음 반복: 칸에서 먼 박 제외
    const limit = step / 3;
    used = times.filter((t) => Math.abs(t - (start + Math.round((t - start) / step) * step)) < limit);
    if (used.length < 3) break;
  }
  const bpm = 60 / (step * division);
  if (!(bpm >= MIN_BPM && bpm <= MAX_BPM)) return { error: `계산된 BPM(${bpm.toFixed(1)})이 범위를 벗어났습니다. BPM을 대략 맞춘 뒤 다시 해 보세요.` };
  // 시작 시각은 원래 구간 시작에 가장 가까운 "박" 자리로 옮긴다 (칸이 아니라 박 단위)
  const beat = step * division;
  const shiftBeats = Math.round((guess.t - start) / beat);
  const t = start + shiftBeats * beat;
  const absRes = fit.residuals.map(Math.abs);
  const rmsMs = Math.sqrt(fit.residuals.reduce((s, r) => s + r * r, 0) / fit.residuals.length) * 1000;
  return {
    t, bpm,
    used: fit.pairs.length,
    excluded: times.length - fit.pairs.length,
    rmsMs,
    maxMs: Math.max(...absRes) * 1000,
  };
}
