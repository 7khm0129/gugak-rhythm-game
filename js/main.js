// 게임 시작점: 데이터 파일을 읽고, 화면(scene)을 전환한다.
// 화면 흐름 (SPEC 2.2): 지도 → 지역 설명 → 플레이 → 결과 → 지도, 지도 메뉴에서 크레딧

import { h } from './util/dom.js';
import { createSettingsStore } from './engine/settings.js';
import { KeysoundPlayer } from './engine/keysoundPlayer.js';
import * as mapScene from './scenes/map.js';
import * as stageInfoScene from './scenes/stageInfo.js';
import * as playScene from './scenes/play.js';
import * as resultScene from './scenes/result.js';
import * as creditsScene from './scenes/credits.js';
import * as sourcesScene from './scenes/sources.js';

const SCENES = {
  map: mapScene,
  stageInfo: stageInfoScene,
  play: playScene,
  result: resultScene,
  credits: creditsScene,
  sources: sourcesScene,   // 출처 (SPEC 5장)
};

const appRoot = document.getElementById('app');
let cleanupCurrentScene = null;

async function loadJson(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path} (${res.status})`);
  return res.json();
}

// 화면 전환: 이전 화면의 정리 함수를 부르고 새 화면을 그린다.
function goToScene(name, params = {}) {
  if (cleanupCurrentScene) {
    try { cleanupCurrentScene(); } catch (err) { console.error(err); }
  }
  cleanupCurrentScene = null;
  appRoot.replaceChildren();
  appRoot.className = `scene scene-${name}`;
  window.scrollTo(0, 0);
  cleanupCurrentScene = SCENES[name].mount(appRoot, gameContext, params) || null;
}

const gameContext = {
  stagesData: null,
  creditsData: null,
  instrumentsData: null,
  mapTab: 'map',   // 지도 화면에서 마지막으로 본 탭 ('map' | 'instruments')
  settings: createSettingsStore(),
  keysound: new KeysoundPlayer(),   // 장구 키음 (SPEC 4.6)
  // ?editor=1 이면 채보 녹화 모드 (SPEC 4.7)
  editorMode: new URLSearchParams(location.search).get('editor') === '1',
  go: goToScene,
  findStage(id) {
    return this.stagesData.stages.find((s) => s.id === id) || null;
  },
  findRecording(creditId) {
    if (!creditId) return null;
    return this.creditsData.recordings.find((r) => r.id === creditId) || null;
  },
};

async function boot() {
  if (location.protocol === 'file:') {
    showBootError('index.html을 파일로 직접 열면 유튜브 영상과 데이터가 동작하지 않습니다.');
    return;
  }
  try {
    const [stagesData, creditsData, instrumentsData] = await Promise.all([
      loadJson('data/stages.json'),
      loadJson('data/credits.json'),
      loadJson('data/instruments.json'),
    ]);
    gameContext.stagesData = stagesData;
    gameContext.creditsData = creditsData;
    gameContext.instrumentsData = instrumentsData;
  } catch (err) {
    showBootError(`데이터 파일을 읽지 못했습니다: ${err.message}`);
    return;
  }
  // 키음 설정(켜기·음량)을 적용하고, 설정이 바뀌면 바로 반영 (일시정지 메뉴에서 바꿔도)
  const applyKeysoundSettings = (s) => {
    gameContext.keysound.setEnabled(s.keysoundEnabled);
    gameContext.keysound.setVolume(s.keysoundVolume);
  };
  applyKeysoundSettings(gameContext.settings.get());
  gameContext.settings.onChange(applyKeysoundSettings);
  goToScene('map');
}

function showBootError(message) {
  appRoot.replaceChildren(
    h('div', { class: 'boot-error' },
      h('h1', {}, '실행 방법'),
      h('p', {}, message),
      h('p', {}, '프로젝트 폴더에서 아래 명령으로 서버를 띄운 뒤 http://localhost:8000 으로 여세요.'),
      h('pre', {}, 'python3 -m http.server 8000'),
    ),
  );
}

boot();
