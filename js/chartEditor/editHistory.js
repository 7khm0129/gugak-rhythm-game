// 되돌리기 / 다시 하기 (Ctrl+Z / Ctrl+Y)
//
// 방식: 편집하기 "직전"의 채보 전체를 문자열(스냅샷)로 저장해 둔다.
// - 되돌리기: 지금 상태를 redo 쪽에 넣고, undo 쪽 마지막 스냅샷으로 돌아간다.
// - 다시 하기: 반대로.
// - 새 편집을 하면 redo 쪽은 비운다 (갈라진 미래는 버림).
// 채보 하나가 수천 개 노트여도 수백 KB라서, 단순한 전체 스냅샷 방식으로 충분하다.

export const HISTORY_LIMIT = 200;

export class EditHistory {
  constructor(limit = HISTORY_LIMIT) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }

  // 편집 직전 상태를 기록
  record(snapshot) {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  // 마지막 기록을 취소 (드래그했는데 실제로 바뀐 것이 없을 때)
  dropLast() {
    this.undoStack.pop();
  }

  get lastSnapshot() {
    return this.undoStack[this.undoStack.length - 1];
  }

  undo(currentSnapshot) {
    if (!this.undoStack.length) return null;
    this.redoStack.push(currentSnapshot);
    return this.undoStack.pop();
  }

  redo(currentSnapshot) {
    if (!this.redoStack.length) return null;
    this.undoStack.push(currentSnapshot);
    return this.redoStack.pop();
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
}
