import { t } from "../i18n/index.ts";
import { boundsOf, clamp, contains, isRect } from "../layout/geometry.ts";
import type { CanvasNode, Point, Rect } from "../types/canvas.ts";

type MiniNode = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  type: string;
};
type MiniLayout = {
  bounds: Rect;
  content: Rect;
  scale: number;
  toWorld: (x: number, y: number) => Point;
  toMini: (rect: Rect) => Rect;
};
type MiniMetrics = {
  box: DOMRect;
  width: number;
  height: number;
};
type MiniDrag = {
  id: number;
  size: MiniMetrics;
  layout: MiniLayout;
  offset: Point;
};
type MiniPreviousLayout = {
  x: number;
  y: number;
  worldWidth: number;
  worldHeight: number;
  width: number;
  height: number;
};
type MiniMapApi = {
  getNodes: () => CanvasNode[];
  getView: () => Rect;
  setCenter: (x: number, y: number) => void;
};

const NS = "http://www.w3.org/2000/svg";
const WIDTH = 174;
const HEIGHT = 112;
const MARGIN = 8;

/**
 * The minimap maps the cards' own extent with a small margin, so the content fills the map
 * whatever the zoom; the view frame is clipped to the map (dashed where it runs past). A view
 * panned clear of the content widens the map to include it, so the frame never goes missing.
 * `content` is the cards' own extent, for clamping navigation.
 */
function minimapMapping(nodes: CanvasNode[], view: Rect, width: number = WIDTH, height: number = HEIGHT): MiniLayout {
  const content = boundsOf(nodes) ?? view;
  const pad = Math.max(24, Math.max(content.width, content.height) * 0.06);
  let bounds = {
    x: content.x - pad, y: content.y - pad,
    width: content.width + pad * 2, height: content.height + pad * 2,
  };
  const overlaps = view.x < bounds.x + bounds.width && view.x + view.width > bounds.x
    && view.y < bounds.y + bounds.height && view.y + view.height > bounds.y;
  if (!overlaps) {
    const left0 = Math.min(bounds.x, view.x), top0 = Math.min(bounds.y, view.y);
    bounds = {
      x: left0, y: top0,
      width: Math.max(bounds.x + bounds.width, view.x + view.width) - left0,
      height: Math.max(bounds.y + bounds.height, view.y + view.height) - top0,
    };
  }
  const scale = Math.min(
    Math.max(1, width - MARGIN * 2) / Math.max(1, bounds.width),
    Math.max(1, height - MARGIN * 2) / Math.max(1, bounds.height)
  );
  const left = (width - bounds.width * scale) / 2;
  const top = (height - bounds.height * scale) / 2;
  return {
    bounds,
    content,
    scale,
    toWorld(x, y) {
      return { x: bounds.x + (x - left) / scale, y: bounds.y + (y - top) / scale };
    },
    toMini(rect) {
      return {
        x: left + (rect.x - bounds.x) * scale,
        y: top + (rect.y - bounds.y) * scale,
        width: rect.width * scale,
        height: rect.height * scale
      };
    }
  };
}

function axisCenter(value: number, start: number, extent: number, viewExtent: number): number {
  const a = start + viewExtent / 2;
  const b = start + extent - viewExtent / 2;
  return clamp(value, Math.min(a, b), Math.max(a, b));
}

function clampCenter(x: number, y: number, bounds: Rect, view: Rect): Point {
  return {
    x: axisCenter(x, bounds.x, bounds.width, view.width),
    y: axisCenter(y, bounds.y, bounds.height, view.height)
  };
}

function setRect(element: SVGElement, rect: Rect, minimum: number = 0) {
  element.setAttribute("x", String(rect.x));
  element.setAttribute("y", String(rect.y));
  element.setAttribute("width", String(Math.max(minimum, rect.width)));
  element.setAttribute("height", String(Math.max(minimum, rect.height)));
}

function sameGeometry(a: MiniNode | null | undefined, b: MiniNode): boolean|null|undefined {
  return a && a.id === b.id && a.x === b.x && a.y === b.y && a.width === b.width
    && a.height === b.height && a.type === b.type;
}

function mountMinimap(host: HTMLElement, { getNodes, getView, setCenter }: MiniMapApi): { update: () => void, destroy: () => void } {
  const doc = host.ownerDocument;
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("class", "fc-minimap");
  svg.setAttribute("width", String(WIDTH));
  svg.setAttribute("height", String(HEIGHT));
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("role", "group");
  // Named by its title: an `aria-label` here would reach Obsidian's tooltips, which fail on SVG.
  const name = doc.createElementNS(NS, "title");
  name.textContent = t("board.canvasMinimap");
  svg.append(name);
  const content = doc.createElementNS(NS, "g");
  const frame = doc.createElementNS(NS, "rect");
  frame.setAttribute("class", "fc-minimap-viewport");
  frame.setAttribute("vector-effect", "non-scaling-stroke");
  svg.append(content, frame);
  host.append(svg);

  let drag: MiniDrag | undefined;
  let previousNodes: MiniNode[] = [];
  let previousLayout: MiniPreviousLayout | undefined;
  const marks: Map<string, SVGElement> = new Map();

  function metrics(): MiniMetrics {
    const box = svg.getBoundingClientRect();
    return { box, width: svg.clientWidth || WIDTH, height: svg.clientHeight || HEIGHT };
  }

  function update() {
    const nodes = getNodes().filter(isRect);
    const view = getView();
    const { width, height } = metrics();
    // While the frame is dragged the map holds still under the pointer.
    const layout = drag?.layout ?? minimapMapping(nodes, view, width, height);
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    const bounds = layout.bounds;
    const redraw = !previousLayout || previousLayout.width !== width || previousLayout.height !== height
      || bounds.x !== previousLayout.x || bounds.y !== previousLayout.y
      || bounds.width !== previousLayout.worldWidth || bounds.height !== previousLayout.worldHeight
      || previousNodes.length !== nodes.length || nodes.some((node, index) => !sameGeometry(previousNodes[index], node));
    if (redraw) {
      const ids = new Set(nodes.map(node => node.id));
      for (const [id, element] of marks) {
        if (ids.has(id)) continue;
        element.remove();
        marks.delete(id);
      }
      const ordered = nodes.filter(node => node.type === "group").concat(nodes.filter(node => node.type !== "group"));
      for (const node of ordered) {
        let mark = marks.get(node.id);
        if (!mark) {
          mark = doc.createElementNS(NS, "rect");
          marks.set(node.id, mark);
        }
        mark.setAttribute("class", node.type === "group" ? "fc-minimap-node fc-minimap-group" : "fc-minimap-node");
        setRect(mark, layout.toMini(node), 1);
        content.append(mark);
      }
      previousNodes = nodes.map(({ id, x, y, width, height, type }) => ({ id, x, y, width, height, type }));
      previousLayout = { x: bounds.x, y: bounds.y, worldWidth: bounds.width, worldHeight: bounds.height, width, height };
    }
    // The frame stays inside the map; a side that runs past it is drawn dashed.
    const box = layout.toMini(view), inset = 1;
    const x0 = Math.max(inset, box.x), y0 = Math.max(inset, box.y);
    const x1 = Math.min(width - inset, box.x + box.width), y1 = Math.min(height - inset, box.y + box.height);
    setRect(frame, { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) });
    frame.setAttribute("class", "fc-minimap-viewport" + (x0 > box.x || y0 > box.y || x1 < box.x + box.width || y1 < box.y + box.height ? " is-clipped" : ""));
  }

  function localPoint(event: PointerEvent, layout: MiniMetrics): Point {
    const { box, width, height } = layout;
    return {
      x: (event.clientX - box.left) * width / (box.width || width),
      y: (event.clientY - box.top) * height / (box.height || height)
    };
  }

  function navigate(point: Point, bounds: Rect) {
    const center = clampCenter(point.x, point.y, bounds, getView());
    setCenter(center.x, center.y);
    update();
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    event.stopPropagation();
    event.preventDefault();
    svg.focus();
    const view = getView();
    const size = metrics();
    const layout = minimapMapping(getNodes(), view, size.width, size.height);
    const local = localPoint(event, size);
    const start = layout.toWorld(local.x, local.y);
    const inFrame = contains(view, start.x, start.y);
    drag = {
      id: event.pointerId,
      size,
      layout,
      offset: inFrame
        ? { x: view.x + view.width / 2 - start.x, y: view.y + view.height / 2 - start.y }
        : { x: 0, y: 0 }
    };
    svg.setPointerCapture?.(event.pointerId);
    if (!inFrame) navigate(start, layout.content);
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerId !== drag?.id) return;
    event.stopPropagation();
    const local = localPoint(event, drag.size);
    const world = drag.layout.toWorld(local.x, local.y);
    navigate({ x: world.x + drag.offset.x, y: world.y + drag.offset.y }, drag.layout.content);
  }

  function onPointerEnd(event: PointerEvent) {
    if (event.pointerId !== drag?.id) return;
    event.stopPropagation();
    drag = undefined;
    if (svg.hasPointerCapture?.(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    update();
  }

  function onKeyDown(event: KeyboardEvent) {
    const movement: [number, number] | undefined = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string,[number,number]|undefined>)[event.key];
    if (!movement) return;
    event.stopPropagation();
    event.preventDefault();
    const view = getView();
    navigate({
      x: view.x + view.width * (0.5 + movement[0] * 0.1),
      y: view.y + view.height * (0.5 + movement[1] * 0.1)
    }, boundsOf(getNodes()) ?? view);
  }

  svg.addEventListener("pointerdown", onPointerDown);
  svg.addEventListener("pointermove", onPointerMove);
  svg.addEventListener("pointerup", onPointerEnd);
  svg.addEventListener("pointercancel", onPointerEnd);
  svg.addEventListener("lostpointercapture", onPointerEnd);
  svg.addEventListener("keydown", onKeyDown);
  const ResizeObserverClass = doc.defaultView?.ResizeObserver;
  const resize = ResizeObserverClass ? new ResizeObserverClass(update) : null;
  resize?.observe(svg);
  update();
  return {
    update,
    destroy() {
      if (drag && svg.hasPointerCapture?.(drag.id)) svg.releasePointerCapture(drag.id);
      drag = undefined;
      resize?.disconnect();
      svg.remove();
    }
  };
}

export { clampCenter, minimapMapping, mountMinimap };
