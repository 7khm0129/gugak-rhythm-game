// 박 격자 스냅 (SPEC 4.8)
//
// 국악 녹음은 템포가 일정하지 않아서 BPM으로 격자를 만들 수 없다.
// 대신 녹화 모드에서 Space로 찍은 박(beats)을 기준으로 격자를 만든다.
//   - 이웃한 두 박 사이를 division(1·2·3·4)으로 똑같이 나눈 점들이 격자다.
//     예) 박 12.0초와 12.9초 사이, 1/3 분할 → 12.0, 12.3, 12.6 (다음 박 12.9)
//   - 1/3이 중요한 이유: 굿거리·세마치 같은 3소박 장단은 한 박이 세 조각으로 나뉜다.
//   - 첫 박 앞과 마지막 박 뒤는 가장 가까운 박 간격이 계속된다고 보고 늘려 그린다.
// 박이 2개 미만이면 격자가 없으므로 스냅하지 않는다.

export const SNAP_DIVISIONS = [1, 2, 3, 4];
const EXTEND_LIMIT = 400;   // 박 밖으로 늘려 그릴 최대 박 수

// 정렬된 박 시각 배열 (같은 시각 중복 제거)
function beatTimes(beats) {
  const times = [...new Set(beats.map((b) => Math.round(b.t * 1000) / 1000))].sort((a, b) => a - b);
  return times;
}

// [fromT, toT] 범위의 격자 점 목록: [{ t, strong }] (strong = 박 자리, 아니면 분할 자리)
export function buildGrid(beats, division, fromT, toT) {
  const times = beatTimes(beats);
  if (times.length < 2) return [];

  // 범위를 덮도록 앞뒤로 박을 늘린다
  const firstGap = times[1] - times[0];
  const lastGap = times[times.length - 1] - times[times.length - 2];
  const extended = [...times];
  for (let i = 0; i < EXTEND_LIMIT && extended[0] > fromT && firstGap > 0.02; i++) {
    extended.unshift(extended[0] - firstGap);
  }
  for (let i = 0; i < EXTEND_LIMIT && extended[extended.length - 1] < toT && lastGap > 0.02; i++) {
    extended.push(extended[extended.length - 1] + lastGap);
  }

  const points = [];
  for (let i = 0; i < extended.length - 1; i++) {
    const a = extended[i];
    const b = extended[i + 1];
    if (b < fromT || a > toT) continue;
    for (let k = 0; k < division; k++) {
      const t = a + ((b - a) * k) / division;
      if (t >= fromT && t <= toT) points.push({ t, strong: k === 0, extended: a < times[0] || a >= times[times.length - 1] });
    }
  }
  const last = extended[extended.length - 1];
  if (last >= fromT && last <= toT) points.push({ t: last, strong: true });
  return points;
}

// t를 가장 가까운 격자 점으로 옮긴다. 격자가 없으면 1ms 단위로만 반올림.
export function snapTime(t, beats, division) {
  const grid = buildGrid(beats, division, t - 5, t + 5);
  if (!grid.length) return Math.round(t * 1000) / 1000;
  let best = grid[0].t;
  for (const p of grid) if (Math.abs(p.t - t) < Math.abs(best - t)) best = p.t;
  return best;
}

// 현재 위치에서 다음(+1) / 이전(-1) 격자 점. 격자가 없으면 fallbackStep만큼 이동.
export function stepTime(t, direction, beats, division, fallbackStep = 0.1) {
  const grid = buildGrid(beats, division, t - 10, t + 10);
  if (!grid.length) return t + direction * fallbackStep;
  const EPS = 0.002;
  if (direction > 0) {
    const next = grid.find((p) => p.t > t + EPS);
    return next ? next.t : t + fallbackStep;
  }
  const prev = [...grid].reverse().find((p) => p.t < t - EPS);
  return prev ? prev.t : t - fallbackStep;
}

// t 근처 격자 한 칸의 길이 (tap → hold로 바꿀 때 기본 길이 등에 사용)
export function gridStepAt(t, beats, division, fallback = 0.5) {
  const grid = buildGrid(beats, division, t - 10, t + 10);
  const next = grid.find((p) => p.t > t + 0.002);
  const prev = [...grid].reverse().find((p) => p.t <= t + 0.002);
  return next && prev ? next.t - prev.t : fallback;
}
