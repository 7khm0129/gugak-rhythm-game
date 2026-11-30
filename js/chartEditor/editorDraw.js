// 편집기 전용 그리기: renderer.js의 underlay(노트 아래) / overlay(노트 위) 자리에 덧그린다.
//   underlay: 구간(section) 밖 어둡게, 박 격자 가로줄, Space 롱노트 구간, A–B 표시
//   overlay : 선택 표시, 롱노트 끝 손잡이, 마우스 위치 미리보기, 범위 선택 상자, 테스트 결과, 현재 시각

import { gridLines, divisionFamily } from './snapGrid.js';
import { measureBeatAt } from './timingMath.js';
import { JUDGE_COLORS } from '../engine/renderer.js';

// 격자선 모양: 마디선(굵게) > 박선(중간) > 분할선(가늘게).
// 분할선 색: 2분할 계열(1/2·1/4)은 파랑, 3분할 계열(1/3·1/6·1/12)은 주황 — 한눈에 구분되게.
const GRID_STYLE = {
  measure: { color: 'rgba(255, 255, 255, 0.75)', width: 3 },
  beat: { color: 'rgba(255, 255, 255, 0.38)', width: 2 },
  sub: {
    duple: { color: 'rgba(110, 170, 255, 0.42)', width: 1 },
    triple: { color: 'rgba(255, 150, 90, 0.5)', width: 1 },
  },
};

const COLORS = {
  beat: 'rgba(255, 255, 255, 0.38)',
  beatEdit: 'rgba(240, 184, 74, 0.9)',
  beatTick: 'rgba(240, 184, 74, 0.85)',
  sub: 'rgba(255, 255, 255, 0.13)',
  extended: 'rgba(255, 255, 255, 0.06)',
  warn: '#e0707a',
  outside: 'rgba(0, 0, 0, 0.5)',
  sectionLine: '#8fd6a2',
  loopLine: '#8fb8e6',
  beatLong: 'rgba(240, 184, 74, 0.55)',
  selection: '#f0b84a',
  ghost: 'rgba(243, 236, 225, 0.28)',
  band: 'rgba(240, 184, 74, 0.15)',
  text: '#f3ece1',
  muted: '#b3a796',
};

const RESULT_SHOW_MS = 5000;

function lanesSpan(layout) {
  const { laneX, laneWidth } = layout;
  return [laneX[0], laneX[5] + laneWidth];
}

function horizontalLine(g, layout, y, color, width) {
  const [x0, x1] = lanesSpan(layout);
  g.fillStyle = color;
  g.fillRect(x0, Math.round(y) - width / 2, x1 - x0, width);
}

function label(g, text, x, y, color, align = 'left') {
  g.font = '600 11px system-ui, sans-serif';
  g.textAlign = align;
  g.textBaseline = 'bottom';
  g.fillStyle = color;
  g.fillText(text, x, y - 2);
}

// s: 편집기 상태 묶음 (main.js에서 매 프레임 만든다)
//   { timeline, doc, toChartTime(video), snapDivision, editTarget, hover, band, testResults, loopA, loopB }
export function drawUnderlay(g, layout, s) {
  const { timeline: tl, doc } = s;
  const [from, to] = tl.visibleRange();
  const [x0, x1] = lanesSpan(layout);

  // 구간 밖 어둡게 + 경계선
  if (doc.section) {
    const { startSec, endSec } = doc.section;
    if (startSec != null) {
      const y = tl.timeToY(s.toChartTime(startSec));
      if (y < layout.height) {
        g.fillStyle = COLORS.outside;
        g.fillRect(x0, y, x1 - x0, layout.height - y);
        horizontalLine(g, layout, y, COLORS.sectionLine, 2);
        label(g, `구간 시작 ${startSec.toFixed(2)}`, x0 + 4, y, COLORS.sectionLine);
      }
    }
    if (endSec != null) {
      const y = tl.timeToY(s.toChartTime(endSec));
      if (y > 0) {
        g.fillStyle = COLORS.outside;
        g.fillRect(x0, 0, x1 - x0, y);
        horizontalLine(g, layout, y, COLORS.sectionLine, 2);
        label(g, `구간 끝 ${endSec.toFixed(2)}`, x0 + 4, y + 14, COLORS.sectionLine);
      }
    }
  }

  // 격자: timing이 있으면 마디·박·분할선, 없으면 박 기록으로 만든 임시 격자 (snapGrid.js)
  const usingTiming = doc.timing.length > 0;
  const family = divisionFamily(s.snapDivision);
  for (const line of gridLines(doc, s.snapDivision, from, to)) {
    const y = tl.timeToY(line.t);
    if (line.extended) {
      horizontalLine(g, layout, y, line.kind === 'sub' ? COLORS.extended : COLORS.sub, 1);
      continue;
    }
    const style = line.kind === 'sub' ? GRID_STYLE.sub[family] : GRID_STYLE[line.kind];
    const color = !usingTiming && s.editTarget === 'beats' && line.kind === 'beat' ? COLORS.beatEdit : style.color;
    horizontalLine(g, layout, y, color, style.width);
  }
  // 박 기록이 1개뿐이면 격자는 없지만 그 박은 보여 준다
  if (!usingTiming && doc.beats.length === 1) horizontalLine(g, layout, tl.timeToY(doc.beats[0].t), COLORS.beat, 2);

  // BPM 구간 시작 표시 (구간마다 박선이 다시 시작되는 자리)
  if (usingTiming) {
    for (const seg of doc.timing) {
      const y = tl.timeToY(seg.t);
      if (y < -20 || y > layout.height + 20) continue;
      label(g, `♩=${Number(seg.bpm.toFixed(2))} · ${seg.beatsPerMeasure}박`, x1 - 4, y, '#ffe28a', 'right');
    }
  }

  // timing이 있을 때 Space 박 기록은 왼쪽 눈금으로 보여 준다 (격자와 비교용)
  if (usingTiming || s.editTarget === 'beats') {
    for (const b of doc.beats) {
      if (b.t < from - 1 || b.t > to + 1) continue;
      g.fillStyle = COLORS.beatTick;
      g.fillRect(x0 - 10, tl.timeToY(b.t) - 1, 10, 3);
    }
  }

  // 박 편집 모드: 실제 박 위치 표시 (늘린 격자와 구분)
  if (s.editTarget === 'beats') {
    for (const b of doc.beats) {
      if (b.t < from - 1 || b.t > to + 1) continue;
      const y = tl.timeToY(b.t);
      g.fillStyle = COLORS.beatEdit;
      g.fillRect(x0 - 8, y - 4, 8, 8);
      g.fillRect(x1, y - 4, 8, 8);
    }
  }

  // Space 롱노트 구간 (beats의 dur): 왼쪽 가장자리 띠
  for (const b of doc.beats) {
    if (!b.dur) continue;
    if (b.t + b.dur < from || b.t > to) continue;
    const yTop = tl.timeToY(b.t + b.dur);
    const yBottom = tl.timeToY(b.t);
    g.fillStyle = COLORS.beatLong;
    g.fillRect(x0 - 7, yTop, 5, yBottom - yTop);
  }

  // A–B 반복 표시
  for (const [name, video] of [['A', s.loopA], ['B', s.loopB]]) {
    if (video == null) continue;
    const y = tl.timeToY(s.toChartTime(video));
    if (y < 0 || y > layout.height) continue;
    horizontalLine(g, layout, y, COLORS.loopLine, 1);
    label(g, `반복 ${name}`, x1 - 4, y, COLORS.loopLine, 'right');
  }
}

export function drawOverlay(g, layout, s) {
  const { timeline: tl, doc } = s;
  const { laneX, laneWidth, noteHeight, judgeY } = layout;
  const [from, to] = tl.visibleRange();

  // 선택된 노트 테두리, 롱노트 끝 손잡이
  for (const n of doc.notes) {
    const end = n.type === 'hold' ? n.t + n.dur : n.t;
    if (end < from - 0.2 || n.t > to + 0.2) continue;
    const x = laneX[n.lane] + 3;
    const w = laneWidth - 6;
    const headY = tl.timeToY(n.t);
    const topY = n.type === 'hold' ? tl.timeToY(end) : headY - noteHeight / 2;
    const selected = doc.selection.has(n.id);
    // 격자 맞추기에서 50ms 넘게 움직인 노트, 다운로드 전 검사에서 격자 밖인 노트: 빨간 테두리
    if (s.flagged?.has(n.id)) {
      g.strokeStyle = COLORS.warn;
      g.lineWidth = 3;
      g.strokeRect(x - 4, topY - 4, w + 8, headY + noteHeight / 2 - topY + 8);
      g.lineWidth = 1;
    }
    if (selected) {
      g.strokeStyle = COLORS.selection;
      g.lineWidth = 2;
      g.strokeRect(x - 2, topY - 2, w + 4, headY + noteHeight / 2 - topY + 4);
      g.lineWidth = 1;
    }
    if (n.type === 'hold' && s.editTarget === 'notes' && !s.playing) {
      g.fillStyle = selected ? COLORS.selection : 'rgba(243, 236, 225, 0.6)';
      g.fillRect(x + w * 0.25, topY - 3, w * 0.5, 6);   // 끝을 끌어 길이 조절
    }
  }

  // 마우스 위치 미리보기 (추가될 자리)
  if (s.hover && !s.playing && s.editTarget === 'notes') {
    const y = tl.timeToY(s.hover.t);
    g.fillStyle = COLORS.ghost;
    g.fillRect(laneX[s.hover.lane] + 3, y - noteHeight / 2, laneWidth - 6, noteHeight);
  }
  if (s.hover && !s.playing && s.editTarget === 'beats') {
    horizontalLine(g, layout, tl.timeToY(s.hover.t), COLORS.ghost, 2);
  }

  // 범위 선택 상자
  if (s.band) {
    g.fillStyle = COLORS.band;
    g.strokeStyle = COLORS.selection;
    const { x, y, w, h } = s.band;
    g.fillRect(x, y, w, h);
    g.strokeRect(x + 0.5, y + 0.5, w, h);
  }

  // 테스트 플레이 결과: 노트 옆에 판정 글자 (잠깐 보였다가 사라짐)
  const nowPerf = performance.now();
  if (s.testResults?.size) {
    g.font = '800 11px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const n of doc.notes) {
      const r = s.testResults.get(n.id);
      if (!r) continue;
      const age = nowPerf - r.atPerf;
      if (age > RESULT_SHOW_MS || n.t < from - 0.2 || n.t > to + 0.2) continue;
      g.globalAlpha = Math.min(1, (RESULT_SHOW_MS - age) / 800);
      g.fillStyle = JUDGE_COLORS[r.name] || COLORS.text;
      g.fillText(r.name, tl.laneCenterX(n.lane), tl.timeToY(n.t) - noteHeight);
      g.globalAlpha = 1;
    }
  }

  // 현재 시각 (판정선 = 커서)
  g.font = '700 12px system-ui, sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  g.fillStyle = COLORS.text;
  g.fillText(`${s.cursorVideo.toFixed(3)}초`, 6, judgeY - 6);

  // 상단: 현재 마디:박 위치 (timing이 있을 때)
  const pos = doc.timing.length ? measureBeatAt(doc.timing, tl.viewTime) : null;
  g.font = '800 15px system-ui, sans-serif';
  g.textBaseline = 'top';
  g.fillStyle = pos ? '#ffe28a' : COLORS.muted;
  g.fillText(pos ? `${pos.measure}마디 ${pos.beat}박` : '타이밍 없음', 8, 10);
}
