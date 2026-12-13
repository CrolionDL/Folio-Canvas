// A card can disappear before pointerup (file close, redraw or removal).
// The old view must release document listeners and overlays without committing a drop.
export function trackCardDrag(
  doc: Document,
  signal: AbortSignal,
  move: (event: PointerEvent) => void,
  drop: (event: PointerEvent) => void,
  cleanup: () => void,
  cancelOnPointerCancel = false,
) {
  function stop() {
    doc.removeEventListener("pointermove", move, true);
    doc.removeEventListener("pointerup", finish, true);
    doc.removeEventListener("pointercancel", cancel, true);
    signal.removeEventListener("abort", stop);
    cleanup();
  }
  function finish(event: PointerEvent) {
    stop();
    drop(event);
  }
  // Widgets historically finish on pointercancel. Paragraphs cancel instead.
  const cancel = cancelOnPointerCancel ? stop : finish;
  if (signal.aborted) return stop();
  signal.addEventListener("abort", stop, { once: true });
  doc.addEventListener("pointermove", move, true);
  doc.addEventListener("pointerup", finish, true);
  doc.addEventListener("pointercancel", cancel, true);
}
