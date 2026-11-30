// 격자와 스냅 (SPEC 4.8)
//
// 격자를 만드는 방법은 두 가지다.
//   1) timing(BPM 구간)이 있으면: 마디선·박선·분할선 (timingMath.js)
//   2) timing이 없으면: 녹화 모드에서 Space로 찍은 박(beats) 사이를 나눈 격자 (#8 방식, 임시)
// 스냅 = 시각을 현재 분할의 가장 가까운 격자선으로 옮기는 것.
//   클릭 추가, 드래그 이동, 롱노트 시작·끝, 재생 중 키 입력 녹화가 모두 이 함수를 거친다.
//
// 분할: 1/1, 1/2, 1/4 (2분할 계열)와 1/3, 1/6, 1/12 (3분할 계열)
//   국악의 3소박 장단(자진모리, 굿거리 등)은 한 박이 셋으로 나뉘어서 3분할 계열이 꼭 필요하다.
//   1/12는 1/1·1/2·1/3·1/4·1/6을 모두 포함하므로 "어느 격자에든 올라가 있는지" 검사에 쓴다.

import { timingLines } from './timingMath.js';

export const SNAP_DIVISIONS = [1, 2, 4, 3, 6, 12];
export const FINEST_DIVISION = 12;
export const divisionFamily = (d) => (d % 3 === 0 ? 'triple' : 'duple');

const EXTEND_LIMIT = 400;   // 박 기록 격자: 박 밖으로 늘려 그릴 최대 박 수

const hasTiming = (source) => Array.isArray(source.timing) && source.timing.length > 0;

// ----- 박 기록(beats) 격자 (timing이 없을 때) -----
function beatTimes(beats) {
  return [...new Set((beats || []).map((b) => Math.round(b.t * 1000) / 1000))].sort((a, b) => a - b);
}

function beatRecordLines(beats, division, fromT, toT) {
  const times = beatTimes(beats);
  if (times.length < 2) return [];
  const firstGap = times[1] - times[0];
  const lastGap = times[times.length - 1] - times[times.length - 2];
  const extended = [...times];
  for (let i = 0; i < EXTEND_LIMIT && extended[0] > fromT && firstGap > 0.02; i++) extended.unshift(extended[0] - firstGap);
  for (let i = 0; i < EXTEND_LIMIT && extended[extended.length - 1] < toT && lastGap > 0.02; i++) extended.push(extended[extended.length - 1] + lastGap);
  const lines = [];
  for (let i = 0; i < extended.length - 1; i++) {
    const a = extended[i];
    const b = extended[i + 1];
    if (b < fromT || a > toT) continue;
    const extendedPart = a < times[0] || a >= times[times.length - 1];
    for (let k = 0; k < division; k++) {
      const t = a + ((b - a) * k) / division;
      if (t >= fromT && t <= toT) lines.push({ t, kind: k === 0 ? 'beat' : 'sub', extended: extendedPart });
    }
  }
  const last = extended[extended.length - 1];
  if (last >= fromT && last <= toT) lines.push({ t: last, kind: 'beat' });
  return lines;
}

// [fromT, toT] 범위의 격자선: [{ t, kind: 'measure'|'beat'|'sub', extended? }]
// source: { timing, beats } (편집 중인 채보)
export function gridLines(source, division, fromT, toT) {
  if (hasTiming(source)) return timingLines(source.timing, division, fromT, toT);
  return beatRecordLines(source.beats, division, fromT, toT);
}

// 격자가 있는지 (박 기록이 1개 이하이고 timing도 없으면 없음)
export function hasGrid(source) {
  return hasTiming(source) || beatTimes(source.beats).length >= 2;
}

// 주변 격자선 (t 앞뒤로 넉넉히)
function linesAround(t, source, division, span = 4) {
  return gridLines(source, division, t - span, t + span);
}

// t를 가장 가까운 격자선으로 옮긴다. 격자가 없으면 1ms 단위로만 반올림.
export function snapTime(t, source, division) {
  let lines = linesAround(t, source, division);
  if (!lines.length) lines = linesAround(t, source, division, 30);   // 아주 느린 BPM 대비
  if (!lines.length) return Math.round(t * 1000) / 1000;
  let best = lines[0].t;
  for (const l of lines) if (Math.abs(l.t - t) < Math.abs(best - t)) best = l.t;
  return best;
}

// 롱노트 끝 스냅: 끝도 격자선에 붙인다. 끝이 시작과 같은 선(또는 그 앞)에 붙으면 시작 다음 선으로.
// (최소 길이로 늘리면 끝이 격자 밖에 놓이기 때문)
export function snapHoldEnd(start, rawEnd, source, division) {
  const end = snapTime(rawEnd, source, division);
  if (end > start + 0.001) return end;
  return stepTime(start, 1, source, division, 0.1);
}

// 격자선에서 얼마나 떨어져 있는지 (초). 격자가 없으면 0.
export function distanceToGrid(t, source, division) {
  if (!hasGrid(source)) return 0;
  return Math.abs(snapTime(t, source, division) - t);
}

// 다음(+1) / 이전(-1) 격자선. 격자가 없으면 fallbackStep만큼 이동.
export function stepTime(t, direction, source, division, fallbackStep = 0.1) {
  const lines = linesAround(t, source, division, 10);
  const EPS = 0.002;
  if (direction > 0) {
    const next = lines.find((l) => l.t > t + EPS);
    return next ? next.t : t + fallbackStep;
  }
  const prev = [...lines].reverse().find((l) => l.t < t - EPS);
  return prev ? prev.t : Math.max(0, t - fallbackStep);
}

// t 근처 격자 한 칸의 길이 (tap → hold로 바꿀 때 기본 길이 등)
export function gridStepAt(t, source, division, fallback = 0.5) {
  const lines = linesAround(t, source, division, 10);
  const next = lines.find((l) => l.t > t + 0.002);
  const prev = [...lines].reverse().find((l) => l.t <= t + 0.002);
  return next && prev ? next.t - prev.t : fallback;
}
