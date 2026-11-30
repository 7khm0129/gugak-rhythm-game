// 크레딧 화면 (SPEC 5장): credits.json 내용을 그대로 표시한다.
// 참고 자료는 category별(지역 민요 / 악기)로, 그 안에서 사이트별로 묶는다.

import { h } from '../util/dom.js';
import { recordingDetails } from './stageInfo.js';

// references의 category 값 → 화면 제목
const REFERENCE_CATEGORIES = [
  { key: 'stage', title: '지역 민요' },
  { key: 'instruments', title: '악기' },
];

function genericList(items) {
  if (!items || items.length === 0) return h('p', { class: 'muted' }, '아직 없음');
  return h('ul', { class: 'credit-list' }, items.map((item) => {
    if (typeof item === 'string') return h('li', {}, item);
    return h('li', {},
      Object.entries(item).map(([k, v]) => {
        const text = typeof v === 'object' ? JSON.stringify(v) : String(v);
        const value = k === 'url' ? h('a', { href: text, target: '_blank', rel: 'noopener noreferrer' }, text) : text;
        return h('div', {}, h('span', { class: 'credit-key' }, `${k}: `), value);
      }));
  }));
}

// 사이트별로 묶은 참고 자료 링크
function referencesBySite(references) {
  if (!references.length) return h('p', { class: 'muted' }, '아직 없음');
  const sites = [...new Set(references.map((r) => r.site))];
  return sites.map((site) => h('div', { class: 'reference-site-group' },
    h('h5', {}, site),
    h('ul', { class: 'reference-list' }, references.filter((r) => r.site === site).map((ref) => h('li', {},
      h('a', { href: ref.url, target: '_blank', rel: 'noopener noreferrer' }, `${ref.title} ↗`)))),
  ));
}

export function mount(root, ctx) {
  const credits = ctx.creditsData;
  const references = credits.references || [];
  const knownKeys = REFERENCE_CATEGORIES.map((c) => c.key);
  const otherReferences = references.filter((r) => !knownKeys.includes(r.category));

  root.append(
    h('header', { class: 'info-header' },
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => ctx.go('map') }, '← 지도'),
      h('div', { class: 'info-title' }, h('h1', {}, '크레딧')),
    ),
    h('main', { class: 'info-body credits-body' },
      h('section', { class: 'info-section' },
        h('h3', {}, '영상'),
        credits.recordings.map((rec) => h('article', { class: 'credit-recording' },
          h('h4', {}, rec.title),
          recordingDetails(rec),
          rec.license ? h('p', { class: 'muted' }, `이용 조건: ${rec.license}`) : null,
          rec.playback ? h('p', { class: 'muted' }, `재생 방식: ${rec.playback}`) : null,
        )),
      ),
      h('section', { class: 'info-section' }, h('h3', {}, '악기 연주 음원'), genericList(credits.instrumentSamples)),
      // 장구 키음 (SPEC 4.6): credits.json의 keysounds (객체 하나 또는 목록)
      h('section', { class: 'info-section' }, h('h3', {}, '장구 키음'),
        genericList(Array.isArray(credits.keysounds) ? credits.keysounds : (credits.keysounds ? [credits.keysounds] : []))),
      h('section', { class: 'info-section' },
        h('h3', {}, '참고 자료'),
        REFERENCE_CATEGORIES.map(({ key, title }) => h('div', { class: 'reference-category' },
          h('h4', {}, title),
          referencesBySite(references.filter((r) => r.category === key)),
        )),
        otherReferences.length
          ? h('div', { class: 'reference-category' }, h('h4', {}, '기타'), referencesBySite(otherReferences))
          : null,
      ),
      h('section', { class: 'info-section' },
        h('h3', {}, 'AI 활용'),
        h('ul', { class: 'credit-list' }, (credits.ai || []).map((a) => h('li', {}, h('strong', {}, a.tool), ` — ${a.scope}`))),
      ),
    ),
  );
  return null;
}
