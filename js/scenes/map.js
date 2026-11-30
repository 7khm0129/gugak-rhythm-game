// 지도 화면 (첫 화면, SPEC 2.2·3장)
// 도를 클릭하면 그 도가 속한 스테이지의 설명 화면으로 간다.
// 같은 스테이지의 도는 같은 색이고, 마우스를 올리면 묶인 도 전체가 함께 강조된다.

import { h, svgEl, setChildren } from '../util/dom.js';
import {
  MAP_VIEWBOX, projectToMap, PROVINCE_OUTLINES, SEOUL_POINT,
  PROVINCE_LABEL_POINTS, CITY_POINTS,
} from './koreaMapShape.js';
import { openSettingsPanel } from './settingsPanel.js';
import { createInstrumentsTab } from './instrumentsTab.js';
import { STAGE_COLORS } from './stageColors.js';

function pointsToPath(points) {
  return points.map((p, i) => {
    const [x, y] = projectToMap(p);
    return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ') + ' Z';
}

export function mount(root, ctx) {
  const { stagesData } = ctx;
  const stages = [...stagesData.stages].sort((a, b) => a.order - b.order);

  // 도 키 → 스테이지
  const stageByProvince = {};
  for (const stage of stages) {
    for (const province of stage.provinces) stageByProvince[province] = stage;
  }

  const tooltip = h('div', { class: 'map-tooltip', hidden: true });
  const svg = svgEl('svg', {
    class: 'korea-map',
    viewBox: `0 0 ${MAP_VIEWBOX.width} ${MAP_VIEWBOX.height}`,
    role: 'group',
    'aria-label': '대한민국 지도',
  });

  const shapeLayer = svgEl('g', { class: 'map-shapes' });
  const labelLayer = svgEl('g', { class: 'map-labels' });
  svg.append(shapeLayer, labelLayer);

  // 스테이지 강조 (지도와 목록 함께)
  function highlightStage(stageId, event) {
    root.querySelectorAll('[data-stage]').forEach((el) => {
      el.classList.toggle('is-highlighted', el.dataset.stage === stageId);
    });
    const stage = stages.find((s) => s.id === stageId);
    if (!stage) { tooltip.hidden = true; return; }
    setChildren(tooltip,
      h('strong', {}, `${stage.label} · ${stage.region}`),
      h('span', {}, stage.song?.title || ''),
      stage.status === 'coming_soon' ? h('span', { class: 'badge badge-soon' }, '준비 중') : null,
    );
    tooltip.hidden = false;
    if (event && event.clientX != null) moveTooltip(event);
  }
  function clearHighlight() {
    root.querySelectorAll('.is-highlighted').forEach((el) => el.classList.remove('is-highlighted'));
    tooltip.hidden = true;
  }
  function moveTooltip(event) {
    tooltip.style.left = `${event.clientX + 14}px`;
    tooltip.style.top = `${event.clientY + 14}px`;
  }
  function openStage(stageId) {
    ctx.go('stageInfo', { stageId });
  }

  // 클릭 가능한 모양에 공통 이벤트를 붙인다.
  function makeInteractive(el, stage, name) {
    el.dataset.stage = stage.id;
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', `${name} — ${stage.label} ${stage.region}`);
    el.addEventListener('mouseenter', (e) => highlightStage(stage.id, e));
    el.addEventListener('mousemove', moveTooltip);
    el.addEventListener('mouseleave', clearHighlight);
    el.addEventListener('focus', () => highlightStage(stage.id));
    el.addEventListener('blur', clearHighlight);
    el.addEventListener('click', () => openStage(stage.id));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStage(stage.id); }
    });
  }

  // 1) 도 모양
  for (const [province, outline] of Object.entries(PROVINCE_OUTLINES)) {
    const stage = stageByProvince[province];
    const path = svgEl('path', {
      d: pointsToPath(outline),
      class: `province ${stage?.status === 'coming_soon' ? 'is-soon' : ''}`,
      fill: stage ? STAGE_COLORS[stage.id] || '#888' : '#555',
    });
    if (stage) makeInteractive(path, stage, stagesData.provinces[province]);
    shapeLayer.append(path);
  }

  // 2) 광역시 표시 (소속 도의 일부로 취급, 클릭은 도로 전달)
  for (const city of Object.keys(stagesData.mergedCities || {})) {
    const point = CITY_POINTS[city];
    if (!point) continue;
    const [x, y] = projectToMap(point);
    labelLayer.append(
      svgEl('circle', { cx: x, cy: y, r: 2.6, class: 'city-dot' }),
      svgEl('text', { x: x + 4, y: y + 3, class: 'city-label' }, city),
    );
  }

  // 3) 도 이름표 (+ 준비 중 배지)
  for (const [province, point] of Object.entries(PROVINCE_LABEL_POINTS)) {
    const stage = stageByProvince[province];
    const [x, y] = projectToMap(point);
    labelLayer.append(svgEl('text', { x, y, class: 'province-label', 'text-anchor': 'middle' },
      stagesData.provinces[province] || province));
    if (stage?.status === 'coming_soon') {
      labelLayer.append(soonBadge(x, y + 16));
    }
  }

  // 4) 서울 원형 마커 (경기 안에 따로 클릭)
  const seoulStage = stageByProvince.seoul;
  if (seoulStage) {
    const [sx, sy] = projectToMap(SEOUL_POINT);
    const marker = svgEl('g', { class: `seoul-marker ${seoulStage.status === 'coming_soon' ? 'is-soon' : ''}` },
      svgEl('circle', { cx: sx, cy: sy, r: 13, fill: STAGE_COLORS.seoul, class: 'seoul-dot' }),
      svgEl('circle', { cx: sx, cy: sy, r: 4, class: 'seoul-core' }),
    );
    makeInteractive(marker, seoulStage, stagesData.provinces.seoul);
    shapeLayer.append(marker);
    labelLayer.append(svgEl('text', { x: sx, y: sy - 18, class: 'province-label seoul-label', 'text-anchor': 'middle' },
      stagesData.provinces.seoul));
    if (seoulStage.status === 'coming_soon') labelLayer.append(soonBadge(sx + 34, sy + 4));
  }

  // 옆 목록 (지도와 같은 동작)
  const stageList = h('ol', { class: 'stage-list' },
    stages.map((stage) => {
      const item = h('li', {},
        h('button', { class: `stage-card ${stage.status === 'coming_soon' ? 'is-soon' : ''}`, type: 'button' },
          h('span', { class: 'stage-swatch', style: { background: STAGE_COLORS[stage.id] } }),
          h('span', { class: 'stage-card-text' },
            h('span', { class: 'stage-card-label' }, `${stage.label} · ${stage.region}`),
            h('span', { class: 'stage-card-song' }, stage.song?.title || ''),
          ),
          stage.status === 'coming_soon' ? h('span', { class: 'badge badge-soon' }, '준비 중') : null,
        ),
      );
      const button = item.querySelector('button');
      button.dataset.stage = stage.id;
      button.addEventListener('mouseenter', () => highlightStage(stage.id));
      button.addEventListener('mouseleave', clearHighlight);
      button.addEventListener('focus', () => highlightStage(stage.id));
      button.addEventListener('blur', clearHighlight);
      button.addEventListener('click', () => openStage(stage.id));
      return item;
    }),
  );

  // [지도] / [악기] 탭 (SPEC 2.2, 2.4)
  const mapView = h('main', { class: 'map-layout', id: 'tab-panel-map', role: 'tabpanel' },
    h('div', { class: 'map-frame' }, svg),
    h('aside', { class: 'map-side' }, h('h2', {}, '스테이지'), stageList),
  );
  const instrumentsTab = createInstrumentsTab(ctx);
  const instrumentsView = h('main', { class: 'instruments-view', id: 'tab-panel-instruments', role: 'tabpanel' },
    instrumentsTab.element);

  const tabButtons = {
    map: h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-controls': 'tab-panel-map' }, '지도'),
    instruments: h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-controls': 'tab-panel-instruments' }, '악기'),
  };

  function showTab(name) {
    ctx.mapTab = name;
    instrumentsTab.dispose();   // 탭을 바꾸면 재생 중인 소리는 멈춘다
    clearHighlight();
    mapView.hidden = name !== 'map';
    instrumentsView.hidden = name !== 'instruments';
    for (const [key, button] of Object.entries(tabButtons)) {
      button.setAttribute('aria-selected', String(key === name));
      button.classList.toggle('is-active', key === name);
    }
  }
  tabButtons.map.addEventListener('click', () => showTab('map'));
  tabButtons.instruments.addEventListener('click', () => showTab('instruments'));

  const header = h('header', { class: 'map-header' },
    h('div', {},
      h('h1', { class: 'game-title' }, '국악 리듬게임'),
      h('p', { class: 'map-hint' }, '지도에서 지역을 골라 그 지역의 민요를 플레이하세요.'),
    ),
    h('nav', { class: 'map-menu' },
      h('button', { type: 'button', class: 'btn', onClick: () => openSettingsPanel(document.body, ctx, { fixed: true }) }, '설정'),
      h('button', { type: 'button', class: 'btn', onClick: () => ctx.go('credits') }, '크레딧'),
      h('button', { type: 'button', class: 'btn', onClick: () => ctx.go('sources') }, '출처'),
    ),
    h('div', { class: 'tab-bar', role: 'tablist' }, tabButtons.map, tabButtons.instruments),
  );

  const editorBanner = ctx.editorMode
    ? h('div', { class: 'editor-banner' }, '채보 녹화 모드 (?editor=1) — 스테이지를 고르면 키 입력을 기록합니다.')
    : null;

  root.append(
    header,
    ...(editorBanner ? [editorBanner] : []),
    mapView,
    instrumentsView,
    tooltip,
  );
  showTab(ctx.mapTab === 'instruments' ? 'instruments' : 'map');

  // 화면을 떠날 때(지역 클릭, 크레딧 등) 재생 중인 소리를 멈춘다.
  return () => {
    instrumentsTab.dispose();
    tooltip.remove();
  };
}

function soonBadge(x, y) {
  return svgEl('g', { class: 'map-soon-badge' },
    svgEl('rect', { x: x - 20, y: y - 9, width: 40, height: 15, rx: 7 }),
    svgEl('text', { x, y: y + 2, 'text-anchor': 'middle' }, '준비 중'),
  );
}
