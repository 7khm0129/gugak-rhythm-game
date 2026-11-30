// 키보드 입력 (SPEC 4.1): 기본 왼손 A S D / 오른손 L ; ' (설정에서 바꿀 수 있음)
// e.code(물리 키 위치)를 써서 한글 입력 상태에서도 같은 키로 인식한다.
// (한글 자판이어도 A 자리 키는 e.key가 'ㅁ'이지만 e.code는 항상 'KeyA')

// 설정 화면에서 키를 입력받는 중인 요소, 그리고 글자·숫자 입력칸의 키 입력은 가져가지 않는다.
// (채보 편집기의 숫자 입력칸에서 Space·레인 키를 눌러도 재생·노트 입력이 되지 않게. Esc는 예외)
function isCapturingKey(e) {
  if (e.target?.closest?.('[data-capturing-key]')) return true;
  const tag = e.target?.tagName;
  const isTextField = tag === 'TEXTAREA' || tag === 'SELECT'
    || (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(e.target.type));
  return isTextField && e.code !== 'Escape';
}

// 레인 키 누름/뗌, ESC를 받아 콜백으로 넘긴다. 반환값은 정리 함수.
// getLaneCodes: 레인 0~5의 event.code 배열을 돌려주는 함수 (설정이 바뀌면 바로 반영되도록 매번 읽음)
// extraKeys: { 'Space': (timeStamp) => ..., 'Backspace': ... } 처럼 녹화 모드용 추가 키 (선택)
// extraKeyUps: { 'Space': (timeStamp) => ... } 추가 키를 뗐을 때 (선택)
export function listenLaneKeys(getLaneCodes, { onLaneDown, onLaneUp, onEscape, extraKeys = {}, extraKeyUps = {} }) {
  // 레인마다 지금 누르고 있는 키의 code (안 누르면 null).
  // 누르는 도중 키 배치가 바뀌어도 뗄 때 같은 레인을 찾을 수 있게 누른 키를 기억한다.
  const heldCodes = new Array(getLaneCodes().length).fill(null);

  function handleKeyDown(e) {
    if (isCapturingKey(e)) return;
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
    const lane = getLaneCodes().indexOf(e.code);
    if (lane < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();   // ; ' 등이 브라우저 단축키(빠른 찾기 등)로 쓰이지 않게
    // 키를 누르고 있으면 OS가 keydown을 반복해서 보낸다(repeat). 첫 번째만 쓴다.
    if (e.repeat || heldCodes[lane]) return;
    heldCodes[lane] = e.code;
    onLaneDown?.(lane, e.timeStamp);
  }

  function handleKeyUp(e) {
    // 뗄 때는 입력칸이어도 처리한다 (누른 채로 입력칸을 눌렀을 때 키가 눌린 채 남지 않게)
    if (e.target?.closest?.('[data-capturing-key]')) return;
    if (extraKeys[e.code]) {
      e.preventDefault();   // 버튼 위에서 Space를 떼도 클릭되지 않게
      extraKeyUps[e.code]?.(e.timeStamp);
      return;
    }
    const lane = heldCodes.indexOf(e.code);
    if (lane < 0) return;
    e.preventDefault();
    heldCodes[lane] = null;
    onLaneUp?.(lane, e.timeStamp);
  }

  // 창이 포커스를 잃으면 눌린 키를 모두 뗀 것으로 처리 (keyup을 못 받기 때문)
  function releaseAll() {
    const now = performance.now();
    heldCodes.forEach((code, lane) => {
      if (code) { heldCodes[lane] = null; onLaneUp?.(lane, now); }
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
