// 키보드 입력 (SPEC 4.1): 왼손 S D F / 오른손 J K L
// e.code(물리 키 위치)를 써서 한글 입력 상태에서도 같은 키로 인식한다.

export function laneKeyCodes(keys) {
  return keys.map((k) => `Key${k.toUpperCase()}`);
}

// 레인 키 누름/뗌, ESC를 받아 콜백으로 넘긴다. 반환값은 정리 함수.
// extraKeys: { 'Space': (timeStamp) => ..., 'Backspace': ... } 처럼 녹화 모드용 추가 키 (선택)
// extraKeyUps: { 'Space': (timeStamp) => ... } 추가 키를 뗐을 때 (선택)
export function listenLaneKeys(keys, { onLaneDown, onLaneUp, onEscape, extraKeys = {}, extraKeyUps = {} }) {
  const codes = laneKeyCodes(keys);
  const held = new Array(codes.length).fill(false);

  function handleKeyDown(e) {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) onEscape?.();
      return;
    }
    if (extraKeys[e.code] && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Space가 버튼을 누르거나 화면을 스크롤하지 않게 막는다.
      e.preventDefault();
      if (!e.repeat) extraKeys[e.code](e.timeStamp);
      return;
    }
    const lane = codes.indexOf(e.code);
    if (lane < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (e.repeat || held[lane]) return;
    held[lane] = true;
    onLaneDown?.(lane, e.timeStamp);
  }

  function handleKeyUp(e) {
    if (extraKeys[e.code]) {
      e.preventDefault();   // 버튼 위에서 Space를 떼도 클릭되지 않게
      extraKeyUps[e.code]?.(e.timeStamp);
      return;
    }
    const lane = codes.indexOf(e.code);
    if (lane < 0) return;
    e.preventDefault();
    if (!held[lane]) return;
    held[lane] = false;
    onLaneUp?.(lane, e.timeStamp);
  }

  // 창이 포커스를 잃으면 눌린 키를 모두 뗀 것으로 처리 (keyup을 못 받기 때문)
  function releaseAll() {
    const now = performance.now();
    held.forEach((isHeld, lane) => {
      if (isHeld) { held[lane] = false; onLaneUp?.(lane, now); }
    });
  }

  window.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('keyup', handleKeyUp, true);
  window.addEventListener('blur', releaseAll);
  return {
    releaseAll,
    dispose() {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', releaseAll);
    },
  };
}

// 플레이 중 키보드 포커스가 유튜브 iframe으로 넘어가지 않게 한다 (SPEC 7장 키 충돌).
// iframe이 포커스를 가져가면 키 입력이 게임에 오지 않고, J·K·L이 유튜브 단축키로 먹힐 수 있다.
// 영상 클릭 자체는 막지 않고(유튜브 정책), 포커스만 즉시 게임 화면으로 되돌린다.
export function keepFocusOutOfIframe(focusTarget) {
  function reclaimFocus() {
    setTimeout(() => {
      const active = document.activeElement;
      if (active && active.tagName === 'IFRAME') {
        active.blur();
        window.focus();
        focusTarget.focus({ preventScroll: true });
      }
    }, 0);
  }
  window.addEventListener('blur', reclaimFocus);
  focusTarget.focus({ preventScroll: true });
  return () => window.removeEventListener('blur', reclaimFocus);
}
