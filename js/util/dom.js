// DOM을 짧게 만들기 위한 도우미.
// h('div', { class: 'box', onClick: fn }, '글자', 자식요소) 형태로 쓴다.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  applyProps(el, props);
  appendChildren(el, children);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag, props = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  applyProps(el, props);
  appendChildren(el, children);
  return el;
}

function applyProps(el, props) {
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.setAttribute('class', value);
    else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
}

// 자식을 모두 바꾼다 (null/false는 건너뜀)
export function setChildren(el, ...children) {
  el.replaceChildren();
  appendChildren(el, children);
}

function appendChildren(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
}

// 비어 있는 콘텐츠 자리 표시 (CLAUDE.md: 국악 정보가 없으면 [내용 준비 중])
export const PLACEHOLDER = '[내용 준비 중]';

export function textOrPlaceholder(value) {
  return value == null || value === '' ? PLACEHOLDER : value;
}
