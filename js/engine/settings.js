// 사용자 설정 (싱크 오프셋, 스크롤 속도, 레인 키 배치, 키음 켜기·음량, 노래 소리). localStorage에 저장한다.
// SPEC 7장: localStorage 접근은 try/catch로 감싼다.

import { DEFAULT_LANE_KEYS, sanitizeLaneKeys } from './keyBindings.js';

const STORAGE_KEY = 'gugak-rhythm.settings.v1';

export const DEFAULT_SETTINGS = {
  offsetMs: 0,          // 싱크 오프셋. +로 올리면 노트와 판정이 그만큼 늦어진다.
  scrollSpeed: 1.0,     // 노트 낙하 속도 배율
  laneKeys: DEFAULT_LANE_KEYS,   // 레인 0~5의 event.code (SPEC 4.1)
  keysoundEnabled: true,         // 장구 키음 켜기 (SPEC 4.6)
  keysoundVolume: 70,            // 장구 키음 음량 0~100
  musicVolume: 100,              // 노래 소리(유튜브 영상 음량) 0~100 (SPEC 4.4)
};

// 숫자 설정의 범위
export const SETTING_LIMITS = {
  offsetMs: { min: -300, max: 300, step: 5 },
  scrollSpeed: { min: 0.5, max: 3, step: 0.1 },
  keysoundVolume: { min: 0, max: 100, step: 5 },
  musicVolume: { min: 0, max: 100, step: 5 },
};

function clampSettings(values) {
  const result = { ...DEFAULT_SETTINGS, laneKeys: [...DEFAULT_LANE_KEYS] };
  for (const key of Object.keys(SETTING_LIMITS)) {
    const num = Number(values?.[key]);
    if (!Number.isFinite(num)) continue;
    const { min, max } = SETTING_LIMITS[key];
    result[key] = Math.min(max, Math.max(min, num));
  }
  result.laneKeys = sanitizeLaneKeys(values?.laneKeys);
  if (typeof values?.keysoundEnabled === 'boolean') result.keysoundEnabled = values.keysoundEnabled;
  return result;
}

function readStoredSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return clampSettings({});
    const stored = JSON.parse(raw);
    // 아주 예전(#2) 버전은 keysoundVolume을 0~1로 저장했다. 키음 켜기 항목이 없으면 그 값은 버리고 기본값을 쓴다.
    if (stored && !('keysoundEnabled' in stored)) delete stored.keysoundVolume;
    return clampSettings(stored);
  } catch {
    return clampSettings({});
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
  const copy = () => ({ ...values, laneKeys: [...values.laneKeys] });
  return {
    get: copy,
    set(patch) {
      values = clampSettings({ ...values, ...patch });
      writeStoredSettings(values);
      listeners.forEach((fn) => fn(copy()));
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
