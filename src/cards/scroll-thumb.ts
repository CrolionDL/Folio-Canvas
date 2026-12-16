/**
 * A selected card scrolls text that runs past it without a native scrollbar, which would take room
 * from the text and lay out again diagrams sized to their box. This thumb stands in for it: it floats
 * over the card's right edge, shows while the text scrolls or the pointer rests on it, fades a moment
 * later, and can be dragged. It never takes width from the text.
 */
const SCROLLERS = ".folio-card-markdown, .folio-file-markdown";
const MIN_THUMB = 24;
const LINGER = 900;

export function mountScrollThumb(card: HTMLElement) {
  const doc = card.ownerDocument;
  const thumb = card.createDiv({ cls: "folio-scroll-thumb", attr: { "data-canvas-control": "true", "aria-hidden": "true" } });
  thumb.hidden = true;
  let scroller: HTMLElement | null = null;
  let timer = 0;
  let drag: { y: number; top: number; id: number } | null = null;

  /** Places the thumb along `el`'s right edge, sized to the part of the text in view. */
  function place(el: HTMLElement) {
    const room = el.scrollHeight - el.clientHeight;
    if (room <= 1 || card.dataset.selected !== "true" || card.dataset.editing === "true") return hide(true);
    scroller = el;
    const track = el.clientHeight - 4;
    const size = Math.max(MIN_THUMB, Math.round(track * el.clientHeight / el.scrollHeight));
    const top = el.offsetTop + 2 + Math.round((track - size) * el.scrollTop / room);
    thumb.style.top = top + "px";
    thumb.style.height = size + "px";
    thumb.style.right = Math.max(2, card.clientWidth - el.offsetLeft - el.offsetWidth + 2) + "px";
    thumb.hidden = false;
    thumb.classList.add("is-visible");
    linger();
  }
  function linger() {
    const win = doc.defaultView;
    if (!win) return;
    win.clearTimeout(timer);
    timer = win.setTimeout(() => { if (!drag && !thumb.matches(":hover")) thumb.classList.remove("is-visible"); }, LINGER);
  }
  function hide(now = false) {
    thumb.classList.remove("is-visible");
    if (now) thumb.hidden = true;
  }

  // Scroll events do not bubble: catch them on the way down to the scrolling text.
  card.addEventListener("scroll", (event) => {
    const el = event.target as HTMLElement;
    if (el instanceof (doc.defaultView?.HTMLElement ?? HTMLElement) && el.matches(SCROLLERS)) place(el);
  }, { capture: true, passive: true });
  thumb.addEventListener("pointerenter", () => { if (scroller) place(scroller); });
  // Pointing at a selected card whose text runs past it shows where the text is, briefly.
  card.addEventListener("pointerenter", () => {
    const el = card.querySelector<HTMLElement>(SCROLLERS);
    if (el && card.dataset.selected === "true") place(el);
  });
  // A wheel turn on the thumb scrolls the text, as it would on the text itself.
  thumb.addEventListener("wheel", (event) => {
    if (!scroller) return;
    event.preventDefault();
    event.stopPropagation();
    scroller.scrollTop += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
  }, { passive: false });
  thumb.addEventListener("pointerleave", () => linger());
  thumb.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !scroller) return;
    event.preventDefault();
    event.stopPropagation();
    try { thumb.setPointerCapture(event.pointerId); } catch { /* a pointer the page did not see go down */ }
    drag = { y: event.clientY, top: scroller.scrollTop, id: event.pointerId };
    thumb.classList.add("is-dragging");
  });
  thumb.addEventListener("pointermove", (event) => {
    if (!drag || !scroller || event.pointerId !== drag.id) return;
    event.preventDefault();
    event.stopPropagation();
    const scale = scroller.getBoundingClientRect().height / (scroller.clientHeight || 1);
    const track = scroller.clientHeight - 4 - thumb.offsetHeight;
    const room = scroller.scrollHeight - scroller.clientHeight;
    if (track > 0) scroller.scrollTop = drag.top + (event.clientY - drag.y) / scale * room / track;
  });
  const release = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return;
    event.stopPropagation();
    drag = null;
    thumb.classList.remove("is-dragging");
    linger();
  };
  thumb.addEventListener("pointerup", release);
  thumb.addEventListener("pointercancel", release);
  // A press on the thumb is not a press on the card: no drag, no selection change.
  for (const type of ["click", "dblclick", "contextmenu"]) thumb.addEventListener(type, (event) => event.stopPropagation());
  return thumb;
}
