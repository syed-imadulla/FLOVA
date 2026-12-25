// Delete with a grace period, the way payment apps do it: the entry leaves the list at once, an
// "Undo" bar shows for a few seconds, and only then is the row really deleted. If the app goes to
// the background or the screen closes, the delete is carried out straight away (that is what the
// person asked for); if the phone kills the app first, the entry simply stays: nothing is lost.

export const UNDO_WINDOW_MS = 6000;

export type PendingDelete<T> = { item: T; commit: () => Promise<void> };

export class UndoableDeletes<T extends { id: string }> {
  private pending = new Map<string, { entry: PendingDelete<T>; timer: ReturnType<typeof setTimeout> }>();

  private readonly onChange: (hiddenIds: Set<string>, latest: T | null) => void;
  private readonly onError: (item: T, error: unknown) => void;
  private readonly windowMs: number;

  constructor(
    onChange: (hiddenIds: Set<string>, latest: T | null) => void,
    onError: (item: T, error: unknown) => void,
    windowMs = UNDO_WINDOW_MS
  ) {
    this.onChange = onChange;
    this.onError = onError;
    this.windowMs = windowMs;
  }

  /** Hides the item now and deletes it for real when the undo window ends. */
  schedule(item: T, commit: () => Promise<void>): void {
    this.flush(item.id);
    const timer = setTimeout(() => void this.flush(item.id), this.windowMs);
    this.pending.set(item.id, { entry: { item, commit }, timer });
    this.emit(item);
  }

  /** Puts the item back; nothing was deleted. */
  undo(id: string): boolean {
    const p = this.pending.get(id);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(id);
    this.emit(null);
    return true;
  }

  /** Carries out one pending delete now (or all of them). */
  async flush(id?: string): Promise<void> {
    const ids = id ? [id] : [...this.pending.keys()];
    await Promise.all(
      ids.map(async (key) => {
        const p = this.pending.get(key);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(key);
        try {
          await p.entry.commit();
        } catch (e) {
          this.onError(p.entry.item, e);
        }
        this.emit(null);
      })
    );
  }

  hiddenIds(): Set<string> {
    return new Set(this.pending.keys());
  }

  private emit(latest: T | null): void {
    this.onChange(this.hiddenIds(), latest);
  }
}
