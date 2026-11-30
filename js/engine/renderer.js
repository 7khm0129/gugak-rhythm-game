// 플레이 화면 그리기 (SPEC 4.4, Canvas 2D)
// 가운데 6레인과 판정선. 왼손 3레인과 오른손 3레인 사이에 간격을 둔다.
// 레인 아래에 현재 키 배치의 키 이름(기본 A S D L ; ')만 표시한다.
// 소리는 내지 않고 시각 효과만 낸다(SPEC 4.6): 레인 빛남, 판정 글자, 타격 이펙트.

export const LANE_COUNT = 6;
export const BASE_SCROLL_PX_PER_SEC = 520;   // 스크롤 속도 ×1.0일 때 초당 이동 거리
export const JUDGE_COLORS = { PERFECT: '#ffe28a', GREAT: '#8fd6a2', GOOD: '#8fb8e6', MISS: '#e0707a' };
const JUDGE_TEXT_MS = 450;
const LANE_FLASH_MS = 160;
const HIT_EFFECT_MS = 280;   // 타격 이펙트 지속 시간

const COLORS = {
  background: '#120f0d',
  laneLeft: 'rgba(217, 164, 65, 0.07)',
  laneRight: 'rgba(79, 130, 184, 0.08)',
  laneBorder: 'rgba(255, 255, 255, 0.08)',
  judgeLine: '#f3d9a4',
  note: '#f3ece1',
  holdBody: 'rgba(243, 217, 164, 0.45)',
  chordNote: '#f0b84a',
  missed: 'rgba(160, 150, 140, 0.35)',
  keyText: '#f3ece1',
  subText: '#b3a796',
  judge: JUDGE_COLORS,
};

// 캔버스 크기에 맞춰 레인 위치를 계산한다.
export function computeLaneLayout(width, height) {
  const handGap = Math.max(20, width * 0.07);
  const sidePad = Math.max(10, width * 0.03);
  const laneWidth = (width - sidePad * 2 - handGap) / LANE_COUNT;
  const laneX = [];
  for (let i = 0; i < LANE_COUNT; i++) {
    laneX.push(sidePad + i * laneWidth + (i >= 3 ? handGap : 0));
  }
  return {
    width, height, laneWidth, laneX, handGap,
    judgeY: height - 96,       // 판정선 높이
    keyLabelY: height - 48,
    noteHeight: 16,
  };
}

// 한 프레임 그리기
// state: { gameTime, notes, pressed[], flashAt[], keys[], hitEffects[], judge, scrollSpeed, progress }
// hitEffects: [{ lane, atPerf, name }] — name은 판정 이름(없으면 기본 색)
// underlay / overlay (선택): (g, layout, pxPerSec) => void
//   채보 편집기가 노트 아래(박 격자)와 위(선택 표시 등)에 덧그릴 때 쓴다. 게임은 쓰지 않는다.
export function drawPlayFrame(g, layout, state) {
  const { width, height, laneWidth, laneX, judgeY } = layout;
  const nowPerf = performance.now();
  const pxPerSec = BASE_SCROLL_PX_PER_SEC * state.scrollSpeed;

  g.fillStyle = COLORS.background;
  g.fillRect(0, 0, width, height);

  // 레인 배경 + 누름 빛
  for (let i = 0; i < LANE_COUNT; i++) {
    const x = laneX[i];
    g.fillStyle = i < 3 ? COLORS.laneLeft : COLORS.laneRight;
    g.fillRect(x, 0, laneWidth, height);
    g.strokeStyle = COLORS.laneBorder;
    g.strokeRect(x + 0.5, 0.5, laneWidth - 1, height - 1);

    const sinceFlash = nowPerf - (state.flashAt[i] || -Infinity);
    const glow = state.pressed[i] ? 1 : Math.max(0, 1 - sinceFlash / LANE_FLASH_MS);
    if (glow > 0) {
      const grad = g.createLinearGradient(0, judgeY - 260, 0, judgeY);
      grad.addColorStop(0, 'rgba(243, 217, 164, 0)');
      grad.addColorStop(1, `rgba(243, 217, 164, ${0.45 * glow})`);
      g.fillStyle = grad;
      g.fillRect(x, judgeY - 260, laneWidth, 260);
    }
  }

  state.underlay?.(g, layout, pxPerSec);

  // 노트
  if (state.notes) drawNotes(g, layout, state.notes, state.gameTime, pxPerSec);

  // 판정선
  g.fillStyle = COLORS.judgeLine;
  g.fillRect(laneX[0], judgeY - 2, laneX[2] + laneWidth - laneX[0], 4);
  g.fillRect(laneX[3], judgeY - 2, laneX[5] + laneWidth - laneX[3], 4);

  // 타격 이펙트: 판정선 위에서 퍼지는 고리와 빛
  for (const fx of state.hitEffects || []) {
    const t = (nowPerf - fx.atPerf) / HIT_EFFECT_MS;
    if (t < 0 || t >= 1) continue;
    const cx = laneX[fx.lane] + laneWidth / 2;
    const color = COLORS.judge[fx.name] || COLORS.judgeLine;
    g.globalAlpha = 1 - t;
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(cx, judgeY, laneWidth * (0.3 + 0.5 * t), 10 + 22 * t, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = color;
    g.globalAlpha = (1 - t) * 0.35;
    g.fillRect(laneX[fx.lane], judgeY - 6, laneWidth, 12);
    g.globalAlpha = 1;
    g.lineWidth = 1;
  }

  // 키 이름
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < LANE_COUNT; i++) {
    const cx = laneX[i] + laneWidth / 2;
    g.fillStyle = state.pressed[i] ? COLORS.judgeLine : COLORS.keyText;
    g.font = '700 22px system-ui, sans-serif';
    g.fillText(state.keys[i] || '', cx, layout.keyLabelY);
  }

  // 판정 글자와 콤보
  const judge = state.judge;
  if (judge) {
    const centerX = width / 2;
    const last = judge.lastResult;
    if (last && nowPerf - last.atPerf < JUDGE_TEXT_MS) {
      const t = (nowPerf - last.atPerf) / JUDGE_TEXT_MS;
      g.globalAlpha = 1 - t * 0.7;
      g.fillStyle = COLORS.judge[last.name];
      g.font = '800 30px system-ui, sans-serif';
      g.fillText(last.name, centerX, judgeY - 150 - t * 10);
      g.globalAlpha = 1;
    }
    if (judge.combo >= 2) {
      g.fillStyle = COLORS.keyText;
      g.font = '800 44px system-ui, sans-serif';
      g.fillText(String(judge.combo), centerX, judgeY - 220);
      g.font = '600 13px system-ui, sans-serif';
      g.fillStyle = COLORS.subText;
      g.fillText('COMBO', centerX, judgeY - 190);
    }
    const stats = judge.getStats();
    g.textAlign = 'right';
    g.font = '600 15px system-ui, sans-serif';
    g.fillStyle = COLORS.keyText;
    g.fillText(`${stats.accuracy.toFixed(2)}%`, width - 12, 22);
    g.textAlign = 'center';
  }

  // 진행 막대
  if (state.progress != null) {
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(0, 0, width, 4);
    g.fillStyle = COLORS.judgeLine;
    g.fillRect(0, 0, width * Math.min(1, Math.max(0, state.progress)), 4);
  }

  state.overlay?.(g, layout, pxPerSec);
}

// 노트 낙하: y = 판정선 - (노트 시각 - 지금 시각) × 초당 이동 거리
function drawNotes(g, layout, notes, gameTime, pxPerSec) {
  const { laneWidth, laneX, judgeY, noteHeight } = layout;
  const visibleAheadSec = judgeY / pxPerSec + 0.1;

  for (const note of notes) {
    if (note.t > gameTime + visibleAheadSec) break;     // 시간순 정렬이므로 이후는 화면 밖
    if (note.state === 'done') continue;
    const endT = note.type === 'hold' ? note.t + note.dur : note.t;
    if (gameTime - endT > 0.6) continue;                // 이미 한참 지나감

    const x = laneX[note.lane] + 3;
    const w = laneWidth - 6;
    let headY = judgeY - (note.t - gameTime) * pxPerSec;
    const missed = note.state === 'missed';

    if (note.type === 'hold') {
      const tailY = judgeY - (endT - gameTime) * pxPerSec;
      if (note.state === 'holding') headY = judgeY;      // 누르는 중이면 머리를 판정선에 고정
      g.fillStyle = missed ? COLORS.missed : COLORS.holdBody;
      g.fillRect(x + w * 0.2, tailY, w * 0.6, Math.max(0, headY - tailY));
    }
    g.fillStyle = missed ? COLORS.missed : (note.chord ? COLORS.chordNote : COLORS.note);
    g.fillRect(x, headY - noteHeight / 2, w, noteHeight);
  }
}
