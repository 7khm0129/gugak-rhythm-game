// 대한민국 단순화 지도 모양 데이터 (SPEC 6장: 외부 이미지 없이 직접 그린 SVG)
// 경계는 정확하지 않은 근사값이다. 도의 모양과 위치를 알아볼 수 있을 정도로만 그렸다.
// 좌표는 [경도, 위도]로 적고 projectToMap()으로 SVG 좌표로 바꾼다.
// 이웃한 도는 같은 꼭짓점을 함께 써서 틈 없이 맞물린다.

export const MAP_VIEWBOX = { width: 420, height: 775 };

// 경도·위도 → SVG 좌표 (위도 1도가 경도 1도보다 길어 보이도록 세로 비율을 키움)
export function projectToMap([lon, lat]) {
  return [(lon - 125.95) * 110, (38.75 - lat) * 137];
}

// 꼭짓점 (이름은 어느 도 사이의 경계인지 나타냄)
const P = {
  // 해안선·휴전선
  W1: [126.15, 37.75], D1: [126.7, 37.95], D2: [127.1, 38.3],
  GG_GW_N: [127.35, 38.3], D3: [127.9, 38.32], E0: [128.37, 38.62],
  E1: [128.6, 38.2], E2: [128.9, 37.8], E3: [129.1, 37.5],
  GW_GB_E: [129.35, 37.08], E4: [129.45, 36.6], E5: [129.45, 36.05],
  E6: [129.57, 35.95], GB_GN_E: [129.45, 35.72], E7: [129.35, 35.4],
  E8: [129.1, 35.1], S1: [128.6, 35.0], S2: [128.2, 34.85],
  JN_GN_S: [127.75, 34.92], S3: [127.6, 34.7], S4: [127.3, 34.6],
  S5: [126.9, 34.4], S6: [126.5, 34.3], W2: [126.3, 34.6], W3: [126.4, 35.0],
  JB_JN_W: [126.45, 35.45], W4: [126.55, 35.75], CN_JB_W: [126.68, 36.02],
  W5: [126.5, 36.4], W6: [126.15, 36.75], W7: [126.4, 37.0],
  GG_CN_W: [126.8, 36.98], W8: [126.62, 37.25], W9: [126.6, 37.5],
  // 내륙 경계
  GG_CN_1: [127.05, 36.92], T_GG_CN_CB: [127.3, 36.93],
  GG_GW_1: [127.55, 37.6], GG_GW_CB: [127.8, 37.2],
  GW_CB_1: [128.2, 37.25], GW_CB_GB: [128.55, 37.05], GW_GB_1: [129.0, 37.08],
  CB_GB_1: [128.2, 36.75], CB_GB_2: [128.0, 36.4], CB_GB_JB: [127.85, 36.0],
  CB_CN_1: [127.35, 36.6], CB_CN_2: [127.5, 36.2], CB_CN_JB: [127.55, 36.05],
  CN_JB_1: [127.1, 36.1],
  JB_GB_GN: [127.85, 35.7], JB_GN_1: [127.7, 35.5], JB_JN_GN: [127.65, 35.33],
  JB_JN_1: [127.2, 35.35], JB_JN_2: [126.8, 35.35], JN_GN_1: [127.72, 35.1],
  GB_GN_1: [128.3, 35.65], GB_GN_2: [128.7, 35.55], GB_GN_3: [129.1, 35.65],
};

// 도별 외곽선 (stages.json의 provinces 키와 같은 이름). 서울은 원형 마커라 여기 없음.
export const PROVINCE_OUTLINES = buildOutlines();

function buildOutlines() {
  const names = {
    gyeonggi: ['W1', 'D1', 'D2', 'GG_GW_N', 'GG_GW_1', 'GG_GW_CB', 'T_GG_CN_CB', 'GG_CN_1', 'GG_CN_W', 'W8', 'W9'],
    gangwon: ['GG_GW_N', 'D3', 'E0', 'E1', 'E2', 'E3', 'GW_GB_E', 'GW_GB_1', 'GW_CB_GB', 'GW_CB_1', 'GG_GW_CB', 'GG_GW_1'],
    chungbuk: ['GG_GW_CB', 'GW_CB_1', 'GW_CB_GB', 'CB_GB_1', 'CB_GB_2', 'CB_GB_JB', 'CB_CN_JB', 'CB_CN_2', 'CB_CN_1', 'T_GG_CN_CB'],
    chungnam: ['GG_CN_W', 'GG_CN_1', 'T_GG_CN_CB', 'CB_CN_1', 'CB_CN_2', 'CB_CN_JB', 'CN_JB_1', 'CN_JB_W', 'W5', 'W6', 'W7'],
    jeonbuk: ['CN_JB_W', 'CN_JB_1', 'CB_CN_JB', 'CB_GB_JB', 'JB_GB_GN', 'JB_GN_1', 'JB_JN_GN', 'JB_JN_1', 'JB_JN_2', 'JB_JN_W', 'W4'],
    jeonnam: ['JB_JN_W', 'JB_JN_2', 'JB_JN_1', 'JB_JN_GN', 'JN_GN_1', 'JN_GN_S', 'S3', 'S4', 'S5', 'S6', 'W2', 'W3'],
    gyeongbuk: ['GW_CB_GB', 'GW_GB_1', 'GW_GB_E', 'E4', 'E5', 'E6', 'GB_GN_E', 'GB_GN_3', 'GB_GN_2', 'GB_GN_1', 'JB_GB_GN', 'CB_GB_JB', 'CB_GB_2', 'CB_GB_1'],
    gyeongnam: ['JB_GB_GN', 'GB_GN_1', 'GB_GN_2', 'GB_GN_3', 'GB_GN_E', 'E7', 'E8', 'S1', 'S2', 'JN_GN_S', 'JN_GN_1', 'JB_JN_GN', 'JB_GN_1'],
  };
  const outlines = {};
  for (const [province, pointNames] of Object.entries(names)) {
    outlines[province] = pointNames.map((n) => P[n]);
  }
  // 제주는 다른 도와 맞닿지 않아 좌표를 바로 적는다.
  outlines.jeju = [
    [126.17, 33.3], [126.3, 33.45], [126.55, 33.52], [126.8, 33.55],
    [126.95, 33.47], [126.9, 33.3], [126.6, 33.22], [126.3, 33.22],
  ];
  return outlines;
}

// 서울 원형 마커 위치
export const SEOUL_POINT = [127.0, 37.56];

// 도 이름표 위치
export const PROVINCE_LABEL_POINTS = {
  gyeonggi: [127.1, 38.02],
  gangwon: [128.3, 37.75],
  chungbuk: [127.85, 36.75],
  chungnam: [126.9, 36.55],
  jeonbuk: [127.15, 35.75],
  jeonnam: [126.95, 34.85],
  gyeongbuk: [128.8, 36.35],
  gyeongnam: [128.4, 35.3],
  jeju: [126.56, 33.38],
};

// mergedCities(광역시·특별자치시)의 대략적인 위치. 소속 도는 stages.json의 mergedCities를 따른다.
export const CITY_POINTS = {
  인천: [126.7, 37.45],
  대전: [127.38, 36.35],
  세종: [127.28, 36.5],
  광주: [126.85, 35.16],
  대구: [128.6, 35.87],
  부산: [129.05, 35.18],
  울산: [129.3, 35.55],
};
