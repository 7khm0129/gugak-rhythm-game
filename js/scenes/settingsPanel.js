// 설정 패널: 싱크 오프셋(ms), 스크롤 속도 (SPEC 4.3)
// 지도 메뉴에서는 화면 전체 위에, 플레이 중에는 레인 영역 안에만 띄운다(유튜브 영상을 가리지 않기 위해).

import { h } from '../util/dom.js';
import { SETTING_LIMITS, DEFAULT_SETTINGS } from '../engine/settings.js';

export function openSettingsPanel(host, ctx, { fixed = false, onClose } = {}) {
  const current = ctx.settings.get();

  function sliderRow(key, label, format) {
    const { min, max, step } = SETTING_LIMITS[key];
    const output = h('output', {}, format(current[key]));
    const input = h('input', { type: 'range', min, max, step, value: current[key], id: `setting-${key}` });
    input.addEventListener('input', () => {
      const value = Number(input.value);
      output.textContent = format(value);
      ctx.settings.set({ [key]: value });
    });
    return h('div', { class: 'setting-row' },
      h('label', { for: `setting-${key}` }, label),
      input,
      output,
    );
  }

  const panel = h('div', { class: 'settings-panel', role: 'dialog', 'aria-label': '설정' },
    h('h2', {}, '설정'),
    sliderRow('offsetMs', '싱크 오프셋', (v) => `${v > 0 ? '+' : ''}${v} ms`),
    h('p', { class: 'setting-help' }, '+로 올리면 노트와 판정이 늦어집니다. 키를 늦게 누르는 것처럼 판정되면 +쪽으로 옮겨 보세요.'),
    sliderRow('scrollSpeed', '스크롤 속도', (v) => `×${Number(v).toFixed(1)}`),
    h('div', { class: 'settings-actions' },
      h('button', { type: 'button', class: 'btn', onClick: resetDefaults }, '기본값'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: close }, '닫기'),
    ),
  );

  const overlay = h('div', { class: `settings-overlay ${fixed ? 'is-fixed' : ''}` }, panel);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  host.append(overlay);
  panel.querySelector('input')?.focus();

  function resetDefaults() {
    ctx.settings.set({ ...DEFAULT_SETTINGS });
    overlay.remove();
    openSettingsPanel(host, ctx, { fixed, onClose });
  }
  function close() {
    overlay.remove();
    onClose?.();
  }
  return { close, element: overlay };
}
