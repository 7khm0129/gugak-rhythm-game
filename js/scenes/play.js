// 플레이 화면 (SPEC 4.1, 4.3, 4.4, 4.6, 4.7)
// - 가운데 6레인(캔버스), 옆에 유튜브 영상 패널(가리지 않음)
// - 시간은 모두 영상 기준 보간 시계(youtubeClock.js)를 쓴다.
// - 채보(data/charts/{id}.json)가 있으면 노트 판정, 없으면 자유 연주 모드
// - mode가 'editor'이면 채보 녹화 모드(?editor=1)

import { h, setChildren } from '../util/dom.js';
import { loadYouTubeApi, createYoutubePlayer, describeYoutubeError, PLAYER_STATE } from '../engine/youtubePlayer.js';
import { YoutubeClock } from '../engine/youtubeClock.js';
import { listenLaneKeys, keepFocusOutOfIframe } from '../engine/input.js';
import { loadChart, loadChartIndex } from '../engine/chart.js';
import { Judge } from '../engine/judge.js';
import { ChartRecorder, LONG_PRESS_SEC } from '../engine/chartRecorder.js';
import { keyCodeLabel } from '../engine/keyBindings.js';
import { computeLaneLayout, drawPlayFrame, LANE_COUNT } from '../engine/renderer.js';
import { openSettingsPanel } from './settingsPanel.js';

// 자동 재생이 막혔다고 보고 "재생 시작" 버튼을 보여 줄 때까지 기다리는 시간
const AUTOPLAY_FALLBACK_MS = 3000;
// 영상이 시작 구간에 들어왔다고 볼 여유 (초)
const START_TOLERANCE_SEC = 0.5;
// 녹화 모드 재생 속도 선택지 (SPEC 4.7)
const EDITOR_RATES = [1, 0.75, 0.5];

export function mount(root, ctx, { stageId, mode = 'play', difficulty = null }) {
  const stage = ctx.findStage(stageId);
  const youtube = stage?.song?.youtube;
  if (!stage || !youtube?.videoId) {
    ctx.go(stage ? 'stageInfo' : 'map', { stageId });
    return null;
  }

  const isEditor = mode === 'editor';
  // 키음용 AudioContext는 사용자 입력 안에서 켜야 한다. 이 화면은 난이도 버튼 클릭(또는 Enter) 안에서 열린다.
  if (!isEditor) ctx.keysound.ensureContext();
  // 재생 구간: stages.json의 startSec/endSec. 채보에 section이 있으면 채보를 불러온 뒤 그 구간으로 바꾼다 (SPEC 4.5)
  let startSec = youtube.startSec ?? 0;
  let endSec = youtube.endSec ?? null;
  // 레인 키 배치는 설정(localStorage)에서 읽는다. 플레이·녹화 모드 공용 (SPEC 4.1)
  const laneCodes = () => ctx.settings.get().laneKeys;
  const laneLabels = () => laneCodes().map(keyCodeLabel);
  const keyHelpText = () => {
    const labels = laneLabels();
    return `${labels.slice(0, 3).join(' ')}  /  ${labels.slice(3).join(' ')}  ·  ESC 일시정지`;
  };
  const recording = ctx.findRecording(stage.song.creditId);
  const debug = new URLSearchParams(location.search).get('debug') === '1';

  // ---------- 화면 구성 ----------
  const canvas = h('canvas', { class: 'lane-canvas', tabindex: '-1', 'aria-label': '플레이 레인' });
  const modeBadge = h('div', { class: 'mode-badge', hidden: true });
  const statusBox = h('div', { class: 'play-status', hidden: true });
  const overlayHost = h('div', { class: 'lane-overlay-host' });
  // 녹화 모드: Space를 길게 누르는 동안 "롱노트 기록 중" 표시
  const holdIndicator = h('div', { class: 'hold-indicator', hidden: true });
  // 플레이 화면 위쪽: 스테이지 이름과 난이도 (SPEC 2.2)
  const difficultyChip = h('span', { class: 'difficulty-chip' }, '');
  const playTitle = h('div', { class: 'play-title' }, `${stage.label} · ${stage.region}`);
  const lanePanel = h('section', { class: 'lane-panel' }, canvas, playTitle, modeBadge, holdIndicator, statusBox, overlayHost);

  const playerHost = h('div', { class: 'yt-host' });
  // ----- 녹화 모드 패널 (SPEC 4.7): 재생 속도, 박 수, 마지막 박 간격, 다운로드 -----
  const recordCountEl = h('strong', {}, '0');
  const beatCountEl = h('strong', {}, '0');
  const longCountEl = h('strong', {}, '0');
  const beatIntervalEl = h('strong', {}, '-');
  const beatLog = h('ol', { class: 'beat-log' });   // 최근 기록 (박 / 롱노트 구분)
  const noteLog = h('ol', { class: 'beat-log' });   // 최근 레인 기록 (tap / hold 구분)
  const tapCountEl = h('strong', {}, '0');
  const holdCountEl = h('strong', {}, '0');
  const keyHelpEl = h('p', { class: 'key-help' }, keyHelpText());
  // 설정에서 키 배치를 바꾸면 안내 문구도 바로 바꾼다 (레인 아래 키 이름은 매 프레임 다시 그림)
  // 노래 소리(SPEC 4.4)도 설정이 바뀌면 바로 영상에 반영 (일시정지 메뉴에서 바꿔도)
  const stopSettingsWatch = ctx.settings.onChange((s) => {
    keyHelpEl.textContent = keyHelpText();
    applyMusicVolume(s.musicVolume);
  });
  function applyMusicVolume(volume) {
    try { player?.setVolume?.(volume); } catch { /* 플레이어 준비 전 */ }
  }
  const rateButtons = EDITOR_RATES.map((rate) => h('button', {
    type: 'button',
    class: `btn btn-rate ${rate === 1 ? 'is-active' : ''}`,
    onClick: () => changePlaybackRate(rate),
  }, `${rate}×`));
  const rateNote = h('span', { class: 'muted' }, '');
  const editorBox = isEditor
    ? h('div', { class: 'editor-box' },
      h('div', { class: 'editor-rates' }, h('span', {}, '재생 속도'), rateButtons, rateNote),
      h('div', { class: 'editor-logs' },
        h('div', {},
          h('p', {}, 'Space — 박: ', beatCountEl, ' · 롱노트: ', longCountEl, ' · 마지막 박 간격 ', beatIntervalEl),
          beatLog),
        h('div', {},
          h('p', {}, '레인 키 — tap: ', tapCountEl, ' · hold: ', holdCountEl, ' (합계 ', recordCountEl, ')'),
          noteLog),
      ),
      h('p', { class: 'muted' }, `짧게: 박·tap · ${LONG_PRESS_SEC}초 이상 누름: 롱노트·hold · Backspace: 마지막 박/롱노트 지우기`),
      h('button', { type: 'button', class: 'btn', onClick: () => recorder.download() }, `${stage.id}-beats.json 다운로드`),
      h('p', { class: 'muted' }, '기록 시각은 재생 속도와 상관없이 영상 시각(초) 기준입니다.'))
    : null;

  const videoPanel = h('section', { class: 'video-panel' },
    h('header', { class: 'video-head' },
      h('p', { class: 'info-stage' }, `${stage.label} · ${stage.region} `, difficultyChip),
      h('h2', {}, stage.song.title),
    ),
    h('div', { class: 'video-frame' }, playerHost),
    recording ? h('p', { class: 'video-credit' }, recording.source, recording.performance ? ` · ${recording.performance}` : '') : null,
    keyHelpEl,
    editorBox,
  );

  root.append(h('div', { class: 'play-layout' }, lanePanel, videoPanel));
  const g = canvas.getContext('2d');
  let layout = computeLaneLayout(400, 600);

  // ---------- 상태 ----------
  let destroyed = false;
  let rafId = 0;
  let player = null;
  let clock = null;
  let phase = 'loading';          // loading → waiting(영상 준비) → running → ended / paused / error
  let phaseBeforePause = 'waiting';
  let pauseMenu = null;
  let settingsPanel = null;
  let chartNotes = null;
  let chartOffsetMs = 0;
  let judge = null;
  let freeMode = false;
  let difficultyName = null;   // 난이도 이름 (예: 보통)

  // ----- 장구 키음 (SPEC 4.6) -----
  // 덩(chord)은 레인마다 펼쳐져 있으므로, 같은 chordId 중 처음 맞힌 키에서만 한 번 낸다.
  const soundedChords = new Set();
  function playNoteSound(note) {
    if (!note?.sound || isEditor || freeMode) return;
    if (note.chord) {
      if (soundedChords.has(note.chordId)) return;
      soundedChords.add(note.chordId);
    }
    ctx.keysound.play(note.sound);   // 판정이 난 순간 바로 재생 (예약 없음)
  }
  let pressCount = 0;
  let autoplayTimer = 0;
  const recorder = isEditor ? new ChartRecorder(stage.id, LANE_COUNT) : null;
  const pressed = new Array(LANE_COUNT).fill(false);
  const flashAt = new Array(LANE_COUNT).fill(-Infinity);
  const hitEffects = [];   // 타격 이펙트 { lane, atPerf, name }

  // 싱크 오프셋: 게임 시각 = 영상 시각 - (설정 오프셋 + 채보 오프셋)
  const offsetSec = () => (ctx.settings.get().offsetMs + chartOffsetMs) / 1000;

  // 녹화 모드에서 기록할 시각 (영상 시각, 초).
  // 오프셋(ms)은 실제 시간 기준이라, 느리게 재생할 때는 영상 시각으로 바꾸려면 재생 속도를 곱한다.
  function recordTimeAt(eventTimeMs) {
    const rate = player?.getPlaybackRate?.() || 1;
    return clock.timeAt(eventTimeMs) - offsetSec() * rate;
  }

  function addHitEffect(lane, name) {
    hitEffects.push({ lane, atPerf: performance.now(), name });
    if (hitEffects.length > 24) hitEffects.shift();
  }

  function updateEditorStats() {
    if (!recorder) return;
    recordCountEl.textContent = String(recorder.count);
    beatCountEl.textContent = String(recorder.tapBeatCount);
    longCountEl.textContent = String(recorder.longBeatCount);
    const gap = recorder.lastBeatInterval;
    beatIntervalEl.textContent = gap == null ? '-' : `${gap.toFixed(3)}초`;
    tapCountEl.textContent = String(recorder.tapCount);
    holdCountEl.textContent = String(recorder.holdCount);
    const labels = laneLabels();
    setChildren(noteLog, recorder.recentNotes(6).map((n) => (n.type === 'hold'
      ? h('li', { class: 'beat-long' }, h('span', { class: 'beat-kind' }, 'hold'), ` ${labels[n.lane]} · ${n.t.toFixed(3)}초 · 길이 ${n.dur.toFixed(3)}초`)
      : h('li', { class: 'beat-tap' }, h('span', { class: 'beat-kind' }, 'tap'), ` ${labels[n.lane]} · ${n.t.toFixed(3)}초`))));
    setChildren(beatLog, recorder.recentBeats(6).map((b) => (b.dur == null
      ? h('li', { class: 'beat-tap' }, h('span', { class: 'beat-kind' }, '박'), ` ${b.t.toFixed(3)}초`)
      : h('li', { class: 'beat-long' }, h('span', { class: 'beat-kind' }, '롱노트'), ` ${b.t.toFixed(3)}초 · 길이 ${b.dur.toFixed(3)}초`))));
  }

  // Space를 누르고 있던 기록을 마무리 (일시정지·종료 때 keyup을 못 받는 경우)
  function finishSpaceHold(perfMs) {
    if (!recorder?.isSpaceHeld() || !clock) return;
    recorder.endSpace(recordTimeAt(perfMs), perfMs);
    updateEditorStats();
  }

  // 녹화 모드 재생 속도 (유튜브 setPlaybackRate). 시계 기준점은 onPlaybackRateChange에서 다시 잡는다.
  function changePlaybackRate(rate) {
    try { player?.setPlaybackRate(rate); } catch { /* 플레이어 준비 전 */ }
    canvas.focus({ preventScroll: true });   // Space가 버튼으로 가지 않게
  }

  function handlePlaybackRateChange() {
    const actual = player.getPlaybackRate();
    if (clock?.running) clock.resyncAnchor();   // 속도가 바뀐 순간부터 새 속도로 보간
    if (recorder) recorder.playbackRate = actual;
    rateButtons.forEach((b, i) => b.classList.toggle('is-active', EDITOR_RATES[i] === actual));
    rateNote.textContent = EDITOR_RATES.includes(actual) ? '' : `(현재 ${actual}×)`;
  }

  function setStatus(text, action) {
    setChildren(statusBox, h('p', {}, text), action);
    statusBox.hidden = false;
  }
  function clearStatus() {
    statusBox.hidden = true;
    statusBox.replaceChildren();
  }

  // ---------- 캔버스 크기 ----------
  const resizeObserver = new ResizeObserver(() => {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    layout = computeLaneLayout(rect.width, rect.height);
  });
  resizeObserver.observe(canvas);

  // ---------- 입력 ----------
  const input = listenLaneKeys(laneCodes, {
    onLaneDown(lane, eventTimeMs) {
      if (phase === 'paused' || phase === 'ended' || phase === 'error' || settingsPanel) return;
      pressed[lane] = true;
      flashAt[lane] = performance.now();
      pressCount += 1;
      // 소리는 내지 않는다 (SPEC 4.6). 레인 빛남 + 타격 이펙트만.
      if (phase !== 'running' || !clock) return;
      if (recorder) {
        recorder.press(lane, recordTimeAt(eventTimeMs), eventTimeMs);
        addHitEffect(lane, null);
        return;
      }
      if (judge) {
        // 누른 순간(이벤트 timeStamp)의 영상 시각으로 판정한다.
        const result = judge.press(lane, clock.timeAt(eventTimeMs) - offsetSec());
        if (result) addHitEffect(lane, result);
        // 장구 키음: 맞혔을 때(PERFECT·GREAT·GOOD)만, sound가 있는 노트만 (SPEC 4.6)
        if (result && result !== 'MISS') playNoteSound(judge.lastHitNote);
      } else {
        addHitEffect(lane, null);   // 자유 연주 모드
      }
    },
    onLaneUp(lane, eventTimeMs) {
      pressed[lane] = false;
      if (!clock) return;
      if (recorder) {
        recorder.release(lane, recordTimeAt(eventTimeMs), eventTimeMs);
        updateEditorStats();
        return;
      }
      judge?.release(lane, clock.timeAt(eventTimeMs) - offsetSec());
    },
    // 녹화 모드 전용: 박자 탭 (짧게 = 박, LONG_PRESS_SEC 이상 = 롱노트 구간)
    extraKeys: isEditor ? {
      Space(eventTimeMs) {
        if (phase !== 'running' || !clock) return;
        recorder.startSpace(recordTimeAt(eventTimeMs), eventTimeMs);
        for (let lane = 0; lane < LANE_COUNT; lane++) flashAt[lane] = performance.now();
      },
      Backspace() {
        recorder.undoBeat();
        updateEditorStats();
      },
    } : {},
    extraKeyUps: isEditor ? {
      Space(eventTimeMs) {
        if (!recorder.isSpaceHeld() || !clock) return;
        recorder.endSpace(recordTimeAt(eventTimeMs), eventTimeMs);
        updateEditorStats();
      },
    } : {},
    onEscape() {
      if (settingsPanel) { settingsPanel.close(); return; }
      if (pauseMenu) { resumePlay(); return; }
      if (phase === 'waiting' || phase === 'running') openPauseMenu(false);
    },
  });
  const stopFocusGuard = keepFocusOutOfIframe(canvas);

  // ---------- 일시정지 메뉴 (레인 영역 안에만 띄움: 영상 패널을 가리지 않음) ----------
  function openPauseMenu(causedByVideo) {
    if (pauseMenu || phase === 'ended' || phase === 'error') return;
    phaseBeforePause = phase === 'running' ? 'running' : 'waiting';
    finishSpaceHold(performance.now());
    phase = 'paused';
    input.releaseAll();
    try { player?.pauseVideo(); } catch { /* 플레이어 준비 전 */ }
    pauseMenu = h('div', { class: 'lane-overlay pause-menu', role: 'dialog', 'aria-label': '일시정지' },
      h('h2', {}, '일시정지'),
      causedByVideo ? h('p', { class: 'muted' }, '영상이 멈춰서 게임도 멈췄습니다.') : null,
      h('button', { type: 'button', class: 'btn btn-primary', onClick: resumePlay }, '계속'),
      h('button', { type: 'button', class: 'btn', onClick: restartPlay }, '다시'),
      h('button', { type: 'button', class: 'btn', onClick: openSettings }, '설정'),
      h('button', { type: 'button', class: 'btn', onClick: () => ctx.go('map') }, '지도로'),
    );
    overlayHost.append(pauseMenu);
    pauseMenu.querySelector('button').focus();
  }

  function closePauseMenu() {
    settingsPanel?.close();
    pauseMenu?.remove();
    pauseMenu = null;
  }

  function resumePlay() {
    closePauseMenu();
    phase = phaseBeforePause;
    try { player?.playVideo(); } catch { /* 무시 */ }
    canvas.focus({ preventScroll: true });
  }

  function restartPlay() {
    closePauseMenu();
    judge = chartNotes ? new Judge(chartNotes, LANE_COUNT) : null;
    soundedChords.clear();
    recorder?.reset();
    updateEditorStats();
    pressCount = 0;
    phase = 'waiting';
    if (clock) clock.hasAdvanced = false;
    setStatus('영상 준비 중…');
    try {
      player.seekTo(startSec, true);
      player.playVideo();
    } catch { /* 무시 */ }
    canvas.focus({ preventScroll: true });
  }

  function openSettings() {
    if (settingsPanel) return;
    settingsPanel = openSettingsPanel(overlayHost, ctx, {
      onClose: () => {
        settingsPanel = null;
        pauseMenu?.querySelector('button')?.focus();
      },
    });
  }

  // ---------- 끝 / 오류 ----------
  function finishPlay() {
    if (phase === 'ended' || phase === 'error') return;
    finishSpaceHold(performance.now());
    phase = 'ended';
    input.releaseAll();
    try { player?.pauseVideo(); } catch { /* 무시 */ }
    const result = {
      stageId: stage.id,
      difficulty: freeMode ? null : difficulty,
      difficultyLabel: freeMode ? null : difficultyName,
      mode: isEditor ? 'editor' : (freeMode ? 'free' : 'chart'),
      stats: judge ? judge.getStats() : null,
      pressCount,
      recorder,
    };
    setTimeout(() => ctx.go('result', result), 0);
  }

  function showVideoError(code, detail) {
    phase = 'error';
    clearTimeout(autoplayTimer);
    closePauseMenu();
    clearStatus();
    console.warn(`[유튜브 재생 오류] stage=${stage.id} video=${youtube.videoId} code=${code}`);
    overlayHost.append(h('div', { class: 'lane-overlay error-box', role: 'alert' },
      h('h2', {}, '이 영상은 사이트에서 재생할 수 없습니다'),
      h('p', { class: 'muted' }, detail),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => ctx.go('map') }, '지도로'),
    ));
    overlayHost.querySelector('.error-box button')?.focus();
  }

  // ---------- 유튜브 플레이어 이벤트 ----------
  function handleReady() {
    if (destroyed) return;
    const iframe = player.getIframe();
    iframe.setAttribute('tabindex', '-1');   // Tab 키로 iframe에 들어가지 않게
    iframe.setAttribute('title', `${stage.song.title} 영상`);
    clock = new YoutubeClock(player);
    applyMusicVolume(ctx.settings.get().musicVolume);   // 노래 소리 설정 적용
    phase = 'waiting';
    setStatus('영상 준비 중…');
    player.playVideo();
    // 자동 재생이 막힌 경우를 대비한 버튼
    autoplayTimer = setTimeout(() => {
      if (destroyed || phase !== 'waiting' || clock.running) return;
      setStatus('영상이 시작되지 않으면 아래 버튼이나 영상을 눌러 주세요.',
        h('button', { type: 'button', class: 'btn btn-primary', onClick: () => { player.playVideo(); canvas.focus(); } }, '재생 시작'));
    }, AUTOPLAY_FALLBACK_MS);
  }

  function handleStateChange(event) {
    if (destroyed || !clock) return;
    const state = event.data;
    clock.handleStateChange(state);   // 시계는 PLAYING일 때만 간다
    if (debug) console.log('[player state]', state, 'time', player.getCurrentTime());

    if (state === PLAYER_STATE.PLAYING) {
      if (phase === 'paused') {
        // 메뉴가 열린 상태에서 영상을 직접 눌러 다시 재생한 경우 → 게임도 계속
        closePauseMenu();
        phase = phaseBeforePause;
      }
      if (phase === 'running') clearStatus();
    } else if (state === PLAYER_STATE.BUFFERING) {
      if (phase === 'running') setStatus('영상 불러오는 중…');
    } else if (state === PLAYER_STATE.PAUSED) {
      // 사용자가 영상을 직접 눌러 멈춘 경우 → 게임도 일시정지 메뉴
      if (phase === 'running' || phase === 'waiting') openPauseMenu(true);
    } else if (state === PLAYER_STATE.ENDED) {
      if (phase === 'running') finishPlay();
    }
  }

  function handleError(event) {
    if (destroyed) return;
    showVideoError(event.data, `오류 코드 ${event.data}: ${describeYoutubeError(event.data)}`);
  }

  // ---------- 매 프레임 ----------
  function frame() {
    if (destroyed) return;
    rafId = requestAnimationFrame(frame);

    let videoTime = startSec;
    if (clock) {
      clock.sample();
      videoTime = clock.now();
    }

    // 광고·시작 지연: 영상이 실제로 시작 구간을 재생하기 시작해야 게임 시작
    if (phase === 'waiting' && clock?.running && clock.hasAdvanced && videoTime >= startSec - START_TOLERANCE_SEC) {
      phase = 'running';
      clearTimeout(autoplayTimer);
      clearStatus();
    }

    const gameTime = videoTime - offsetSec();
    if (phase === 'running') {
      judge?.update(gameTime);
      if (endSec != null && videoTime >= endSec) {
        finishPlay();
        return;
      }
    }

    const duration = player?.getDuration?.() || 0;
    const stopAt = endSec ?? duration;
    const progress = stopAt > startSec ? (videoTime - startSec) / (stopAt - startSec) : null;

    drawPlayFrame(g, layout, {
      gameTime,
      notes: judge ? judge.notes : null,
      pressed,
      flashAt,
      keys: laneLabels(),
      hitEffects,
      judge,
      scrollSpeed: ctx.settings.get().scrollSpeed,
      progress,
    });

    // 녹화 모드: Space를 LONG_PRESS_SEC 이상 누르고 있으면 "롱노트 기록 중"과 경과 시간(영상 시각)
    if (recorder) {
      const nowPerf = performance.now();
      const parts = [];
      if (clock) {
        const nowVideo = recordTimeAt(nowPerf);
        if (recorder.isLongPressInProgress(nowPerf)) {
          parts.push(`Space ${recorder.spaceElapsed(nowVideo).toFixed(2)}초`);
        }
        const labels = laneLabels();
        for (const lane of recorder.heldLongLanes(nowPerf)) {
          parts.push(`${labels[lane]} ${Math.max(0, nowVideo - recorder.pressStart[lane].t).toFixed(2)}초`);
        }
      }
      holdIndicator.hidden = parts.length === 0;
      if (parts.length) holdIndicator.textContent = `롱노트 기록 중 · ${parts.join(' · ')}`;
    }

    if (debug && clock) {
      const s = clock.stats;
      g.fillStyle = '#9f9';
      g.font = '12px monospace';
      g.textAlign = 'left';
      g.fillText(`t=${videoTime.toFixed(3)} drift=${s.lastDriftMs.toFixed(1)}ms max=${s.maxDriftMs.toFixed(1)} soft=${s.softFixes} hard=${s.hardFixes}`, 8, 40);
    }
  }

  // ---------- 시작 ----------
  async function start() {
    setStatus('영상 준비 중…');
    const chart = isEditor ? null : await loadChart(stage.id, difficulty, LANE_COUNT);
    if (destroyed) return;
    // 키음이 있는 채보면 소리 6종을 플레이 전에 미리 불러온다
    if (chart?.notes.some((n) => n.sound)) {
      await ctx.keysound.preload();
      if (destroyed) return;
    }
    // 난이도 이름과 색 단계 (쉬움 0 → 익스트림 3)
    if (chart && difficulty) {
      const index = await loadChartIndex();
      const step = index.difficulties.findIndex((d) => d.id === difficulty);
      difficultyName = index.difficulties[step]?.label || difficulty;
      difficultyChip.className = `difficulty-chip diff-${Math.max(0, step)}`;
    }
    const titleText = isEditor ? '녹화 모드' : (chart ? (difficultyName || '채보') : '자유 연주');
    difficultyChip.textContent = titleText;
    playTitle.replaceChildren(`${stage.label} · ${stage.region} `, h('span', { class: difficultyChip.className }, titleText));
    if (chart && chart.notes.length) {
      chartNotes = chart.notes;
      chartOffsetMs = chart.offsetMs;
      judge = new Judge(chartNotes, LANE_COUNT);
      // 채보의 section이 있으면 그 구간만 재생한다 (SPEC 4.5)
      if (chart.section?.startSec != null) startSec = chart.section.startSec;
      if (chart.section?.endSec != null) endSec = chart.section.endSec;
    } else if (!isEditor) {
      freeMode = true;
    }
    modeBadge.textContent = isEditor ? '채보 녹화 모드 · 키 입력을 기록합니다'
      : freeMode ? '채보 준비 중 · 자유 연주 모드' : '';
    modeBadge.hidden = !modeBadge.textContent;

    try {
      await loadYouTubeApi();
    } catch (err) {
      showVideoError('API', err.message);
      return;
    }
    if (destroyed) return;
    player = createYoutubePlayer(playerHost, {
      videoId: youtube.videoId,
      startSec: startSec || null,
      endSec,
      onReady: handleReady,
      onStateChange: handleStateChange,
      onError: handleError,
      onPlaybackRateChange: handlePlaybackRateChange,
    });
  }

  rafId = requestAnimationFrame(frame);
  start();

  // 시험·디버그용 (?debug=1 없이도 콘솔에서 상태 확인 가능)
  window.__gugakPlay = { get phase() { return phase; }, get clock() { return clock; }, get player() { return player; }, get judge() { return judge; }, get keysound() { return ctx.keysound; } };

  // ---------- 정리 ----------
  return () => {
    destroyed = true;
    cancelAnimationFrame(rafId);
    clearTimeout(autoplayTimer);
    resizeObserver.disconnect();
    input.dispose();
    stopFocusGuard();
    stopSettingsWatch();
    try { player?.destroy(); } catch { /* 무시 */ }
    delete window.__gugakPlay;
  };
}
