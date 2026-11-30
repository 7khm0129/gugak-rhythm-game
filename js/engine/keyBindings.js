// 레인 키 배치 (SPEC 4.1)
// 키는 event.code(물리 키 위치) 값으로 다룬다. 한글 입력 상태에서도 같은 값이 들어온다.

// 기본 키: 왼손 A S D / 오른손 L ; '
export const DEFAULT_LANE_KEYS = ['KeyA', 'KeyS', 'KeyD', 'KeyL', 'Semicolon', 'Quote'];

// 레인 키로 쓸 수 없는 키: 녹화(Space)·일시정지(Esc)·되돌리기(Backspace)
export const RESERVED_KEY_CODES = ['Space', 'Escape', 'Backspace'];

// 조합키는 누르는 순간 다른 키 입력을 막으므로 레인 키로 쓰지 않는다.
const MODIFIER_KEY_CODES = [
  'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight',
  'OSLeft', 'OSRight', 'ContextMenu', 'Tab', 'CapsLock', 'Lang1', 'Lang2', 'HangulMode', 'HanjaMode',
];

const SYMBOL_LABELS = {
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
  BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  ShiftLeft: 'L Shift', ShiftRight: 'R Shift', Enter: 'Enter',
};

// 화면에 보여 줄 키 이름 (KeyA → A, Semicolon → ;, Digit1 → 1, Numpad1 → Num1)
export function keyCodeLabel(code) {
  if (!code) return '?';
  if (SYMBOL_LABELS[code]) return SYMBOL_LABELS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return `Num${code.slice(6)}`;
  return code;
}

// 이 키를 레인 키로 쓸 수 있는지. 안 되면 이유(문장)를 돌려준다.
export function laneKeyProblem(code, laneKeys, laneIndex) {
  if (RESERVED_KEY_CODES.includes(code)) {
    return `${keyCodeLabel(code)} 키는 녹화·일시정지·되돌리기용이라 레인 키로 쓸 수 없습니다.`;
  }
  if (MODIFIER_KEY_CODES.includes(code)) {
    return `${code} 키는 레인 키로 쓸 수 없습니다.`;
  }
  const other = laneKeys.findIndex((c, i) => c === code && i !== laneIndex);
  if (other >= 0) {
    return `${keyCodeLabel(code)} 키는 이미 ${other + 1}번 레인에서 쓰고 있습니다.`;
  }
  return null;
}

// 저장된 키 배치가 올바른지 확인 (6개, 문자열, 중복·예약 키 없음). 틀리면 기본값.
export function sanitizeLaneKeys(value) {
  if (!Array.isArray(value) || value.length !== DEFAULT_LANE_KEYS.length) return [...DEFAULT_LANE_KEYS];
  const ok = value.every((code, i) => typeof code === 'string' && code && !laneKeyProblem(code, value, i));
  return ok ? [...value] : [...DEFAULT_LANE_KEYS];
}
