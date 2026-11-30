// 난이도 선택 창 (SPEC 2.2)
// 지역 설명 화면의 [플레이], 결과 화면의 [난이도 바꾸기]에서 연다.
// - 쉬움 → 보통 → 어려움 → 익스트림 순서, 색으로 단계 구분, 버튼마다 노트 수
// - 채보가 없는 난이도는 흐리게 + 선택 불가. 채보가 하나도 없으면 "자유 연주"만
// - 키보드: ←→ / ↑↓ 이동, Enter 선택, Esc 닫기 (마우스 클릭도 됨)
// - 마지막으로 고른 난이도를 localStorage에 기억했다가 다음에 기본 선택

import { h, setChildren } from '../util/dom.js';
import { listStageDifficulties, loadChart } from '../engine/chart.js';

const LAST_DIFFICULTY_KEY = 'gugak-rhythm.lastDifficulty';
export const FREE_PLAY = 'free';   // 자유 연주 (채보 없음)

function readLastDifficulty() {
  try { return localStorage.getItem(LAST_DIFFICULTY_KEY); } catch { return null; }
}
function writeLastDifficulty(id) {
  try { localStorage.setItem(LAST_DIFFICULTY_KEY, id); } catch { /* 저장이 막힌 환경 */ }
}

// onSelect(difficultyId | null)  — null이면 자유 연주(또는 난이도 없는 예전 채보)
export function openDifficultySelect(stage, { onSelect, onClose } = {}) {
  const list = h('div', { class: 'difficulty-list', role: 'listbox', 'aria-label': '난이도' },
    h('p', { class: 'muted' }, '불러오는 중…'));
  const panel = h('div', { class: 'settings-panel difficulty-panel', role: 'dialog', 'aria-label': '난이도 선택' },
    h('p', { class: 'info-stage' }, `${stage.label} · ${stage.region}`),
    h('h2', {}, '난이도 선택'),
    list,
    h('p', { class: 'setting-help' }, '← → 또는 ↑ ↓: 이동 · Enter: 선택 · Esc: 닫기'),
    h('div', { class: 'settings-actions' },
      h('button', { type: 'button', class: 'btn', onClick: close }, '닫기')),
  );
  const overlay = h('div', { class: 'settings-overlay is-fixed difficulty-overlay' }, panel);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);

  let buttons = [];
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    overlay.remove();
    window.removeEventListener('keydown', onKeyDown, true);
    onClose?.();
  }

  function choose(id) {
    if (id && id !== FREE_PLAY) writeLastDifficulty(id);
    close();
    onSelect?.(id === FREE_PLAY ? null : id);
  }

  // 키보드: 고를 수 있는 버튼 사이에서만 이동
  function onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const enabled = buttons.filter((b) => !b.disabled);
    if (!enabled.length) return;
    const current = enabled.indexOf(document.activeElement);
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = current < 0 ? 0 : Math.min(enabled.length - 1, current + 1);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = current < 0 ? 0 : Math.max(0, current - 1);
    if (next != null) {
      e.preventDefault();
      e.stopPropagation();
      enabled[next].focus();
    }
  }
  window.addEventListener('keydown', onKeyDown, true);

  (async () => {
    const info = await listStageDifficulties(stage.id);
    if (closed) return;

    if (!info.hasAny) {
      // 채보가 하나도 없음 → 자유 연주만
      const free = h('button', { type: 'button', class: 'difficulty-btn diff-free', onClick: () => choose(FREE_PLAY) },
        h('span', { class: 'difficulty-name' }, '자유 연주'),
        h('span', { class: 'difficulty-count' }, '채보 준비 중'));
      buttons = [free];
      setChildren(list, free);
      free.focus();
      return;
    }
    if (!info.difficulties.some((d) => d.available) && info.legacy) {
      // 난이도 없는 예전 채보만 있음 → 바로 플레이
      choose(FREE_PLAY);
      return;
    }

    // 노트 수: 채보 파일을 읽어 계산 (chord는 레인마다 1개로 셈 = 실제로 치는 노트 수)
    const counts = await Promise.all(info.difficulties.map(async (d) => {
      if (!d.available) return null;
      const chart = await loadChart(stage.id, d.id);
      return chart ? chart.notes.length : null;
    }));
    if (closed) return;

    buttons = info.difficulties.map((d, i) => {
      const playable = d.available && counts[i] != null;
      return h('button', {
        type: 'button',
        class: `difficulty-btn diff-${i} ${playable ? '' : 'is-unavailable'}`,
        'data-difficulty': d.id,
        disabled: !playable,
        role: 'option',
        onClick: () => choose(d.id),
      },
      h('span', { class: 'difficulty-step' }, '★'.repeat(i + 1)),
      h('span', { class: 'difficulty-name' }, d.label),
      h('span', { class: 'difficulty-count' }, playable ? `노트 ${counts[i]}개` : '채보 없음'));
    });
    setChildren(list, buttons);

    const last = readLastDifficulty();
    const preferred = buttons.find((b) => !b.disabled && b.dataset.difficulty === last) || buttons.find((b) => !b.disabled);
    preferred?.focus();
  })();

  return { close };
}
