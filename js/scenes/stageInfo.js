// 지역 설명 화면 (SPEC 2.3)
// stages.json의 info를 정해진 순서로 표시하고, 그 아래에 영상의 공연·연주자 정보와
// credits.json의 참고 자료(stageIds에 이 스테이지가 들어 있는 것)를 보여 준다.
// 문구는 데이터 파일 그대로 쓰며, verify·notes는 표시하지 않는다.

import { h, PLACEHOLDER } from '../util/dom.js';
import { STAGE_COLORS } from './stageColors.js';
import { openDifficultySelect } from './difficultySelect.js';

// info 표시 순서 (SPEC 2.3)
const INFO_ORDER = ['regionSummary', 'tori', 'origin', 'mood', 'jangdan', 'features'];

// info 한 항목: label은 소제목, text는 본문, features는 items 목록
function infoSection(key, entry) {
  if (!entry) return null;
  const body = Array.isArray(entry.items)
    ? h('ul', { class: 'info-items' }, entry.items.map((item) => h('li', {}, item)))
    : h('p', {}, entry.text ?? PLACEHOLDER);
  return h('section', { class: `info-block info-${key}` },
    h('h2', { class: 'info-block-title' }, entry.label ?? PLACEHOLDER),
    body,
  );
}

export function recordingDetails(recording) {
  if (!recording) return h('p', {}, PLACEHOLDER);
  const performers = Object.entries(recording.performers || {});
  return h('div', { class: 'recording' },
    h('p', { class: 'recording-source' },
      recording.url
        ? h('a', { href: recording.url, target: '_blank', rel: 'noopener noreferrer' }, recording.source)
        : recording.source,
    ),
    recording.performance ? h('p', { class: 'recording-performance' }, recording.performance) : null,
    performers.length
      ? h('dl', { class: 'performers' },
        performers.map(([part, names]) => [h('dt', {}, part), h('dd', {}, names)]))
      : null,
  );
}

// 참고 자료 링크 목록 (새 탭으로 열림)
export function referenceLinks(references) {
  if (!references.length) return h('p', { class: 'muted' }, PLACEHOLDER);
  return h('ul', { class: 'reference-list' }, references.map((ref) => h('li', {},
    h('a', { href: ref.url, target: '_blank', rel: 'noopener noreferrer' },
      h('span', { class: 'reference-site' }, ref.site),
      ' ',
      ref.title,
      ' ↗'),
  )));
}

export function mount(root, ctx, { stageId, openDifficulty = false }) {
  const stage = ctx.findStage(stageId);
  if (!stage) { ctx.go('map'); return null; }

  const recording = ctx.findRecording(stage.song?.creditId);
  const youtube = stage.song?.youtube;
  const canPlay = Boolean(youtube && youtube.videoId);
  const playLabel = ctx.editorMode ? '녹화 시작' : '플레이';
  const stageReferences = (ctx.creditsData.references || [])
    .filter((ref) => (ref.stageIds || []).includes(stage.id));

  // [플레이] → 난이도 선택 → 플레이 (SPEC 2.2). 녹화 모드는 난이도 없이 바로 시작.
  let difficultyDialog = null;
  function startPlay() {
    if (ctx.editorMode) {
      ctx.go('play', { stageId: stage.id, mode: 'editor' });
      return;
    }
    if (difficultyDialog) return;
    difficultyDialog = openDifficultySelect(stage, {
      onSelect: (difficulty) => ctx.go('play', { stageId: stage.id, mode: 'play', difficulty }),
      onClose: () => {
        difficultyDialog = null;
        root.querySelector('.btn-play')?.focus();
      },
    });
  }

  const playArea = h('div', { class: 'play-area' },
    h('button', {
      type: 'button',
      class: 'btn btn-primary btn-play',
      disabled: !canPlay,
      onClick: canPlay ? startPlay : null,
    }, playLabel),
    canPlay ? null : h('span', { class: 'play-unavailable' }, '영상 준비 중'),
    stage.status === 'coming_soon' ? h('span', { class: 'badge badge-soon' }, '준비 중') : null,
  );

  // info가 null이면 [내용 준비 중]
  const infoBlocks = stage.info
    ? INFO_ORDER.map((key) => infoSection(key, stage.info[key])).filter(Boolean)
    : [h('section', { class: 'info-block is-empty' }, h('p', {}, PLACEHOLDER))];

  root.append(
    h('header', { class: 'info-header', style: { '--stage-color': STAGE_COLORS[stage.id] || '#888' } },
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => ctx.go('map') }, '← 지도'),
      h('div', { class: 'info-title' },
        h('p', { class: 'info-stage' }, `${stage.label} · ${stage.region}`),
        h('h1', {}, stage.subtitle ?? PLACEHOLDER),
        h('p', { class: 'info-song' }, '곡: ', h('strong', {}, stage.song?.title ?? PLACEHOLDER)),
      ),
      playArea,
    ),
    h('main', { class: 'info-article', style: { '--stage-color': STAGE_COLORS[stage.id] || '#888' } },
      ...infoBlocks,
      h('section', { class: 'info-block info-recording' },
        h('h2', { class: 'info-block-title' }, '영상 정보'),
        recordingDetails(recording),
      ),
      h('section', { class: 'info-block info-references' },
        h('h2', { class: 'info-block-title' }, '참고 자료'),
        referenceLinks(stageReferences),
      ),
    ),
  );

  root.querySelector('.btn-play')?.focus();
  // 결과 화면의 [난이도 바꾸기]로 왔으면 바로 난이도 선택 창을 연다
  if (openDifficulty && canPlay) startPlay();
  return () => difficultyDialog?.close();
}
