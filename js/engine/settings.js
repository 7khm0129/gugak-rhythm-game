// 사용자 설정 (싱크 오프셋, 스크롤 속도). localStorage에 저장한다.
// 예전에 저장된 keysoundVolume 값은 읽을 때 무시된다 (DEFAULT_SETTINGS에 있는 키만 남김).
// SPEC 7장: localStorage 접근은 try/catch로 감싼다.

const STORAGE_KEY = 'gugak-rhythm.settings.v1';

export const DEFAULT_SETTINGS = {
  offsetMs: 0,          // 싱크 오프셋. +로 올리면 노트와 판정이 그만큼 늦어진다.
  scrollSpeed: 1.0,     // 노트 낙하 속도 배율
};

export const SETTING_LIMITS = {
  offsetMs: { min: -300, max: 300, step: 5 },
  scrollSpeed: { min: 0.5, max: 3, step: 0.1 },
};

function clampSettings(values) {
  const result = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const num = Number(values?.[key]);
    if (!Number.isFinite(num)) continue;
    const { min, max } = SETTING_LIMITS[key];
    result[key] = Math.min(max, Math.max(min, num));
  }
  return result;
}

function readStoredSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? clampSettings(JSON.parse(raw)) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeStoredSettings(values) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
  } catch {
    // 저장이 막힌 환경(사생활 보호 모드 등)에서는 이번 방문 동안만 유지된다.
  }
}

export function createSettingsStore() {
  let values = readStoredSettings();
  const listeners = new Set();
  return {
    get: () => ({ ...values }),
    set(patch) {
      values = clampSettings({ ...values, ...patch });
      writeStoredSettings(values);
      listeners.forEach((fn) => fn({ ...values }));
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
