// 출처 화면 (SPEC 5장): 지도 메뉴 [출처]
// credits.json의 출처를 한곳에 모아 보여 준다. 문구는 데이터 파일 그대로 쓴다.
//   1) 참고 자료(references): 지역 민요(곡별) / 악기, 그 안에서 사이트별로 묶은 링크
//   2) 영상 출처(recordings), 악기 연주 음원(instrumentSamples), 장구 키음(keysounds)
// 링크는 모두 새 탭으로 연다.

import { h } from '../util/dom.js';

const newTabLink = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);

// 참고 자료 목록을 사이트별로 묶어 그린다 (사이트는 처음 나온 순서대로)
function linksBySite(refs) {
  if (!refs.length) return h('p', { class: 'muted' }, '아직 없음');
  const sites = [...new Set(refs.map((r) => r.site))];
  return sites.map((site) => h('div', { class: 'reference-site-group' },
    h('h5', {}, site),
    h('ul', { class: 'reference-list' },
      refs.filter((r) => r.site === site).map((r) => h('li', {}, newTabLink(r.url, `${r.title} ↗`)))),
  ));
}

// 객체 하나(또는 목록)의 항목을 한국어 이름표로 보여 준다
const FIELD_LABELS = { source: '출처', license: '이용 조건', note: '설명', files: '파일', url: '주소' };
function detailList(items) {
  const list = Array.isArray(items) ? items : (items ? [items] : []);
  if (!list.length) return h('p', { class: 'muted' }, '아직 없음');
  return list.map((item) => h('dl', { class: 'source-details' },
    Object.entries(item).map(([key, value]) => {
      const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
      return [
        h('dt', {}, FIELD_LABELS[key] || key),
        h('dd', {}, /^https?:\/\//.test(text) ? newTabLink(text, text) : text),
      ];
    }),
  ));
}

export function mount(root, ctx) {
  const credits = ctx.creditsData || {};
  const refs = credits.references || [];
  const stages = [...(ctx.stagesData?.stages || [])].sort((a, b) => a.order - b.order);

  // 지역 민요: 곡(스테이지)별 소제목. 한 자료가 여러 곡에 쓰였으면 각 곡 아래에 모두 보인다.
  const stageRefs = refs.filter((r) => r.category === 'stage');
  const bySong = stages
    .map((stage) => ({ stage, refs: stageRefs.filter((r) => (r.stageIds || []).includes(stage.id)) }))
    .filter((g) => g.refs.length);
  const commonStageRefs = stageRefs.filter((r) => !(r.stageIds || []).length);
  const instrumentRefs = refs.filter((r) => r.category === 'instruments');
  const otherRefs = refs.filter((r) => r.category !== 'stage' && r.category !== 'instruments');

  root.append(
    h('header', { class: 'info-header' },
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => ctx.go('map') }, '← 지도'),
      h('div', { class: 'info-title' }, h('h1', {}, '출처')),
    ),
    h('main', { class: 'info-body credits-body sources-body' },
      h('section', { class: 'info-section' },
        h('h3', {}, '참고 자료'),
        h('div', { class: 'reference-category' },
          h('h4', {}, '지역 민요'),
          bySong.map(({ stage, refs: list }) => h('div', { class: 'source-song' },
            h('h4', { class: 'source-song-title' }, `${stage.label} · ${stage.region} — ${stage.song?.title || ''}`),
            linksBySite(list),
          )),
          commonStageRefs.length ? h('div', { class: 'source-song' }, h('h4', { class: 'source-song-title' }, '공통'), linksBySite(commonStageRefs)) : null,
        ),
        h('div', { class: 'reference-category' },
          h('h4', {}, '악기'),
          linksBySite(instrumentRefs),
        ),
        otherRefs.length ? h('div', { class: 'reference-category' }, h('h4', {}, '기타'), linksBySite(otherRefs)) : null,
      ),
      h('section', { class: 'info-section' },
        h('h3', {}, '영상 출처'),
        h('ul', { class: 'reference-list' }, (credits.recordings || []).map((rec) => h('li', {},
          h('strong', {}, rec.title), ' — ',
          rec.url ? newTabLink(rec.url, `${rec.source} ↗`) : rec.source,
          rec.performance ? h('div', { class: 'muted' }, rec.performance) : null,
        ))),
      ),
      h('section', { class: 'info-section' }, h('h3', {}, '악기 연주 음원'), detailList(credits.instrumentSamples)),
      h('section', { class: 'info-section' }, h('h3', {}, '장구 키음'), detailList(credits.keysounds)),
      // 채보 만들기: 같은 문장은 한 번만 (chartAnalysis의 note)
      credits.chartAnalysis?.length
        ? h('section', { class: 'info-section' }, h('h3', {}, '채보 만들기'),
          [...new Set(credits.chartAnalysis.map((a) => a.note).filter(Boolean))].map((note) => h('p', {}, note)))
        : null,
    ),
  );
  root.querySelector('.info-header .btn')?.focus();
  return null;
}
