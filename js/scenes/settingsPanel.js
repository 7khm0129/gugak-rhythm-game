// 설정 패널: 싱크 오프셋(ms), 스크롤 속도 (SPEC 4.3), 노래 소리 (SPEC 4.4), 키음 켜기·음량 (SPEC 4.6), 레인 키 배치 (SPEC 4.1)
// 지도 메뉴에서는 화면 전체 위에, 플레이 중에는 레인 영역 안에만 띄운다(유튜브 영상을 가리지 않기 위해).

import { h } from '../util/dom.js';
import { SETTING_LIMITS, DEFAULT_SETTINGS } from '../engine/settings.js';
import { DEFAULT_LANE_KEYS, keyCodeLabel, laneKeyProblem } from '../engine/keyBindings.js';

export function openSettingsPanel(host, ctx, { fixed = false, onClose } = {}) {
  const current = ctx.settings.get();
  const sliderRefreshers = [];   // "전체 기본값" 때 슬라이더 표시를 다시 맞추는 함수들

  function sliderRow(key, label, format) {
    const { min, max, step } = SETTING_LIMITS[key];
    const output = h('output', {}, format(current[key]));
    const input = h('input', { type: 'range', min, max, step, value: current[key], id: `setting-${key}` });
    input.addEventListener('input', () => {
      const value = Number(input.value);
      output.textContent = format(value);
      ctx.settings.set({ [key]: value });
    });
    sliderRefreshers.push(() => {
      const value = ctx.settings.get()[key];
      input.value = value;
      output.textContent = format(value);
    });
    return h('div', { class: 'setting-row' },
      h('label', { for: `setting-${key}` }, label),
      input,
      output,
    );
  }

  // ----- 키음 켜기 (SPEC 4.6): 바꾸면 바로 저장·반영 -----
  function keysoundToggleRow() {
    const input = h('input', { type: 'checkbox', id: 'setting-keysoundEnabled' });
    input.checked = current.keysoundEnabled;
    input.addEventListener('change', () => ctx.settings.set({ keysoundEnabled: input.checked }));
    sliderRefreshers.push(() => { input.checked = ctx.settings.get().keysoundEnabled; });
    return h('div', { class: 'setting-row setting-check' },
      h('label', { for: 'setting-keysoundEnabled' }, '키음 켜기'),
      input,
      h('output', {}, ''),
    );
  }

  // ----- 레인 키 배치: 레인 버튼을 누른 뒤 원하는 키를 누르면 바뀐다 -----
  const keyMessage = h('p', { class: 'setting-help key-message', role: 'status' }, '레인을 누른 뒤 원하는 키를 누르세요. (Esc: 취소)');
  const laneButtons = [];
  let capturingLane = -1;

  function renderLaneButtons() {
    const keys = ctx.settings.get().laneKeys;
    laneButtons.forEach((button, lane) => {
      const capturing = lane === capturingLane;
      button.classList.toggle('is-capturing', capturing);
      button.replaceChildren(
        h('span', { class: 'lane-key-no' }, `${lane + 1}`),
        h('span', { class: 'lane-key-name' }, capturing ? '키 입력…' : keyCodeLabel(keys[lane])),
      );
      if (capturing) button.setAttribute('data-capturing-key', '');
      else button.removeAttribute('data-capturing-key');
    });
  }

  function startCapture(lane) {
    capturingLane = lane;
    keyMessage.textContent = `${lane + 1}번 레인에 쓸 키를 누르세요. (Esc: 취소)`;
    keyMessage.classList.remove('is-error');
    renderLaneButtons();
    laneButtons[lane].focus();
  }

  function stopCapture() {
    capturingLane = -1;
    renderLaneButtons();
  }

  // 키 입력 받기: 레인 버튼에 포커스가 있을 때 누른 키(event.code)를 그 레인에 넣는다.
  // 게임 입력(input.js)은 data-capturing-key가 붙은 요소의 키 입력을 무시한다.
  function handleCaptureKey(e) {
    if (capturingLane < 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') {
      keyMessage.textContent = '취소했습니다.';
      stopCapture();
      return;
    }
    const keys = ctx.settings.get().laneKeys;
    const problem = laneKeyProblem(e.code, keys, capturingLane);
    if (problem) {
      keyMessage.textContent = problem;
      keyMessage.classList.add('is-error');
      return;   // 계속 입력을 기다린다
    }
    keys[capturingLane] = e.code;
    ctx.settings.set({ laneKeys: keys });
    keyMessage.textContent = `${capturingLane + 1}번 레인: ${keyCodeLabel(e.code)}`;
    keyMessage.classList.remove('is-error');
    stopCapture();
  }

  for (let lane = 0; lane < DEFAULT_LANE_KEYS.length; lane++) {
    const button = h('button', { type: 'button', class: 'lane-key-btn', 'aria-label': `${lane + 1}번 레인 키 바꾸기` });
    button.addEventListener('click', () => startCapture(lane));
    button.addEventListener('keydown', handleCaptureKey);
    // Space·Enter를 뗄 때 버튼이 다시 눌리지 않게
    button.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'Enter') e.preventDefault(); });
    button.addEventListener('blur', () => { if (capturingLane === lane) stopCapture(); });
    laneButtons.push(button);
  }
  renderLaneButtons();

  function resetLaneKeys() {
    ctx.settings.set({ laneKeys: [...DEFAULT_LANE_KEYS] });
    keyMessage.textContent = '키 배치를 기본값(A S D / L ; \')으로 되돌렸습니다.';
    keyMessage.classList.remove('is-error');
    stopCapture();
  }

  const keySection = h('section', { class: 'key-settings' },
    h('h3', {}, '키 배치'),
    h('div', { class: 'lane-key-row' },
      h('div', { class: 'lane-key-hand' }, h('span', { class: 'muted' }, '왼손'), laneButtons.slice(0, 3)),
      h('div', { class: 'lane-key-hand' }, h('span', { class: 'muted' }, '오른손'), laneButtons.slice(3)),
    ),
    keyMessage,
    h('button', { type: 'button', class: 'btn btn-small', onClick: resetLaneKeys }, '키 배치 기본값으로 되돌리기'),
  );

  const panel = h('div', { class: 'settings-panel', role: 'dialog', 'aria-label': '설정' },
    h('h2', {}, '설정'),
    sliderRow('offsetMs', '싱크 오프셋', (v) => `${v > 0 ? '+' : ''}${v} ms`),
    h('p', { class: 'setting-help' }, '+로 올리면 노트와 판정이 늦어집니다. 키를 늦게 누르는 것처럼 판정되면 +쪽으로 옮겨 보세요.'),
    sliderRow('scrollSpeed', '스크롤 속도', (v) => `×${Number(v).toFixed(1)}`),
    sliderRow('musicVolume', '노래 소리', (v) => `${Math.round(v)}`),
    keysoundToggleRow(),
    sliderRow('keysoundVolume', '키음 음량', (v) => `${Math.round(v)}`),
    h('p', { class: 'setting-help' }, '장단 노트(덩·쿵·덕·기덕·더러러러)를 맞히면 장구 소리가 납니다.'),
    keySection,
    h('div', { class: 'settings-actions' },
      h('button', { type: 'button', class: 'btn', onClick: resetDefaults }, '전체 기본값'),
      h('button', { type: 'button', class: 'btn btn-primary', onClick: close }, '닫기'),
    ),
  );

  const overlay = h('div', { class: `settings-overlay ${fixed ? 'is-fixed' : ''}` }, panel);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  host.append(overlay);
  panel.querySelector('input')?.focus();

  function resetDefaults() {
    ctx.settings.set({ ...DEFAULT_SETTINGS, laneKeys: [...DEFAULT_LANE_KEYS] });
    sliderRefreshers.forEach((refresh) => refresh());
    stopCapture();
    keyMessage.textContent = '모든 설정을 기본값으로 되돌렸습니다.';
    keyMessage.classList.remove('is-error');
  }
  function close() {
    overlay.remove();
    onClose?.();
  }
  return { close, element: overlay, isCapturingKey: () => capturingLane >= 0 };
}
