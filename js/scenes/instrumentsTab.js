// 지도 화면의 [악기] 탭 (SPEC 2.4)
// instruments.json의 악기를 분류(관악기·현악기·타악기)별로 묶어 보여 준다.
// 넓은 화면에서는 표, 좁은 화면에서는 악기별 카드 (같은 DOM을 CSS로 바꿔 보여 줌).
// 문구는 instruments.json 그대로 쓴다.

import { h } from '../util/dom.js';
import { SamplePlayer } from '../engine/samplePlayer.js';
import { referenceLinks } from './stageInfo.js';

const FAMILY_ORDER = ['관악기', '현악기', '타악기'];
const COLUMNS = ['악기', '소개', '연주법', '연주 듣기', '등장 영상'];

function formatSec(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// 반환값: { element, dispose } — dispose는 재생 중인 소리를 멈춘다.
export function createInstrumentsTab(ctx) {
  const instruments = ctx.instrumentsData?.instruments || [];
  const stageName = (id) => ctx.findStage(id)?.region ?? id;
  const player = new SamplePlayer();
  const controls = new Map();   // 악기 id → { button, bar, timeText, setUnavailable }

  // 분류별로 묶기 (정해진 순서 + 그 밖의 분류는 뒤에)
  const families = [...new Set([...FAMILY_ORDER, ...instruments.map((i) => i.family)])]
    .filter((f) => instruments.some((i) => i.family === f));

  function listenCell(inst) {
    const sample = inst.sample;
    const button = h('button', { type: 'button', class: 'btn btn-listen', disabled: true }, '확인 중…');
    const bar = h('span', { class: 'listen-bar-fill' });
    const timeText = h('span', { class: 'listen-time' }, '');
    const progress = h('span', { class: 'listen-bar', hidden: true }, bar);
    const wrap = h('div', { class: 'listen' }, button, progress, timeText);

    const control = {
      button, bar, timeText, progress,
      reset() {
        button.textContent = '▶ 듣기';
        button.classList.remove('is-playing');
        progress.hidden = true;
        timeText.textContent = sample?.maxSec ? `최대 ${sample.maxSec}초` : '';
      },
      setUnavailable() {
        button.disabled = true;
        button.textContent = '음원 준비 중';
        progress.hidden = true;
        timeText.textContent = '';
      },
    };
    controls.set(inst.id, control);

    if (!sample?.file) {
      control.setUnavailable();
    } else {
      // 파일이 있을 때만 버튼을 켠다
      SamplePlayer.exists(sample.file).then((ok) => {
        if (!ok) { control.setUnavailable(); return; }
        button.disabled = false;
        control.reset();
      });
    }

    button.addEventListener('click', () => {
      if (player.isPlaying(inst.id)) {
        player.stop();
      } else {
        button.textContent = '■ 정지';
        button.classList.add('is-playing');
        progress.hidden = false;
        bar.style.width = '0%';
        player.play(inst.id, sample.file, sample.maxSec ?? 30);
      }
    });
    return wrap;
  }

  player.onProgress = (id, elapsed, limit) => {
    const c = controls.get(id);
    if (!c) return;
    c.bar.style.width = `${(elapsed / limit) * 100}%`;
    c.timeText.textContent = `${formatSec(limit - elapsed)} 남음`;
  };
  player.onStop = (id) => controls.get(id)?.reset();
  player.onError = (id) => controls.get(id)?.setUnavailable();

  function instrumentRow(inst) {
    const appears = (inst.appearsIn || []).map(stageName).join(' · ');
    return h('div', { class: 'inst-row', role: 'row' },
      h('div', { class: 'inst-cell inst-name', role: 'cell' },
        h('strong', {}, inst.name),
        h('span', { class: `family-badge family-${FAMILY_ORDER.indexOf(inst.family)}` }, inst.family),
      ),
      h('div', { class: 'inst-cell', role: 'cell' }, h('span', { class: 'cell-label' }, '소개'), h('p', {}, inst.intro)),
      h('div', { class: 'inst-cell', role: 'cell' }, h('span', { class: 'cell-label' }, '연주법'), h('p', {}, inst.howToPlay)),
      h('div', { class: 'inst-cell', role: 'cell' }, h('span', { class: 'cell-label' }, '연주 듣기'), listenCell(inst)),
      h('div', { class: 'inst-cell', role: 'cell' }, h('span', { class: 'cell-label' }, '등장 영상'), h('p', {}, appears || '-')),
    );
  }

  const table = h('div', { class: 'inst-table', role: 'table', 'aria-label': '국악기' },
    h('div', { class: 'inst-row inst-head', role: 'row' },
      COLUMNS.map((c) => h('div', { class: 'inst-cell', role: 'columnheader' }, c))),
    families.map((family) => h('div', { class: 'inst-group', role: 'rowgroup' },
      h('div', { class: 'inst-group-title', role: 'row' }, h('span', { role: 'cell' }, family)),
      instruments.filter((i) => i.family === family).map(instrumentRow),
    )),
  );

  const references = (ctx.creditsData.references || []).filter((r) => r.category === 'instruments');

  const element = h('section', { class: 'instruments-tab' },
    instruments.length ? table : h('p', {}, '[내용 준비 중]'),
    h('section', { class: 'info-block info-references' },
      h('h2', { class: 'info-block-title' }, '참고 자료'),
      referenceLinks(references),
    ),
  );

  return { element, dispose: () => player.stop() };
}
