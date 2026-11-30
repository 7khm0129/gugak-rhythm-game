// 채보 편집기 시작점 (SPEC 4.8)
// 게임 엔진(영상 시계, 판정, 낙하 화면 그리기, 키 입력, 설정)을 그대로 쓰고,
// 편집기 전용 기능은 같은 폴더의 모듈에 나눠 두었다.
//   chartFile(파일 형식) · chartDocument(편집 데이터) · editHistory(되돌리기) · snapGrid(박 격자 스냅)
//   timeline(시각 변환) · editorPlayback(영상 제어) · editorDraw(덧그리기) · mouseEditing(마우스 편집)
//   testPlay(테스트 플레이) · autosave(자동 저장)
//   timingMath(BPM 격자 계산) · timingPanel(타이밍 패널) · metronome(메트로놈)

import { h, setChildren } from '../util/dom.js';
import { createSettingsStore } from '../engine/settings.js';
import { keyCodeLabel } from '../engine/keyBindings.js';
import { listenLaneKeys, keepFocusOutOfIframe } from '../engine/input.js';
import { computeLaneLayout, drawPlayFrame, BASE_SCROLL_PX_PER_SEC, LANE_COUNT } from '../engine/renderer.js';
import { isLongPress } from '../engine/chartRecorder.js';
import { describeYoutubeError } from '../engine/youtubePlayer.js';
import { loadChartIndex, DEFAULT_DIFFICULTIES } from '../engine/chart.js';
import { KeysoundPlayer } from '../engine/keysoundPlayer.js';
import { openSettingsPanel } from '../scenes/settingsPanel.js';
import { parseChartFile, serializeChart, downloadJson } from './chartFile.js';
import { ChartDocument, MIN_HOLD_SEC } from './chartDocument.js';
import { snapTime, snapHoldEnd, stepTime, gridStepAt, gridLines, distanceToGrid, divisionFamily, SNAP_DIVISIONS, FINEST_DIVISION } from './snapGrid.js';
import { Metronome } from './metronome.js';
import { createTimingPanel } from './timingPanel.js';
import { makeTimeline, totalOffsetSec, videoToChart, chartToVideo } from './timeline.js';
import { EditorPlayback } from './editorPlayback.js';
import { drawUnderlay, drawOverlay } from './editorDraw.js';
import { attachMouseEditing } from './mouseEditing.js';
import { TestPlaySession, TEST_LEAD_IN_SEC } from './testPlay.js';
import { readAutosave, scheduleAutosave, writeAutosave, clearAutosave } from './autosave.js';

const $ = (id) => document.getElementById(id);
const RATES = [1, 0.75, 0.5];
const ZOOM_STEPS = [0.4, 0.6, 0.8, 1, 1.3, 1.7, 2.2, 3];
const WHEEL_STEP_PX = 80;   // 휠을 이만큼 굴리면 한 칸 이동

const settings = createSettingsStore();
const doc = new ChartDocument();
const ui = {
  snapOn: true,
  division: 1,
  editTarget: 'notes',      // 'notes' | 'beats'
  zoomIndex: 3,
  hover: null,
  band: null,
  testResults: new Map(),
  flagged: new Set(),       // 빨간 테두리로 강조할 노트 (격자 맞추기에서 많이 움직임 / 격자 밖)
  clipboard: [],
  settingsPanel: null,
  dialogOpen: false,
};
let stagesData = null;
let test = null;            // 테스트 플레이 중이면 { session, returnTo(영상 시각) }
const liveHolds = new Array(LANE_COUNT).fill(null);   // 재생 중 실시간 추가: 누르고 있는 레인 { t, perf }
const pressed = new Array(LANE_COUNT).fill(false);
const flashAt = new Array(LANE_COUNT).fill(-Infinity);
const hitEffects = [];

// ---------- 시각 변환 (timeline.js 참고) ----------
const offsetSec = () => totalOffsetSec(settings.get().offsetMs, doc.offsetMs);
const toChart = (video) => videoToChart(video, offsetSec());
const toVideo = (chart) => chartToVideo(chart, offsetSec());
const round3 = (x) => Math.round(x * 1000) / 1000;
// 스냅이 켜져 있으면 현재 분할의 가장 가까운 격자선으로 (timing이 있으면 BPM 격자, 없으면 박 기록 격자)
const snap = (t) => (ui.snapOn ? snapTime(t, doc, ui.division) : round3(t));
// 롱노트 끝: 스냅이 켜져 있으면 격자선에 (시작과 같은 선이면 다음 선), 꺼져 있으면 그대로
const holdEnd = (start, rawEnd) => (ui.snapOn ? snapHoldEnd(start, rawEnd, doc, ui.division) : Math.max(start + MIN_HOLD_SEC, round3(rawEnd)));
const metronome = new Metronome();
// 장구 키음: 테스트 플레이에서 게임과 같은 설정(켜기·음량)으로 낸다 (SPEC 4.6)
const keysound = new KeysoundPlayer();
const applyKeysoundSettings = (s) => { keysound.setEnabled(s.keysoundEnabled); keysound.setVolume(s.keysoundVolume); };
applyKeysoundSettings(settings.get());
settings.onChange(applyKeysoundSettings);const laneLabels = () => settings.get().laneKeys.map(keyCodeLabel);
const zoom = () => ZOOM_STEPS[ui.zoomIndex];

// ---------- 화면 요소 ----------
const canvas = $('lane-canvas');
const g = canvas.getContext('2d');
let layout = computeLaneLayout(400, 600);
let timeline = makeTimeline(layout, 0, BASE_SCROLL_PX_PER_SEC);

const playback = new EditorPlayback($('video-frame'), {
  onChange: () => { refreshControls(); scheduleSave(); },
  onError: (code) => setMessage(`이 영상은 사이트에서 재생할 수 없습니다 (오류 ${code}: ${describeYoutubeError(code)})`, true),
});
// 노래 소리(영상 음량)도 게임과 같은 설정을 쓴다 (SPEC 4.4)
playback.setMusicVolume(settings.get().musicVolume);
settings.onChange((s) => playback.setMusicVolume(s.musicVolume));

function setMessage(text, isError = false) {
  const el = $('message');
  el.textContent = text;
  el.classList.toggle('is-error', isError);
}

function setBanner(text) {
  const el = $('banner');
  el.hidden = !text;
  el.textContent = text || '';
}

new ResizeObserver(() => {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout = computeLaneLayout(rect.width, rect.height);
}).observe(canvas);

// ---------- 대화 상자 ----------
function showDialog(...children) {
  setChildren($('dialog-body'), ...children);
  $('dialog').hidden = false;
  ui.dialogOpen = true;
  $('dialog-body').querySelector('button')?.focus();
}
function closeDialog() {
  $('dialog').hidden = true;
  ui.dialogOpen = false;
  canvas.focus({ preventScroll: true });
}
function askConfirm(text, okLabel, cancelLabel = '취소') {
  return new Promise((resolve) => {
    showDialog(
      h('p', {}, text),
      h('div', { class: 'settings-actions' },
        h('button', { type: 'button', class: 'btn', onClick: () => { closeDialog(); resolve(false); } }, cancelLabel),
        h('button', { type: 'button', class: 'btn btn-primary', onClick: () => { closeDialog(); resolve(true); } }, okLabel),
      ),
    );
  });
}

// ---------- 난이도 (SPEC 4.8) ----------
// 파일의 difficulty는 id("easy")일 수도, 이름("쉬움")일 수도 있다. index.json의 목록으로 id를 찾는다.
let difficulties = DEFAULT_DIFFICULTIES;

function difficultyIdOf(value) {
  if (!value) return null;
  return difficulties.find((d) => d.id === value || d.label === value)?.id || null;
}

function fillDifficultySelect() {
  setChildren($('difficulty-select'),
    h('option', { value: '' }, '— 없음 —'),
    difficulties.map((d) => h('option', { value: d.id }, `${d.label} (${d.id})`)));
}

// 선택 칸 → 문서: 파일에 이름(쉬움)으로 적혀 있었으면 이름으로, 아니면 id로 적는다 (원래 쓰던 방식 유지)
function setDocDifficulty(id) {
  const d = difficulties.find((x) => x.id === id);
  const usedLabel = doc.difficulty == null || difficulties.some((x) => x.label === doc.difficulty);
  doc.difficulty = d ? (usedLabel ? d.label : d.id) : null;
}

$('difficulty-select').addEventListener('change', (e) => {
  if (!doc.isLoaded) { e.target.value = ''; return; }
  setDocDifficulty(e.target.value);
  e.target.blur();
  refreshControls();
  scheduleSave();
  setMessage(e.target.value ? `난이도: ${difficulties.find((d) => d.id === e.target.value)?.label} → ${e.target.value}.json 으로 저장됩니다.` : '난이도 없음 → 스테이지 이름으로 저장됩니다.');
});

// ---------- 스테이지 ----------
const playableStages = () => stagesData.stages.filter((s) => s.song?.youtube?.videoId);
const findStage = (id) => stagesData.stages.find((s) => s.id === id) || null;

function fillStageSelect() {
  const select = $('stage-select');
  setChildren(select,
    h('option', { value: '' }, '— 스테이지 선택 —'),
    stagesData.stages.map((s) => h('option', { value: s.id, disabled: !s.song?.youtube?.videoId },
      `${s.label} ${s.region} · ${s.song?.title || ''}${s.song?.youtube?.videoId ? '' : ' (영상 없음)'}`)),
  );
}

// stageId가 없거나 맞지 않을 때 스테이지 고르기
function askStage(reason) {
  return new Promise((resolve) => {
    showDialog(
      h('h2', {}, '스테이지 선택'),
      h('p', { class: 'muted' }, reason),
      h('div', { class: 'ce-stage-choices' }, playableStages().map((s) => h('button', {
        type: 'button', class: 'btn', onClick: () => { closeDialog(); resolve(s.id); },
      }, `${s.label} ${s.region} · ${s.song.title}`))),
      h('div', { class: 'settings-actions' },
        h('button', { type: 'button', class: 'btn', onClick: () => { closeDialog(); resolve(null); } }, '취소')),
    );
  });
}

// ---------- 채보 불러오기 ----------
async function loadParsed(parsed, { cursorVideo = null, sourceName = '' } = {}) {
  let stage = parsed.stageId ? findStage(parsed.stageId) : null;
  if (!stage?.song?.youtube?.videoId) {
    const reason = parsed.stageId
      ? `파일의 stageId "${parsed.stageId}"에 맞는 영상이 없습니다. 어느 스테이지의 채보인가요?`
      : '파일에 stageId가 없습니다. 어느 스테이지의 채보인가요?';
    const chosen = await askStage(reason);
    if (!chosen) return false;
    parsed.stageId = chosen;
    stage = findStage(chosen);
  }
  endTest(false);
  doc.load(parsed);
  ui.testResults = new Map();
  $('stage-select').value = stage.id;
  $('empty-state').hidden = true;
  $('btn-download').disabled = false;
  // 처음 위치: 저장된 커서 → 구간 시작 → 첫 노트 2초 전 → 0
  const firstNote = doc.notes[0]?.t;
  const start = cursorVideo ?? doc.section?.startSec ?? (firstNote != null ? Math.max(0, toVideo(firstNote) - 2) : 0);
  await playback.load(stage.song.youtube.videoId, start);
  const kind = parsed.sourceFormat === 'recording' ? '녹화 파일' : '채보';
  ui.flagged = new Set();
  // 난이도: 파일의 difficulty가 있으면 선택 칸에 표시 (목록에 없는 값이면 그대로 보여 줌)
  const diffId = difficultyIdOf(doc.difficulty);
  fillDifficultySelect();
  if (doc.difficulty && !diffId) {
    $('difficulty-select').append(h('option', { value: '', 'data-raw': '1' }, `${doc.difficulty} (목록에 없음)`));
  }
  $('difficulty-select').value = diffId || '';
  const diffText = doc.difficulty ? `, 난이도 ${doc.difficulty}` : '';
  setMessage(`${sourceName ? `${sourceName} · ` : ''}${kind}을 열었습니다: ${stage.label} ${stage.region}${diffText}, 노트 ${doc.notes.length}개, 박 ${doc.beats.length}개`
    + (doc.timing.length ? `, BPM 구간 ${doc.timing.length}개` : '. 타이밍(BPM)이 없습니다 — 타이밍을 먼저 정해 주세요 (오른쪽 "타이밍" 패널).'), !doc.timing.length);
  refreshControls();
  scheduleSave();
  return true;
}

async function openFile(file) {
  if (!file) return;
  if (doc.isLoaded) {
    const ok = await askConfirm('지금 작업 중인 채보를 닫고 새 파일을 열까요? (다운로드하지 않은 내용은 사라집니다)', '새 파일 열기');
    if (!ok) return;
  }
  try {
    const parsed = parseChartFile(JSON.parse(await file.text()));
    await loadParsed(parsed, { sourceName: file.name });
  } catch (err) {
    setMessage(`파일을 열지 못했습니다: ${err.message}`, true);
  }
}

// ---------- 저장 ----------
function chartData() {
  return serializeChart(doc);
}

function scheduleSave() {
  if (!doc.isLoaded) return;
  scheduleAutosave(() => ({ chart: chartData(), cursorVideo: playback.now() }));
}

// 다운로드 파일 이름: 난이도가 있으면 {difficulty}.json (data/charts/{stageId}/ 에 넣는다), 없으면 {stageId}.json
function downloadFileName() {
  const id = difficultyIdOf(doc.difficulty);
  return id ? `${id}.json` : `${doc.stageId}.json`;
}

// 격자 밖 노트 찾기: 가장 촘촘한 1/12 격자(1/1·1/2·1/3·1/4·1/6을 모두 포함)에서 1ms 넘게 떨어진 노트
function findOffGridNotes() {
  if (!doc.timing.length) return [];
  const TOL = 0.001;
  return doc.notes.filter((n) => distanceToGrid(n.t, doc, FINEST_DIVISION) > TOL
    || (n.type === 'hold' && distanceToGrid(n.t + n.dur, doc, FINEST_DIVISION) > TOL));
}

async function downloadChart() {
  if (!doc.isLoaded) return;
  const offGrid = findOffGridNotes();
  if (offGrid.length) {
    ui.flagged = new Set(offGrid.map((n) => n.id));
    const ok = await askConfirm(
      `격자 밖에 있는 노트가 ${offGrid.length}개 있습니다 (빨간 테두리). "전체 노트를 격자에 맞추기"로 정리할 수 있습니다. 그래도 다운로드할까요?`,
      '그래도 다운로드', '돌아가서 고치기');
    if (!ok) {
      const first = offGrid[0];
      playback.seek(toVideo(first.t));
      setMessage(`격자 밖 노트 ${offGrid.length}개 — 첫 노트 위치(${first.t.toFixed(3)}초)로 이동했습니다.`, true);
      return;
    }
  } else if (!doc.timing.length) {
    const ok = await askConfirm('타이밍(BPM)이 없는 채보입니다. 그래도 다운로드할까요?', '다운로드');
    if (!ok) return;
  }
  doc.version += 1;   // 저장할 때마다 1씩 증가 (SPEC 4.8)
  const data = chartData();
  downloadJson(downloadFileName(), data);
  writeAutosave({ chart: data, cursorVideo: playback.now() });
  const dest = difficultyIdOf(doc.difficulty) ? `data/charts/${doc.stageId}/` : 'data/charts/';
  setMessage(`${downloadFileName()} (version ${doc.version}, 노트 ${data.notes.length}개, BPM 구간 ${data.timing?.length ?? 0}개)을 내려받았습니다. 게임에 넣을 자리: ${dest}`);
  refreshControls();
}

// ---------- 화면 갱신 ----------
function refreshControls() {
  const video = playback.now();
  const duration = playback.duration;
  $('btn-play').textContent = playback.isPlaying ? '❚❚ 일시정지' : '▶ 재생';
  $('time-text').textContent = `${video.toFixed(3)} / ${duration.toFixed(1)}초`;
  const rate = playback.rate;
  document.querySelectorAll('#rate-buttons .btn').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.rate) === rate));
  document.querySelectorAll('#target-buttons .btn').forEach((b) => b.classList.toggle('is-active', b.dataset.target === ui.editTarget));
  document.querySelectorAll('#division-buttons .btn').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.division) === ui.division));
  $('btn-snap').textContent = ui.snapOn ? '켜짐' : '꺼짐';
  $('btn-snap').classList.toggle('is-active', ui.snapOn);
  const { loopA, loopB } = playback;
  $('loop-text').textContent = loopA != null || loopB != null
    ? `A ${loopA != null ? loopA.toFixed(2) : '-'} · B ${loopB != null ? loopB.toFixed(2) : '-'}` : '꺼짐';
  const sec = doc.section;
  $('section-text').textContent = sec
    ? `${sec.startSec != null ? sec.startSec.toFixed(2) : '처음'} ~ ${sec.endSec != null ? sec.endSec.toFixed(2) : '끝'}초` : '없음 (영상 전체)';
  $('stats-text').textContent = doc.isLoaded
    ? `노트 ${doc.notes.length}개 (tap ${doc.tapCount} · hold ${doc.holdCount}) · 박 ${doc.beats.length}개 · 선택 ${doc.selection.size}개 · version ${doc.version}`
    : '열린 채보 없음';
  $('btn-undo').disabled = !doc.history.canUndo;
  $('btn-redo').disabled = !doc.history.canRedo;
  $('file-info').textContent = doc.isLoaded ? `→ ${downloadFileName()}` : '';
  // 진행 막대
  const pct = (v) => (duration ? `${Math.min(100, Math.max(0, (v / duration) * 100))}%` : '0%');
  $('progress-fill').style.width = pct(video);
  $('progress-head').style.left = pct(video);
  const secEl = $('progress-section');
  secEl.hidden = !sec;
  if (sec) {
    secEl.style.left = pct(sec.startSec ?? 0);
    secEl.style.width = `calc(${pct(sec.endSec ?? duration)} - ${pct(sec.startSec ?? 0)})`;
  }
  const loopEl = $('progress-loop');
  loopEl.hidden = loopA == null || loopB == null;
  if (!loopEl.hidden) {
    loopEl.style.left = pct(loopA);
    loopEl.style.width = `calc(${pct(loopB)} - ${pct(loopA)})`;
  }
  $('help-lane-keys').textContent = `레인 키 (${laneLabels().join(' ')})`;
}

doc.onChange(() => { refreshControls(); scheduleSave(); });
settings.onChange(refreshControls);

// ---------- 매 프레임 ----------
function frame() {
  requestAnimationFrame(frame);
  playback.tick();
  const video = playback.now();
  const chartTime = toChart(video);

  if (test) {
    test.session.update(chartTime);
    // 끝까지 갔거나, 영상이 멈췄으면(직접 클릭 등) 편집 화면으로
    if (test.session.isFinished(chartTime) || !playback.isPlaying) endTest(true);
  }

  // 메트로놈: BPM 격자의 박(마디 첫 박 포함)을 영상 시각으로 바꿔 미리 예약
  metronome.tick({
    playing: playback.isPlaying && doc.timing.length > 0,
    videoTime: video,
    rate: playback.rate,
    beatsAhead: (fromVideo, toVideo2) => gridLines({ timing: doc.timing }, 1, toChart(fromVideo), toChart(toVideo2))
      .filter((l) => l.kind !== 'sub')
      .map((l) => ({ t: toVideo(l.t), kind: l.kind })),
  });

  timeline = makeTimeline(layout, chartTime, BASE_SCROLL_PX_PER_SEC * zoom());
  const drawState = {
    timeline, doc, toChartTime: toChart, snapDivision: ui.division, editTarget: ui.editTarget,
    hover: ui.hover, band: ui.band, testResults: ui.testResults, flagged: ui.flagged,
    loopA: playback.loopA, loopB: playback.loopB, playing: playback.isPlaying || !!test, cursorVideo: video,
  };
  drawPlayFrame(g, layout, {
    gameTime: chartTime,
    notes: test ? test.session.judge.notes : (doc.isLoaded ? doc.notes : null),
    pressed, flashAt, hitEffects,
    keys: laneLabels(),
    judge: test ? test.session.judge : null,
    scrollSpeed: zoom(),
    progress: null,
    underlay: doc.isLoaded ? (gg, ll) => drawUnderlay(gg, ll, drawState) : null,
    overlay: doc.isLoaded ? (gg, ll) => drawOverlay(gg, ll, drawState) : null,
  });

  // 재생 중에는 시각 표시를 계속 갱신
  if (playback.isPlaying) {
    $('time-text').textContent = `${video.toFixed(3)} / ${playback.duration.toFixed(1)}초`;
    const d = playback.duration;
    const pct = d ? `${Math.min(100, (video / d) * 100)}%` : '0%';
    $('progress-fill').style.width = pct;
    $('progress-head').style.left = pct;
  }
}

// ---------- 커서 이동 ----------
const isEditable = () => doc.isLoaded && !playback.isPlaying && !test && !ui.dialogOpen;

function moveCursor(direction, big = false) {
  const chart = toChart(playback.now());
  let next;
  if (big) next = chart + direction * 1;
  else if (ui.snapOn) next = stepTime(chart, direction, doc, ui.division, 0.1);
  else next = chart + direction * 0.05;
  playback.seek(toVideo(next));
}

canvas.addEventListener('wheel', (e) => {
  if (!doc.isLoaded || test) return;
  e.preventDefault();
  if (playback.isPlaying) return;
  ui.wheelAcc = (ui.wheelAcc || 0) + e.deltaY * (e.deltaMode === 1 ? 33 : 1);
  while (Math.abs(ui.wheelAcc) >= WHEEL_STEP_PX) {
    const dir = ui.wheelAcc < 0 ? 1 : -1;   // 휠을 위로 = 미래(위쪽)로
    moveCursor(dir, e.shiftKey);
    ui.wheelAcc += dir * WHEEL_STEP_PX;
  }
}, { passive: false });

// ---------- 마우스 편집 ----------
attachMouseEditing({
  canvas,
  doc,
  getTimeline: () => timeline,
  snap,
  snapHoldEnd: holdEnd,
  isEditable,
  getEditTarget: () => ui.editTarget,
  setHover: (hv) => { ui.hover = hv; },
  setBand: (b) => { ui.band = b; },
});

// ---------- 테스트 플레이 ----------
function startTest() {
  if (!doc.isLoaded || test || !playback.ready) return;
  // 키음: 사용자 입력(P 키·버튼) 안에서 AudioContext를 켜고, 소리 파일을 미리 불러 둔다
  if (doc.notes.some((n) => n.sound)) { keysound.ensureContext(); keysound.preload(); }
  const returnTo = playback.now();
  const startChart = Math.max(0, toChart(returnTo) - TEST_LEAD_IN_SEC);
  test = { session: new TestPlaySession(doc.notes, startChart), returnTo };
  ui.testResults = test.session.results;
  doc.selection.clear();
  liveHolds.fill(null);
  playback.seek(toVideo(startChart));
  playback.play();
  setBanner('테스트 플레이 중 · Space / Esc: 끝내기');
  canvas.focus({ preventScroll: true });
}

function endTest(showResult) {
  if (!test) return;
  const { session, returnTo } = test;
  test = null;
  setBanner('');
  playback.pause();
  playback.seek(returnTo);
  // 결과를 노트 위에 잠깐 보여 주기 위해 표시 시작 시각을 지금으로
  const now = performance.now();
  for (const r of session.results.values()) r.atPerf = now;
  ui.testResults = session.results;
  if (showResult) {
    const s = session.stats;
    setMessage(`테스트 결과: ${s.accuracy.toFixed(1)}% · PERFECT ${s.counts.PERFECT} · GREAT ${s.counts.GREAT} · GOOD ${s.counts.GOOD} · MISS ${s.counts.MISS} · 최대 콤보 ${s.maxCombo}`);
  }
}

// ---------- 레인 키: 재생 중 실시간 추가 / 테스트 플레이 판정 ----------
const laneInput = listenLaneKeys(() => settings.get().laneKeys, {
  onLaneDown(lane, ts) {
    if (ui.dialogOpen || ui.settingsPanel) return;
    pressed[lane] = true;
    flashAt[lane] = performance.now();
    const chartTime = toChart(playback.timeAt(ts));
    if (test) {
      const name = test.session.press(lane, chartTime);
      if (name) hitEffects.push({ lane, atPerf: performance.now(), name });
      if (name && name !== 'MISS') keysound.play(test.session.takeHitSound());
      return;
    }
    if (playback.isPlaying && doc.isLoaded) liveHolds[lane] = { t: chartTime, perf: ts };
  },
  onLaneUp(lane, ts) {
    pressed[lane] = false;
    const chartTime = toChart(playback.timeAt(ts));
    if (test) { test.session.release(lane, chartTime); return; }
    const start = liveHolds[lane];
    if (!start) return;
    liveHolds[lane] = null;
    // 녹화 모드와 같은 기준: 0.25초 이상 눌렀으면 hold
    const long = isLongPress((ts - start.perf) / 1000);
    const t = snap(start.t);
    doc.change((d) => {
      if (long) d.addNote({ t, lane, type: 'hold', dur: holdEnd(t, chartTime) - t });
      else d.addNote({ t, lane, type: 'tap' });
    });
    hitEffects.push({ lane, atPerf: performance.now(), name: null });
    if (hitEffects.length > 24) hitEffects.shift();
  },
  onEscape() {
    if (ui.dialogOpen) return;
    if (ui.settingsPanel) { ui.settingsPanel.close(); return; }
    if (test) { endTest(true); return; }
    doc.selection.clear();
    ui.flagged = new Set();
    doc.emit();
  },
  extraKeys: {
    Space() {
      if (ui.dialogOpen || ui.settingsPanel || !doc.isLoaded) return;
      if (test) { endTest(true); return; }
      playback.toggle();
    },
  },
});
void laneInput;
keepFocusOutOfIframe(canvas);

// ---------- 단축키 (일시정지 중 편집) ----------
const isTypingTarget = (el) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(el?.tagName);

function selectedIds() {
  return [...doc.selection];
}

function copySelection() {
  const sel = doc.selectedNotes();
  if (!sel.length) return;
  const base = Math.min(...sel.map((n) => n.t));
  ui.clipboard = sel.map((n) => ({ dt: n.t - base, lane: n.lane, type: n.type, dur: n.dur, sound: n.sound }));
  setMessage(`노트 ${sel.length}개 복사`);
}

function pasteAtCursor() {
  if (!ui.clipboard.length) return;
  const base = snap(toChart(playback.now()));
  doc.change((d) => {
    d.selection.clear();
    for (const c of ui.clipboard) {
      const note = d.addNote({ t: base + c.dt, lane: c.lane, type: c.type, dur: c.dur, sound: c.sound });
      if (note) d.selection.add(note.id);
    }
  });
  setMessage(`노트 ${doc.selection.size}개 붙여넣기`);
}

function setSectionEdge(which) {
  const now = round3(playback.now());
  const sec = { startSec: doc.section?.startSec ?? null, endSec: doc.section?.endSec ?? null };
  sec[which === 'start' ? 'startSec' : 'endSec'] = now;
  if (sec.startSec != null && sec.endSec != null && sec.endSec <= sec.startSec) {
    setMessage('구간 끝은 시작보다 뒤여야 합니다.', true);
    return;
  }
  doc.change((d) => { d.section = sec; });
}

window.addEventListener('keydown', (e) => {
  if (isTypingTarget(e.target) || e.target?.closest?.('[data-capturing-key]') || ui.dialogOpen || ui.settingsPanel) return;
  if (!doc.isLoaded) return;
  const ctrl = e.ctrlKey || e.metaKey;

  // 되돌리기는 재생 중에도 가능 (실시간 추가를 취소할 수 있게)
  if (ctrl && (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey))) { e.preventDefault(); doc.redo(); return; }
  if (ctrl && e.code === 'KeyZ') { e.preventDefault(); doc.undo(); return; }

  // 재생 중에도 되는 키: T(탭 BPM), M(메트로놈), 1~6(스냅 분할). 단, 재생 중 레인 키와 겹치면 레인 키가 우선.
  const isLaneKeyWhilePlaying = (playback.isPlaying || test) && settings.get().laneKeys.includes(e.code);
  if (!ctrl && !e.altKey && !isLaneKeyWhilePlaying) {
    if (e.code === 'KeyT' && !test) { e.preventDefault(); timingPanel.tap(e.timeStamp); return; }
    if (e.code === 'KeyM') { e.preventDefault(); timingPanel.toggleMetronome(); return; }
    const digit = DIVISION_KEYS[e.code];
    if (digit != null) { e.preventDefault(); setDivision(digit); return; }
  }

  // 그 밖에는 재생 중에 레인 키(실시간 추가)·Space·Esc만 쓴다. 일시정지 중 레인 키는 아래 단축키로만 동작한다.
  if (playback.isPlaying || test) return;

  switch (e.code) {
    case 'ArrowUp': e.preventDefault(); moveCursor(1, e.shiftKey); return;
    case 'ArrowDown': e.preventDefault(); moveCursor(-1, e.shiftKey); return;
    case 'ArrowLeft':
    case 'ArrowRight': {
      e.preventDefault();
      const dir = e.code === 'ArrowLeft' ? -1 : 1;
      const sel = doc.selectedNotes();
      if (!sel.length || sel.some((n) => n.lane + dir < 0 || n.lane + dir >= LANE_COUNT)) return;
      doc.change(() => { for (const n of sel) n.lane += dir; });
      return;
    }
    case 'Delete':
    case 'Backspace':
      e.preventDefault();
      if (doc.selection.size) doc.change((d) => d.removeNotes(selectedIds()));
      return;
    case 'KeyH': {
      if (ctrl || !doc.selection.size) return;
      const first = doc.selectedNotes()[0];
      doc.change((d) => d.toggleHold(selectedIds(), gridStepAt(first.t, doc, ui.division, 0.5)));
      return;
    }
    case 'KeyB':
      if (ctrl) return;
      doc.change((d) => d.addBeat(round3(toChart(playback.now()))));
      return;
    case 'BracketLeft': setSectionEdge('start'); return;
    case 'BracketRight': setSectionEdge('end'); return;
    case 'KeyP': if (!ctrl) startTest(); return;
    case 'KeyA': if (ctrl) { e.preventDefault(); doc.notes.forEach((n) => doc.selection.add(n.id)); doc.emit(); } return;
    case 'KeyC': if (ctrl) { e.preventDefault(); copySelection(); } return;
    case 'KeyV': if (ctrl) { e.preventDefault(); pasteAtCursor(); } return;
    default:
  }
});

// ---------- 버튼 ----------
function focusCanvas() {
  canvas.focus({ preventScroll: true });
}

$('btn-open').addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', (e) => {
  openFile(e.target.files[0]);
  e.target.value = '';
});
$('btn-download').addEventListener('click', downloadChart);
$('btn-play').addEventListener('click', () => { if (test) endTest(true); else playback.toggle(); focusCanvas(); });
$('btn-test').addEventListener('click', () => { startTest(); });
$('btn-undo').addEventListener('click', () => { doc.undo(); focusCanvas(); });
$('btn-redo').addEventListener('click', () => { doc.redo(); focusCanvas(); });
$('btn-zoom-in').addEventListener('click', () => { ui.zoomIndex = Math.min(ZOOM_STEPS.length - 1, ui.zoomIndex + 1); focusCanvas(); });
$('btn-zoom-out').addEventListener('click', () => { ui.zoomIndex = Math.max(0, ui.zoomIndex - 1); focusCanvas(); });
$('btn-loop-a').addEventListener('click', () => { playback.loopA = round3(playback.now()); refreshControls(); focusCanvas(); });
$('btn-loop-b').addEventListener('click', () => { playback.loopB = round3(playback.now()); refreshControls(); focusCanvas(); });
$('btn-loop-clear').addEventListener('click', () => { playback.loopA = null; playback.loopB = null; refreshControls(); focusCanvas(); });
$('btn-section-start').addEventListener('click', () => { setSectionEdge('start'); focusCanvas(); });
$('btn-section-end').addEventListener('click', () => { setSectionEdge('end'); focusCanvas(); });
$('btn-section-clear').addEventListener('click', () => { if (doc.section) doc.change((d) => { d.section = null; }); focusCanvas(); });
$('btn-snap').addEventListener('click', () => { ui.snapOn = !ui.snapOn; refreshControls(); focusCanvas(); });
$('btn-settings').addEventListener('click', () => {
  ui.settingsPanel = openSettingsPanel(document.body, { settings }, {
    fixed: true,
    onClose: () => { ui.settingsPanel = null; focusCanvas(); },
  });
});

setChildren($('rate-buttons'), RATES.map((r) => h('button', {
  type: 'button', class: 'btn btn-small', 'data-rate': r,
  onClick: () => { playback.setRate(r); focusCanvas(); },
}, `${r}×`)));
setChildren($('target-buttons'), [['notes', '노트'], ['beats', '박']].map(([key, label]) => h('button', {
  type: 'button', class: 'btn btn-small', 'data-target': key,
  onClick: () => { ui.editTarget = key; ui.hover = null; refreshControls(); focusCanvas(); },
}, label)));
// 스냅 분할 버튼: 2분할 계열(1/1·1/2·1/4)과 3분할 계열(1/3·1/6·1/12)을 색으로 구분, 숫자키 1~6
const DIVISION_KEYS = {};
SNAP_DIVISIONS.forEach((d, i) => { DIVISION_KEYS[`Digit${i + 1}`] = d; DIVISION_KEYS[`Numpad${i + 1}`] = d; });
function setDivision(d) {
  ui.division = d;
  refreshControls();
  setMessage(`스냅 분할 1/${d} (${divisionFamily(d) === 'triple' ? '3분할 계열' : '2분할 계열'})`);
}
setChildren($('division-buttons'), SNAP_DIVISIONS.map((d, i) => h('button', {
  type: 'button', class: `btn btn-small division-${divisionFamily(d)}`, 'data-division': d, title: `숫자키 ${i + 1}`,
  onClick: () => { setDivision(d); focusCanvas(); },
}, `1/${d}`)));

// 타이밍 패널 (BPM 구간, 메트로놈, 탭 BPM, 박 기록 맞춤, 격자 맞추기)
const timingPanel = createTimingPanel({
  container: $('timing-panel'),
  doc,
  metronome,
  getCursorChart: () => toChart(playback.now()),
  getDivision: () => ui.division,
  // 탭 시각: 재생 중이면 영상 기준 시각(배속과 무관한 BPM), 멈춰 있으면 실제 시각
  getTapTime: (perfMs) => (playback.isPlaying ? toChart(playback.timeAt(perfMs)) : perfMs / 1000),
  setMessage,
  setFlagged: (set) => { ui.flagged = set; },
  focusCanvas,
});
doc.onChange(() => timingPanel.render());

// 스테이지 고르기: 열린 채보가 있으면 그 채보의 스테이지(영상)를 바꾸고, 없으면 빈 채보로 시작
$('stage-select').addEventListener('change', async (e) => {
  const id = e.target.value;
  e.target.blur();
  if (!id) return;
  const stage = findStage(id);
  if (doc.isLoaded) {
    if (id === doc.stageId) return;
    const ok = await askConfirm(`이 채보의 스테이지를 ${stage.label} ${stage.region}(으)로 바꿀까요? 영상이 바뀝니다.`, '바꾸기');
    if (!ok) { e.target.value = doc.stageId; return; }
    doc.stageId = id;
    await playback.load(stage.song.youtube.videoId, playback.now());
    doc.emit();
    return;
  }
  await loadParsed({ stageId: id, version: 0, offsetMs: 0, section: null, beats: [], notes: [], sourceFormat: 'chart' },
    { cursorVideo: 0 });
  setMessage(`${stage.label} ${stage.region} 빈 채보를 시작했습니다. 박은 녹화 모드에서 Space로 찍거나, "박" 편집으로 추가하세요.`);
});

// 진행 막대 드래그로 이동
(function setupProgressBar() {
  const bar = $('progress');
  let dragging = false;
  const seekAt = (clientX) => {
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    if (playback.duration) playback.seek(ratio * playback.duration);
  };
  bar.addEventListener('pointerdown', (e) => {
    if (!doc.isLoaded || test) return;
    dragging = true;
    bar.setPointerCapture(e.pointerId);
    seekAt(e.clientX);
  });
  bar.addEventListener('pointermove', (e) => { if (dragging) seekAt(e.clientX); });
  bar.addEventListener('pointerup', () => { dragging = false; focusCanvas(); });
}());

// 끌어다 놓기로 파일 열기
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('is-dragging'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('is-dragging'); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('is-dragging');
  openFile(e.dataTransfer?.files?.[0]);
});

// 창을 닫기 전에 바로 저장
window.addEventListener('beforeunload', () => {
  if (doc.isLoaded) writeAutosave({ chart: chartData(), cursorVideo: playback.now() });
});

// ---------- 시작 ----------
async function boot() {
  if (location.protocol === 'file:') {
    setMessage('chart-editor.html을 파일로 직접 열면 영상이 동작하지 않습니다. python3 -m http.server 8000 으로 띄운 뒤 http://localhost:8000/chart-editor.html 로 여세요.', true);
    return;
  }
  try {
    stagesData = await (await fetch('data/stages.json', { cache: 'no-cache' })).json();
  } catch (err) {
    setMessage(`data/stages.json을 읽지 못했습니다: ${err.message}`, true);
    return;
  }
  fillStageSelect();
  try { difficulties = (await loadChartIndex()).difficulties; } catch { /* 기본 목록 사용 */ }
  fillDifficultySelect();
  refreshControls();
  requestAnimationFrame(frame);

  // 자동 저장된 작업이 있으면 이어서 할지 묻는다
  const saved = readAutosave();
  if (saved) {
    const when = saved.savedAt ? new Date(saved.savedAt).toLocaleString('ko-KR') : '';
    let noteCount = 0;
    try { noteCount = parseChartFile(saved.chart).notes.length; } catch { /* 아래에서 다시 처리 */ }
    const resume = await askConfirm(
      `이전에 작업하던 채보가 있습니다: ${saved.chart.stageId} · version ${saved.chart.version ?? 0} · 노트 ${noteCount}개 (${when}). 이어서 할까요?`,
      '이어서 하기', '새로 시작');
    if (resume) {
      try {
        await loadParsed(parseChartFile(saved.chart), { cursorVideo: saved.cursorVideo ?? null, sourceName: '자동 저장' });
      } catch (err) {
        setMessage(`자동 저장을 불러오지 못했습니다: ${err.message}`, true);
      }
    } else {
      clearAutosave();
    }
  }
}

boot();

// 시험·디버그용
window.__chartEditor = { doc, playback, ui, metronome, keysound, get test() { return test; }, startTest, endTest };
