// 크레딧 화면 (SPEC 5장): credits.json 내용을 그대로 표시한다.
// 참고 자료 목록은 출처 화면(sources.js)으로 옮기고, 여기서는 안내 한 줄만 둔다.

import { h } from '../util/dom.js';
import { recordingDetails } from './stageInfo.js';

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

export function mount(root, ctx) {
  const credits = ctx.creditsData;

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
      // 참고 자료는 출처 화면(sources.js)에 모았다 (SPEC 5장)
      h('section', { class: 'info-section' },
        h('h3', {}, '참고 자료'),
        h('p', {}, '참고 자료는 ',
          h('button', { type: 'button', class: 'btn btn-small', onClick: () => ctx.go('sources') }, '출처'),
          ' 메뉴에서 볼 수 있습니다.'),
      ),
      h('section', { class: 'info-section' },
        h('h3', {}, 'AI 활용'),
        h('ul', { class: 'credit-list' }, (credits.ai || []).map((a) => h('li', {}, h('strong', {}, a.tool), ` — ${a.scope}`))),
      ),
    ),
  );
  return null;
}
