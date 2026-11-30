// 시각 변환 (SPEC 4.8)
//
// 편집기에는 시각이 두 가지 있다.
//   - 영상 시각(videoTime): 유튜브 플레이어의 getCurrentTime() 값
//   - 채보 시각(chartTime): 노트의 t. 게임과 같게 "영상 시각 - 오프셋"이다.
//       오프셋 = (설정의 싱크 오프셋 + 채보의 offsetMs) / 1000  (play.js와 같은 계산)
//     오프셋이 0이면 두 시각은 같다.
//
// 낙하 화면에서 화면 위치(y)와 채보 시각은 renderer.js와 같은 식으로 바꾼다.
//   y = 판정선 y - (t - 지금 채보 시각) × 초당 이동 거리
//   → t = 지금 채보 시각 + (판정선 y - y) ÷ 초당 이동 거리
// 판정선이 곧 "현재 위치(커서)"다. 위로 갈수록 미래.

import { LANE_COUNT } from './chartFile.js';

export function totalOffsetSec(settingsOffsetMs, chartOffsetMs) {
  return ((settingsOffsetMs || 0) + (chartOffsetMs || 0)) / 1000;
}

export const videoToChart = (videoTime, offsetSec) => videoTime - offsetSec;
export const chartToVideo = (chartTime, offsetSec) => chartTime + offsetSec;

// 한 프레임의 화면 ↔ 시각 변환기
export function makeTimeline(layout, viewChartTime, pxPerSec) {
  const { judgeY, laneX, laneWidth } = layout;
  return {
    layout,
    viewTime: viewChartTime,
    pxPerSec,
    timeToY: (t) => judgeY - (t - viewChartTime) * pxPerSec,
    yToTime: (y) => viewChartTime + (judgeY - y) / pxPerSec,
    // 화면에 보이는 시각 범위
    visibleRange: () => [viewChartTime - (layout.height - judgeY) / pxPerSec, viewChartTime + judgeY / pxPerSec],
    // x 위치의 레인 (레인 밖이면 -1, 양손 사이 빈칸은 가까운 레인)
    laneAtX(x) {
      for (let i = 0; i < LANE_COUNT; i++) {
        if (x >= laneX[i] && x < laneX[i] + laneWidth) return i;
      }
      if (x >= laneX[2] + laneWidth && x < laneX[3]) {
        return x < (laneX[2] + laneWidth + laneX[3]) / 2 ? 2 : 3;
      }
      return -1;
    },
    laneCenterX: (lane) => laneX[lane] + laneWidth / 2,
  };
}
