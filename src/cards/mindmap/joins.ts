import type { CanvasData, MindmapData, MindmapTopic, Rect } from "../../types/canvas.ts";
import type { TopicBox } from "./model.ts";

/** A line inside one map that leads a topic into another ("Join into…"). */
type TopicJoin = { from: string; to: string };

/** The joins of a map: lines between two of its topics without an arrowhead. Others are only notes on it. */
function topicJoins(data: CanvasData, id: string): TopicJoin[] {
  const joins: TopicJoin[] = [];
  for (const { fromNode, toNode, fromEnd, toEnd, folio } of data.edges ?? []) {
    const { fromTopic, toTopic } = folio ?? {};
    if (fromNode === id && toNode === id && toEnd === 'none' && (fromEnd ?? 'none') === 'none'
      && typeof fromTopic === 'string' && typeof toTopic === 'string' && fromTopic !== toTopic) joins.push({ from: fromTopic, to: toTopic });
  }
  return joins;
}

/** The boxes of a branch, its joined topics apart (they are placed on their own). */
const branchOf = (box: TopicBox, apart: ReadonlyMap<TopicBox, TopicBox[]>, all = false): TopicBox[] =>
  [box, ...box.children.filter((child) => all || !apart.has(child)).flatMap((child) => branchOf(child, apart, all))];
const lineage = (box: TopicBox): TopicBox[] => box.parent ? [box, ...lineage(box.parent)] : [box];

/** The side of the central topic a branch stands on in a two-sided map. */
function rootSide(topic: Partial<MindmapTopic>, index: number): "left" | "right" {
  return topic.side === 'left' || topic.side === 'right' ? topic.side : index % 2 ? 'left' : 'right';
}

/** The way a topic's branch grows: the layout's, or its side of the central topic. */
function growth(box: TopicBox, layout: string) {
  const top = lineage(box).at(-2);
  if (!top?.parent) return layout === 'left' || layout === 'up' || layout === 'down' ? layout : 'right';
  if (layout === 'both') return rootSide(top.topic, top.parent.topic.children.indexOf(top.topic));
  if (layout === 'timeline') return top.tip ? 'right' : top.parent.children.filter((child) => !child.tip).indexOf(top) % 2 ? 'down' : 'up';
  return layout === 'left' || layout === 'up' || layout === 'down' ? layout : 'right';
}

/**
 * The topics that others join, each with the topics leading into it, in the order they can be placed (one that
 * leads into another first). An outline keeps its lines in order, so nothing is taken out of it.
 */
function joinedTopics(boxes: TopicBox[], mm: MindmapData, layout: string, joins: TopicJoin[]): Map<TopicBox, TopicBox[]> {
  const found = new Map<TopicBox, TopicBox[]>();
  if (layout === 'list' || !joins.length) return found;
  const byId = new Map(boxes.map((box) => [box.topic.id, box]));
  // A topic folded away counts as the one it is folded into.
  const shown = new Map<string, TopicBox>();
  const visit = (topic: MindmapData['root'], over: TopicBox | undefined) => {
    const box = byId.get(topic.id) ?? over;
    if (box) shown.set(topic.id, box);
    for (const child of topic.children) visit(child, box);
  };
  visit(mm.root, undefined);
  for (const { from, to } of joins) {
    const source = shown.get(from), target = byId.get(to);
    if (!source || !target?.parent || lineage(source).includes(target) || lineage(target).includes(source)) continue;
    // Across the central topic there is no place ahead of both.
    if (layout === 'both' && growth(source, layout) !== growth(target, layout)) continue;
    const sources = found.get(target) ?? [];
    if (!sources.includes(source)) found.set(target, [...sources, source]);
  }
  const ordered = new Map<TopicBox, TopicBox[]>();
  for (let left = [...found]; left.length;) {
    const ready = left.filter(([target, sources]) => ![target.parent as TopicBox, ...sources]
      .some((box) => lineage(box).some((over) => left.some(([other]) => other === over))));
    // Topics that lead into each other in a circle stay in their branches.
    if (!ready.length) break;
    for (const [target, sources] of ready) {
      ordered.set(target, sources);
      // One of the timeline's own topics goes to its end, on the axis itself, and grows on from there.
      if (layout !== 'timeline' || target.depth !== 1) continue;
      target.tip = true;
      for (const box of branchOf(target, ordered, true)) if (box !== target) box.via = 'right';
    }
    left = left.filter((entry) => !ready.includes(entry));
  }
  return ordered;
}

/**
 * Put each joined topic midway between the topics that lead into it, ahead of them and of all that lies
 * between them. Where its branch would not fit there, the branches on either side move apart.
 */
function placeJoined(joined: Map<TopicBox, TopicBox[]>, boxes: TopicBox[], options: {
  layout: string; gap: number; spread: number; levels: number[] | null;
  placeBranch: (children: TopicBox[], center: number, side: string) => void;
}) {
  const { layout, gap, spread, levels, placeBranch } = options;
  const waiting = new Set([...joined.keys()].flatMap((box) => branchOf(box, joined)));

  for (const [box, sources] of joined) {
    const own = branchOf(box, joined);
    for (const item of own) waiting.delete(item);
    const others = boxes.filter((item) => !waiting.has(item) && !own.includes(item));
    if (box.tip) {
      box.x = Math.max(...others.map((item) => item.x + item.width)) + gap;
      box.y = -box.height / 2;
      placeBranch(box.children, 0, 'right');
      continue;
    }
    const side = growth(box, layout);
    const [axis, extent, out, depth] = side === 'up' || side === 'down' ? (['x', 'width', 'y', 'height'] as const) : (['y', 'height', 'x', 'width'] as const);
    const middle = (item: Rect) => item[axis] + item[extent] / 2;
    const range = (items: TopicBox[]) => ({
      from: Math.min(...items.map((item) => item[axis])), to: Math.max(...items.map((item) => item[axis] + item[extent])),
    });
    const slide = (items: TopicBox[], by: number) => { for (const item of items) item[axis] += by; };
    const parent = box.parent as TopicBox;
    const back = side === 'left' || side === 'up';
    // The parent leads into it too, unless the others are its own branches.
    const leads = sources.some((source) => lineage(source).includes(parent)) ? sources : [parent, ...sources];
    const centers = leads.map(middle);
    const first = Math.min(...centers), final = Math.max(...centers), center = (first + final) / 2;
    const before = [parent, ...[...sources, ...others.filter((item) => item[axis] < final && item[axis] + item[extent] > first)]
      .filter((item) => growth(item, layout) === side)];
    const ends = before.map((item) => back ? item[out] : item[out] + item[depth]);
    if (levels) ends.push(back ? parent[out] + parent[depth] - levels[parent.depth] : parent[out] + levels[parent.depth]);
    box[out] = back ? Math.min(...ends) - gap - box[depth] : Math.max(...ends) + gap;
    box[axis] = center - box[extent] / 2;
    placeBranch(box.children, center, side);
    const blocked = () => own.some((a) => others.some((b) => a[axis] < b[axis] + b[extent] + spread - 0.5 && b[axis] < a[axis] + a[extent] + spread - 0.5
      && a[out] < b[out] + b[depth] + spread && b[out] < a[out] + a[depth] + spread));
    if (!blocked()) continue;

    // The lowest topic with branches on both sides of the place: they, and all beside them, make room.
    const shared = lineage(leads[0]).filter((over) => leads.every((lead) => lineage(lead).includes(over)));
    const placed = (item: TopicBox) => branchOf(item, joined, true).filter((one) => !waiting.has(one) && !own.includes(one));
    const rows = (over: TopicBox) => over.children.filter((child) => !joined.has(child) && growth(child, layout) === side)
      .map((child) => ({ child, items: placed(child) })).map((row) => ({ ...row, ...range(row.items) })).sort((a, b) => a.from - b.from);
    const over = shared.find((item) => rows(item).length > 1);
    const need = range(own);
    if (over) {
      const list = rows(over);
      const gaps = list.slice(1).map((next, i) => ({ at: i + 1, from: Math.max(...list.slice(0, i + 1).map((row) => row.to)), to: next.from }));
      const near = (item: { from: number; to: number }) => Math.abs((item.from + item.to) / 2 - center);
      const spot = gaps.reduce((best, item) => near(item) < near(best) ? item : best);
      const apart = Math.max(0, (need.to - need.from + spread * 2 - (spot.to - spot.from)) / 2);
      for (const [i, row] of list.entries()) slide(row.items, i < spot.at ? -apart : apart);
      for (let inner = over; inner.parent; inner = inner.parent) {
        const run = rows(inner.parent), here = run.findIndex((row) => row.child === inner);
        // A joined topic further up has no row of its own; what is beside it was placed around it.
        if (here >= 0) for (const [i, row] of run.entries()) if (i !== here) slide(row.items, i < here ? -apart : apart);
      }
      slide(own, (spot.from + spot.to) / 2 - (need.from + need.to) / 2);
    }
    // Still no room (or nothing to move apart): past whatever is in the way.
    for (let i = 0; i < others.length && blocked(); i++) {
      const now = range(own);
      const hit = others.filter((b) => own.some((a) => a[axis] < b[axis] + b[extent] + spread - 0.5 && b[axis] < a[axis] + a[extent] + spread - 0.5
        && a[out] < b[out] + b[depth] + spread && b[out] < a[out] + a[depth] + spread));
      slide(own, range(hit).to + spread - now.from);
    }
  }
}

export { joinedTopics, placeJoined, rootSide, topicJoins, type TopicJoin };
