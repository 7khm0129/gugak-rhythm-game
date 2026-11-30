// 타이밍 패널 (SPEC 4.8): BPM 구간 목록, 오프셋 미세 조정, 메트로놈, 탭 BPM, 박 기록으로 맞추기,
// 전체 노트를 격자에 맞추기.

import { h, setChildren } from '../util/dom.js';
import { MIN_BPM, MAX_BPM, bpmFromTaps, fitTimingToBeats, prepareTiming } from './timingMath.js';
import { snapTime, snapHoldEnd } from './snapGrid.js';
import { normalizeTimingEntry } from './chartFile.js';

export const DEFAULT_BPM = 100;            // 새 구간의 기본값 (임시)
export const DEFAULT_BEATS_PER_MEASURE = 4;
export const FAR_MOVE_SEC = 0.05;           // 격자 맞추기에서 이보다 많이 움직인 노트는 강조
const TAP_RESET_SEC = 2.5;                  // 탭 사이가 이보다 길면 새로 센다
const TAP_KEEP = 16;                        // 최근 탭 몇 개로 계산할지

// ctx: { container, doc, getCursorChart(), getDivision(), getTapTime(perfMs), metronome,
//        setMessage(text, isError), setFlagged(Set), focusCanvas() }
export function createTimingPanel(ctx) {
  const { doc } = ctx;
  let selectedId = null;
  let taps = [];
  let lastFit = null;

  const el = {
    notice: h('p', { class: 'ce-notice' }),
    table: h('div', { class: 'ce-timing-table' }),
    offset: h('strong', { class: 'ce-offset' }, '-'),
    metronome: h('button', { type: 'button', class: 'btn btn-small' }, '메트로놈 켜기 (M)'),
    tapText: h('span', { class: 'muted' }, '박마다 T를 누르세요'),
    fitText: h('span', { class: 'muted' }, ''),
  };

  const selected = () => doc.timingById(selectedId) || doc.timing[0] || null;

  // ----- 구간 편집 -----
  function addSegment() {
    const t = Math.round(ctx.getCursorChart() * 1000) / 1000;
    const base = prepareTiming(doc.timing).filter((s) => s.t <= t).pop();   // 앞 구간의 BPM을 이어받는다
    let created = null;
    doc.change((d) => {
      created = d.addTimingSegment({ t, bpm: base?.bpm ?? DEFAULT_BPM, beatsPerMeasure: base?.beatsPerMeasure ?? DEFAULT_BEATS_PER_MEASURE });
      if (created) selectedId = created.id;
    });
    if (!created) ctx.setMessage('같은 시각에 이미 구간이 있습니다.', true);
    else ctx.setMessage(`BPM 구간을 ${t.toFixed(3)}초에 추가했습니다 (BPM ${created.bpm}). 탭 BPM이나 박 기록으로 맞춰 주세요.`);
  }

  function updateSegment(id, field, value) {
    const seg = doc.timingById(id);
    if (!seg) return;
    const next = normalizeTimingEntry({ ...seg, [field]: Number(value) });
    if (!next) {
      ctx.setMessage(field === 'bpm' ? `BPM은 ${MIN_BPM}~${MAX_BPM} 사이여야 합니다.` : '값이 올바르지 않습니다.', true);
      render();
      return;
    }
    if (field === 't' && doc.timing.some((s) => s.id !== id && Math.abs(s.t - next.t) < 0.001)) {
      ctx.setMessage('같은 시각에 이미 구간이 있습니다.', true);
      render();
      return;
    }
    doc.change(() => Object.assign(seg, next));
  }

  // 첫 구간의 시작 시각 = 오프셋. 미세 조정은 첫 구간만 옮긴다 (다른 구간 시작은 그대로).
  function nudgeOffset(deltaSec) {
    const first = doc.timing[0];
    if (!first) { ctx.setMessage('먼저 BPM 구간을 추가하세요.', true); return; }
    const t = Math.round((first.t + deltaSec) * 1000) / 1000;
    if (t < 0 || (doc.timing[1] && t >= doc.timing[1].t)) return;
    doc.change(() => { first.t = t; });
  }

  // 선택한 구간 시작을 한 박 앞/뒤로 (마디 첫 박 위치를 맞출 때)
  function shiftSelectedByBeat(direction) {
    const seg = selected();
    if (!seg) return;
    const t = Math.round((seg.t + direction * (60 / seg.bpm)) * 1000) / 1000;
    if (t < 0) return;
    doc.change(() => { seg.t = t; });
  }

  // ----- 탭 BPM -----
  function tap(perfMs) {
    const t = ctx.getTapTime(perfMs);
    if (taps.length && (t - taps[taps.length - 1] > TAP_RESET_SEC || t <= taps[taps.length - 1])) taps = [];
    taps.push(t);
    if (taps.length > TAP_KEEP) taps.shift();
    renderTap();
  }

  function tapBpm() {
    return bpmFromTaps(taps);
  }

  function applyTapBpm() {
    const bpm = tapBpm();
    const seg = selected();
    if (!bpm) { ctx.setMessage('탭을 2번 이상 해 주세요.', true); return; }
    if (!seg) {
      // 구간이 없으면 첫 탭 자리에서 새 구간을 만든다
      doc.change((d) => {
        const s = d.addTimingSegment({ t: Math.round(Math.max(0, ctx.getCursorChart()) * 1000) / 1000, bpm: Math.round(bpm * 100) / 100, beatsPerMeasure: DEFAULT_BEATS_PER_MEASURE });
        if (s) selectedId = s.id;
      });
    } else {
      doc.change(() => { seg.bpm = Math.round(bpm * 100) / 100; });
    }
    ctx.setMessage(`탭 BPM ${bpm.toFixed(2)}을 적용했습니다.`);
  }

  // ----- 박 기록으로 맞추기 -----
  function fitSelected() {
    const seg = selected();
    if (!seg) { ctx.setMessage('먼저 BPM 구간을 추가하고 BPM을 대략 맞춰 주세요 (탭 BPM).', true); return; }
    const segs = prepareTiming(doc.timing);
    const idx = doc.timing.findIndex((s) => s.id === seg.id);
    const from = idx === 0 ? 0 : seg.t;
    const to = segs[idx]?.end ?? Infinity;
    const beatTimes = doc.beats.map((b) => b.t).filter((t) => t >= from && t < to);
    const result = fitTimingToBeats(beatTimes, seg, ctx.getDivision());
    if (result.error) { ctx.setMessage(result.error, true); return; }
    if (idx + 1 < doc.timing.length && result.t >= doc.timing[idx + 1].t) {
      ctx.setMessage('맞춘 시작 시각이 다음 구간보다 뒤입니다. 구간을 확인해 주세요.', true);
      return;
    }
    doc.change(() => {
      seg.t = Math.round(Math.max(0, result.t) * 1000) / 1000;
      seg.bpm = Math.round(result.bpm * 1000) / 1000;
    });
    lastFit = result;
    ctx.setMessage(`박 기록 ${result.used}개로 맞췄습니다: BPM ${result.bpm.toFixed(2)}, 시작 ${seg.t.toFixed(3)}초, 오차 평균 ${result.rmsMs.toFixed(1)}ms · 최대 ${result.maxMs.toFixed(1)}ms`);
    renderFit();
  }

  // ----- 전체 노트를 격자에 맞추기 -----
  function alignAllNotes() {
    if (!doc.timing.length) { ctx.setMessage('타이밍을 먼저 정해 주세요.', true); return; }
    const division = ctx.getDivision();
    const far = new Set();
    let duplicates = 0;
    doc.change((d) => {
      for (const n of d.notes) {
        const newT = snapTime(n.t, d, division);
        let moved = Math.abs(newT - n.t);
        if (n.type === 'hold') {
          const end = snapHoldEnd(newT, n.t + n.dur, d, division);
          moved = Math.max(moved, Math.abs(end - (n.t + n.dur)));
          n.dur = end - newT;
        }
        n.t = newT;
        if (moved > FAR_MOVE_SEC) far.add(n.id);
      }
      // 같은 레인·같은 시각·같은 종류가 겹치면 하나만 남긴다
      const seen = new Set();
      d.notes = d.notes.filter((n) => {
        const key = `${n.lane}:${Math.round(n.t * 1000)}:${n.type}`;
        if (seen.has(key)) { duplicates += 1; far.delete(n.id); return false; }
        seen.add(key);
        return true;
      });
    });
    ctx.setFlagged(far);
    ctx.setMessage(`전체 노트를 1/${division} 격자에 맞췄습니다. 50ms 넘게 움직인 노트 ${far.size}개(빨간 테두리)${duplicates ? `, 겹쳐서 합친 노트 ${duplicates}개` : ''}. 되돌리려면 Ctrl+Z.`);
  }

  // ----- 메트로놈 -----
  function toggleMetronome() {
    ctx.metronome.setEnabled(!ctx.metronome.enabled);
    renderMetronome();
    ctx.setMessage(ctx.metronome.enabled ? '메트로놈을 켰습니다. 재생하면 박마다 소리가 납니다 (마디 첫 박은 높은 소리).' : '메트로놈을 껐습니다.');
  }

  // ----- 그리기 -----
  function renderTap() {
    const bpm = tapBpm();
    el.tapText.textContent = taps.length < 2 ? `탭 ${taps.length}번 · 박마다 T를 누르세요` : `탭 ${taps.length}번 · ${bpm.toFixed(2)} BPM`;
  }

  function renderFit() {
    el.fitText.textContent = lastFit
      ? `최근 맞춤: 박 ${lastFit.used}개 사용(${lastFit.excluded}개 제외) · 오차 평균 ${lastFit.rmsMs.toFixed(1)}ms · 최대 ${lastFit.maxMs.toFixed(1)}ms`
      : '';
  }

  function renderMetronome() {
    el.metronome.textContent = ctx.metronome.enabled ? '메트로놈 끄기 (M)' : '메트로놈 켜기 (M)';
    el.metronome.classList.toggle('is-active', ctx.metronome.enabled);
  }

  function numberInput(seg, field, step, width) {
    const input = h('input', { type: 'number', step, value: field === 't' ? seg.t.toFixed(3) : String(seg[field]), class: 'ce-num', style: { width } });
    input.addEventListener('change', () => updateSegment(seg.id, field, input.value));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { input.blur(); ctx.focusCanvas(); } });
    return input;
  }

  function render() {
    if (!doc.timing.find((s) => s.id === selectedId)) selectedId = doc.timing[0]?.id ?? null;
    el.notice.hidden = doc.timing.length > 0;
    el.notice.textContent = '타이밍을 먼저 정해 주세요. 현재 위치에서 "구간 추가"를 누르고, 탭 BPM(T)이나 박 기록으로 BPM을 맞춥니다.';
    // 입력 중이면 표를 다시 만들지 않는다 (커서가 사라지지 않게)
    if (!el.table.contains(document.activeElement)) {
      setChildren(el.table,
        doc.timing.length ? h('div', { class: 'ce-timing-row ce-timing-head' },
          h('span', {}, ''), h('span', {}, '시작(초)'), h('span', {}, 'BPM'), h('span', {}, '박/마디'), h('span', {}, '')) : null,
        doc.timing.map((seg, i) => {
          const row = h('div', { class: `ce-timing-row ${seg.id === selectedId ? 'is-selected' : ''}` },
            h('button', { type: 'button', class: 'btn btn-small', title: '이 구간 선택', onClick: () => { selectedId = seg.id; render(); } }, seg.id === selectedId ? '●' : `${i + 1}`),
            numberInput(seg, 't', '0.001', '7em'),
            numberInput(seg, 'bpm', '0.01', '6em'),
            numberInput(seg, 'beatsPerMeasure', '1', '4em'),
            h('button', { type: 'button', class: 'btn btn-small', title: '구간 삭제', onClick: () => doc.change((d) => d.removeTimingSegment(seg.id)) }, '삭제'),
          );
          return row;
        }),
      );
    }
    el.offset.textContent = doc.timing[0] ? `${doc.timing[0].t.toFixed(3)}초` : '-';
    renderTap();
    renderFit();
    renderMetronome();
  }

  const btn = (label, onClick, title) => h('button', { type: 'button', class: 'btn btn-small', title, onClick: () => { onClick(); ctx.focusCanvas(); } }, label);

  setChildren(ctx.container,
    h('h3', {}, '타이밍 (BPM 격자)'),
    el.notice,
    el.table,
    h('div', { class: 'ce-row' },
      btn('구간 추가 (현재 위치)', addSegment),
      btn('선택 구간 −1박', () => shiftSelectedByBeat(-1), '선택한 구간의 시작을 한 박 앞으로'),
      btn('선택 구간 +1박', () => shiftSelectedByBeat(1), '선택한 구간의 시작을 한 박 뒤로'),
    ),
    h('div', { class: 'ce-row' },
      h('span', { class: 'ce-label' }, '오프셋'),
      btn('−10ms', () => nudgeOffset(-0.01)), btn('−1ms', () => nudgeOffset(-0.001)),
      el.offset,
      btn('+1ms', () => nudgeOffset(0.001)), btn('+10ms', () => nudgeOffset(0.01)),
      h('span', { class: 'muted' }, '(첫 구간 시작)'),
    ),
    h('div', { class: 'ce-row' },
      h('span', { class: 'ce-label' }, '듣기'),
      el.metronome,
    ),
    h('div', { class: 'ce-row' },
      h('span', { class: 'ce-label' }, '탭 BPM'),
      el.tapText,
      btn('이 구간에 적용', applyTapBpm),
      btn('다시 세기', () => { taps = []; renderTap(); }),
    ),
    h('div', { class: 'ce-row' },
      h('span', { class: 'ce-label' }, '박 기록'),
      btn('선택 구간을 박 기록으로 맞추기', fitSelected, 'Space로 찍은 박(beats)으로 BPM과 시작 시각을 직선 맞춤. 현재 스냅 분할의 칸에 맞춰 계산합니다.'),
      el.fitText,
    ),
    h('div', { class: 'ce-row' },
      btn('전체 노트를 격자에 맞추기', alignAllNotes, '현재 스냅 분할의 가장 가까운 선으로 모든 노트를 옮깁니다'),
    ),
  );
  el.metronome.addEventListener('click', () => { toggleMetronome(); ctx.focusCanvas(); });

  render();
  return { render, tap, toggleMetronome, get selectedId() { return selectedId; } };
}
