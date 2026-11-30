// 낙하 화면에서 마우스로 편집하기 (일시정지 상태에서만)
//
// [노트 편집]
//   빈 곳 클릭: 노트 추가 (스냅 켜짐이면 격자에 붙음)
//   빈 곳 드래그: 범위 선택 (Shift: 기존 선택에 더하기)
//   노트 클릭/드래그: 선택하고 옮기기 (시간·레인). Shift+클릭: 선택 추가/해제
//   롱노트 끝 손잡이 드래그: 길이 조절
//   우클릭: 그 노트 삭제
// [박 편집]
//   빈 곳 클릭: 박 추가 / 박 줄 드래그: 옮기기 / 박 줄 우클릭: 삭제

import { MIN_HOLD_SEC, clampLane } from './chartDocument.js';
import { LANE_COUNT } from './chartFile.js';

const DRAG_START_PX = 4;      // 이만큼 움직여야 드래그로 본다
const BEAT_HIT_PX = 6;        // 박 줄을 집을 수 있는 거리
const TAIL_HIT_PX = 7;        // 롱노트 끝 손잡이를 집을 수 있는 거리

// ctx: { canvas, doc, getTimeline(), snap(t), snapHoldEnd(start, t), isEditable(), getEditTarget(), setHover(h|null), setBand(b|null) }
export function attachMouseEditing(ctx) {
  const { canvas, doc } = ctx;
  let drag = null;   // 진행 중인 드래그 정보

  function pointer(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  // 노트 찾기: 롱노트 끝 손잡이 → 노트 몸통 순서
  function hitNote(x, y) {
    const tl = ctx.getTimeline();
    const lane = tl.laneAtX(x);
    if (lane < 0) return null;
    const nh = tl.layout.noteHeight;
    let best = null;
    for (const n of doc.notes) {
      if (n.lane !== lane) continue;
      const headY = tl.timeToY(n.t);
      if (n.type === 'hold') {
        const tailY = tl.timeToY(n.t + n.dur);
        if (Math.abs(y - tailY) <= TAIL_HIT_PX) return { note: n, part: 'tail' };
        if (y >= tailY && y <= headY + nh / 2) best = { note: n, part: 'body' };
      } else if (Math.abs(y - headY) <= nh / 2 + 2) {
        best = { note: n, part: 'body' };
      }
    }
    return best;
  }

  function hitBeat(y) {
    const tl = ctx.getTimeline();
    let best = null;
    for (const b of doc.beats) {
      const d = Math.abs(tl.timeToY(b.t) - y);
      if (d <= BEAT_HIT_PX && (!best || d < best.d)) best = { beat: b, d };
    }
    return best?.beat || null;
  }

  function onMouseDown(e) {
    if (e.button !== 0 || !ctx.isEditable()) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    const p = pointer(e);
    const tl = ctx.getTimeline();
    const t = tl.yToTime(p.y);

    if (ctx.getEditTarget() === 'beats') {
      const beat = hitBeat(p.y);
      if (beat) {
        doc.beginLiveChange();
        drag = { kind: 'beat', beat, startY: p.y, origT: beat.t };
      } else {
        doc.change((d) => d.addBeat(Math.round(t * 1000) / 1000));
      }
      return;
    }

    const hit = hitNote(p.x, p.y);
    if (hit?.part === 'tail') {
      doc.selection.clear();
      doc.selection.add(hit.note.id);
      doc.beginLiveChange();
      drag = { kind: 'resize', note: hit.note };
      return;
    }
    if (hit) {
      if (e.shiftKey) {
        if (doc.selection.has(hit.note.id)) doc.selection.delete(hit.note.id);
        else doc.selection.add(hit.note.id);
        doc.emit();
        return;
      }
      if (!doc.selection.has(hit.note.id)) {
        doc.selection.clear();
        doc.selection.add(hit.note.id);
      }
      const selected = doc.selectedNotes();
      doc.beginLiveChange();
      drag = {
        kind: 'move',
        anchor: hit.note,
        anchorOrigT: hit.note.t,
        startTime: t,
        startLane: hit.note.lane,
        originals: selected.map((n) => ({ n, t: n.t, lane: n.lane })),
      };
      doc.emit();
      return;
    }
    // 빈 곳: 움직이면 범위 선택, 그냥 떼면 노트 추가
    drag = { kind: 'empty', start: p, additive: e.shiftKey, lane: tl.laneAtX(p.x), t };
  }

  function onMouseMove(e) {
    const p = pointer(e);
    const tl = ctx.getTimeline();
    const t = tl.yToTime(p.y);

    if (!drag) {
      // 마우스 위치 미리보기
      if (!ctx.isEditable() || p.x < 0 || p.y < 0 || p.x > tl.layout.width || p.y > tl.layout.height) {
        ctx.setHover(null);
        return;
      }
      const lane = tl.laneAtX(p.x);
      if (ctx.getEditTarget() === 'beats') ctx.setHover({ t: Math.round(t * 1000) / 1000 });
      else ctx.setHover(lane >= 0 && !hitNote(p.x, p.y) ? { t: ctx.snap(t), lane } : null);
      return;
    }

    if (drag.kind === 'beat') {
      drag.beat.t = Math.max(0, Math.round(t * 1000) / 1000);
      doc.updateLive();
    } else if (drag.kind === 'resize') {
      // 롱노트 끝 = 마우스 위치를 격자선에 붙인 자리 (시작보다 앞이면 시작 다음 선)
      const end = ctx.snapHoldEnd ? ctx.snapHoldEnd(drag.note.t, t) : ctx.snap(t);
      drag.note.dur = Math.max(MIN_HOLD_SEC, end - drag.note.t);
      doc.updateLive();
    } else if (drag.kind === 'move') {
      // 기준 노트의 새 시각을 스냅하고, 그 변화량만큼 선택된 노트를 모두 옮긴다
      const newAnchorT = ctx.snap(drag.anchorOrigT + (t - drag.startTime));
      const dt = newAnchorT - drag.anchorOrigT;
      const lane = tl.laneAtX(p.x);
      let dLane = lane >= 0 ? lane - drag.startLane : 0;
      const minLane = Math.min(...drag.originals.map((o) => o.lane));
      const maxLane = Math.max(...drag.originals.map((o) => o.lane));
      dLane = Math.max(-minLane, Math.min(LANE_COUNT - 1 - maxLane, dLane));
      for (const o of drag.originals) {
        o.n.t = Math.max(0, o.t + dt);
        o.n.lane = clampLane(o.lane + dLane);
      }
      doc.updateLive();
    } else if (drag.kind === 'empty' || drag.kind === 'band') {
      const dx = p.x - drag.start.x;
      const dy = p.y - drag.start.y;
      if (drag.kind === 'empty' && Math.hypot(dx, dy) < DRAG_START_PX) return;
      drag.kind = 'band';
      const band = { x: Math.min(p.x, drag.start.x), y: Math.min(p.y, drag.start.y), w: Math.abs(dx), h: Math.abs(dy) };
      ctx.setBand(band);
      selectInBand(band, drag.additive);
    }
  }

  // 범위 상자 안의 노트(머리 기준) 선택
  function selectInBand(band, additive) {
    const tl = ctx.getTimeline();
    if (!additive) doc.selection.clear();
    const tTop = tl.yToTime(band.y);
    const tBottom = tl.yToTime(band.y + band.h);
    for (const n of doc.notes) {
      const cx = tl.laneCenterX(n.lane);
      if (cx >= band.x && cx <= band.x + band.w && n.t <= tTop && n.t >= tBottom) doc.selection.add(n.id);
    }
    doc.emit();
  }

  function onMouseUp() {
    if (!drag) return;
    const finished = drag;
    drag = null;
    if (finished.kind === 'empty') {
      // 클릭: 그 자리에 노트 추가
      if (finished.lane >= 0) {
        doc.change((d) => {
          const note = d.addNote({ t: ctx.snap(finished.t), lane: finished.lane, type: 'tap' });
          d.selection.clear();
          if (note) d.selection.add(note.id);
        });
      } else if (!finished.additive) {
        doc.selection.clear();
        doc.emit();
      }
    } else if (finished.kind === 'band') {
      ctx.setBand(null);
    } else {
      doc.endLiveChange();
    }
  }

  function onContextMenu(e) {
    e.preventDefault();
    if (!ctx.isEditable()) return;
    const p = pointer(e);
    if (ctx.getEditTarget() === 'beats') {
      const beat = hitBeat(p.y);
      if (beat) doc.change((d) => d.removeBeat(beat.id));
      return;
    }
    const hit = hitNote(p.x, p.y);
    if (hit) doc.change((d) => d.removeNotes([hit.note.id]));
  }

  function onMouseLeave() {
    if (!drag) ctx.setHover(null);
  }

  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('mouseleave', onMouseLeave);
  return {
    get dragging() { return drag != null; },
    dispose() {
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('mouseleave', onMouseLeave);
    },
  };
}
