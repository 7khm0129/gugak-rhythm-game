// 결과 화면 (SPEC 4.3 결과, 2.2): 난이도, 판정별 개수, 최대 콤보, 정확도
// 자유 연주 모드는 누른 횟수만, 녹화 모드는 다운로드 버튼을 보여 준다.
// 버튼: [같은 난이도로 다시] [난이도 바꾸기] [지도로]

import { h } from '../util/dom.js';
import { JUDGE_NAMES } from '../engine/judge.js';
import { loadChartIndex } from '../engine/chart.js';

export function mount(root, ctx, {
  stageId, mode, stats, pressCount = 0, recorder = null, difficulty = null, difficultyLabel = null,
}) {
  const stage = ctx.findStage(stageId);
  if (!stage) { ctx.go('map'); return null; }
  const recording = ctx.findRecording(stage.song?.creditId);

  let body;
  if (mode === 'chart' && stats) {
    body = h('div', { class: 'result-stats' },
      h('p', { class: 'result-accuracy' }, `${stats.accuracy.toFixed(2)}%`),
      h('dl', { class: 'result-counts' },
        JUDGE_NAMES.map((name) => [h('dt', { class: `judge-${name}` }, name), h('dd', {}, String(stats.counts[name]))]),
        h('dt', {}, 'MAX COMBO'), h('dd', {}, String(stats.maxCombo)),
      ),
    );
  } else if (mode === 'editor') {
    body = h('div', { class: 'result-stats' },
      h('p', {}, `박: ${recorder?.tapBeatCount ?? 0}개 · 롱노트: ${recorder?.longBeatCount ?? 0}개 · 노트: ${recorder?.count ?? 0}개`),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => recorder?.download() }, `${recorder?.fileName ?? 'beats.json'} 다운로드`),
      h('p', { class: 'muted' }, '기록 시각은 재생 속도와 상관없이 영상 시각(초) 기준입니다.'),
    );
  } else {
    body = h('div', { class: 'result-stats' },
      h('p', {}, '채보 준비 중 · 자유 연주 모드'),
      h('p', { class: 'result-accuracy' }, `${pressCount}회`),
      h('p', { class: 'muted' }, '누른 키 횟수'),
    );
  }

  // 난이도 표시 (자유 연주·녹화 모드는 그 이름으로)
  const chip = h('span', { class: 'difficulty-chip' },
    mode === 'editor' ? '녹화 모드' : (difficultyLabel || (mode === 'chart' ? '채보' : '자유 연주')));
  if (difficulty) {
    loadChartIndex().then((index) => {
      const step = index.difficulties.findIndex((d) => d.id === difficulty);
      if (step >= 0) chip.classList.add(`diff-${step}`);
    });
  }

  function replaySame() {
    ctx.go('play', { stageId: stage.id, mode: mode === 'editor' ? 'editor' : 'play', difficulty });
  }

  root.append(h('main', { class: 'result-screen' },
    h('p', { class: 'info-stage' }, `${stage.label} · ${stage.region}`),
    h('h1', {}, stage.song.title),
    h('p', { class: 'result-difficulty' }, chip),
    body,
    recording?.url
      ? h('p', {}, h('a', { href: recording.url, target: '_blank', rel: 'noopener noreferrer' }, '원곡 영상 유튜브에서 보기 ↗'))
      : null,
    h('div', { class: 'result-actions' },
      h('button', { type: 'button', class: 'btn', onClick: replaySame }, mode === 'editor' ? '다시 녹화' : '같은 난이도로 다시'),
      mode === 'editor' ? null
        : h('button', { type: 'button', class: 'btn', onClick: () => ctx.go('stageInfo', { stageId: stage.id, openDifficulty: true }) }, '난이도 바꾸기'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: () => ctx.go('map') }, '지도로'),
    ),
  ));
  root.querySelector('.result-actions .btn-primary')?.focus();
  return null;
}
