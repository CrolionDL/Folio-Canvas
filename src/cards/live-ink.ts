import { RangeSetBuilder, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

/** A colour wrapper Folio wrote: its two tags, the text between them and the colours it sets. */
export type InkSpan = { open: [number, number], close: [number, number], color?: string, background?: string };

// Only the exact wrapper the colour tools write (see inlineEdit), around text on one line.
const OWN_SPAN = /<span style="(?:color:(#[\da-f]{6});)?(?:background-color:(#[\da-f]{6});)?">([^<>\n]+)<\/span>/gi;

/** The colour wrappers in `text`, in order. */
export function inkSpans(text: string): InkSpan[] {
  const spans: InkSpan[] = [];
  for (const match of text.matchAll(OWN_SPAN)) {
    if (!match[1] && !match[2]) continue;
    const from = match.index;
    const openEnd = from + match[0].length - match[3].length - "</span>".length;
    const to = from + match[0].length;
    spans.push({
      open: [from, openEnd], close: [to - "</span>".length, to],
      ...(match[1] ? { color: match[1] } : {}), ...(match[2] ? { background: match[2] } : {}),
    });
  }
  return spans;
}

const hidden = Decoration.replace({});

function decorate(view: EditorView): { decorations: DecorationSet, tags: DecorationSet } {
  const all = new RangeSetBuilder<Decoration>();
  const tags = new RangeSetBuilder<Decoration>();
  for (const span of inkSpans(view.state.doc.toString())) {
    const style = (span.color ? "color:" + span.color + ";" : "")
      + (span.background ? "background-color:" + span.background + ";" : "");
    all.add(span.open[0], span.open[1], hidden);
    all.add(span.open[1], span.close[0], Decoration.mark({ attributes: { style } }));
    all.add(span.close[0], span.close[1], hidden);
    tags.add(span.open[0], span.open[1], hidden);
    tags.add(span.close[0], span.close[1], hidden);
  }
  return { decorations: all.finish(), tags: tags.finish() };
}

/**
 * Editing a card shows its coloured text in colour, not the `<span style>` tags that store it. The
 * tags stay in the text, out of sight, and the caret steps over them.
 */
const inkPlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  tags: DecorationSet;
  constructor(view: EditorView) {
    ({ decorations: this.decorations, tags: this.tags } = decorate(view));
  }
  update(update: ViewUpdate) {
    if (update.docChanged) ({ decorations: this.decorations, tags: this.tags } = decorate(update.view));
  }
}, {
  decorations: (plugin) => plugin.decorations,
  provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.tags ?? Decoration.none),
});

/** Adds the colour display to a live editor's CodeMirror view. */
export function showInk(view: object) {
  (view as EditorView).dispatch({ effects: StateEffect.appendConfig.of(inkPlugin) });
}
