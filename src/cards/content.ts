import { t } from "../i18n/index.ts";
import { string } from "../core/values.ts";
import { isVaultFile } from "../media/attachments.ts";
import { cropOf, flipOf, flipTransform, viewBox } from "../media/crop.ts";
import type { CanvasNode } from "../types/canvas.ts";
import type { CardContext } from "../types/card.ts";
import { button, control, element } from "../ui/buttons.ts";
import { IMAGE_EXTENSIONS, LABELS, VIDEO_EXTENSIONS, isImagePath, safeUrl, type CardMedia } from "./appearance.ts";

/**
 * Markdown folds any run of blank lines into one break between blocks. In a card, a run of several
 * blank lines between two blocks keeps its height: past the first, each blank line is drawn as an
 * empty line (marked, so blocks still line up with the source). Blank lines in fenced code, and those before the first or after the last block,
 * are left as they are.
 */
function keepBlankLines(source: string) {
  const out: string[] = [];
  let fence = '', blanks = 0, started = false;
  for (const line of source.split('\n')) {
    if (fence) {
      out.push(line);
      if (line.trim().startsWith(fence) && !line.trim().slice(fence.length).replace(/[`~]/g, '').trim()) fence = '';
      continue;
    }
    if (!line.trim()) { blanks++; continue; }
    if (blanks) {
      const empty = Array.from({ length: blanks }, () => '');
      out.push(...(started && blanks > 1 ? ['', ...empty.slice(1).map(() => '<br class="folio-blank-line">'), ''] : empty));
    }
    blanks = 0;
    started = true;
    fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
    out.push(line);
  }
  return out.join('\n');
}

// A newly inserted note can request one measurement. Opening an existing card never registers one.
const noteMeasurements = new WeakMap<HTMLElement, (height: number) => void>();
export function measureNewNote(host: HTMLElement, apply: (height: number) => void) {
  const preview = host.querySelector<HTMLElement>(".folio-file-markdown[data-source-path]");
  if (preview) noteMeasurements.set(preview, apply);
}

/**
 * A selected card scrolls its Markdown when it runs past the card. Its scrollbar must not take room
 * from the text then: diagrams sized to their box (Mermaid) would lay out again on every selection.
 * So text that runs past the card keeps the scrollbar's gutter whether selected or not.
 */
const overflowWatchers = new WeakMap<Window, ResizeObserver>();
const overflowQueue: Set<HTMLElement> = new Set();
let overflowTimer = 0;
function markOverflow(host: HTMLElement, over: boolean) {
  if (over === (host.dataset.overflow === 'true')) return;
  if (over) host.dataset.overflow = 'true';
  else delete host.dataset.overflow;
}
const overflows = (host: HTMLElement) => host.scrollHeight > host.clientHeight + 1;
/** Cards rendered together are measured together: every read first, then the writes, one layout. */
function flushOverflow() {
  overflowTimer = 0;
  const hosts = [...overflowQueue].filter(host => host.isConnected);
  overflowQueue.clear();
  const states = hosts.map(host => overflows(host));
  hosts.forEach((host, i) => markOverflow(host, states[i]));
}
function watchOverflow(host: HTMLElement, child: HTMLElement) {
  const win = host.ownerDocument.defaultView;
  if (!win) return;
  overflowQueue.add(host);
  if (!overflowTimer) overflowTimer = win.setTimeout(flushOverflow, 0);
  if (!win.ResizeObserver) return;
  let watcher = overflowWatchers.get(win);
  if (!watcher) {
    watcher = new win.ResizeObserver((entries) => {
      for (const entry of entries) {
        const target = entry.target as HTMLElement;
        const box = target.classList.contains('folio-card-rendered') ? target.parentElement : target;
        if (box?.isConnected) markOverflow(box, overflows(box));
      }
    });
    overflowWatchers.set(win, watcher);
  }
  watcher.observe(host);
  watcher.observe(child);
}

function markdown(host: HTMLElement, source: string, ctx: CardContext, path: string = ctx.file?.path || '', inline: boolean = false) {
  host.textContent = source;
  if (!ctx.markdown || !source) return;
  if (!inline) source = keepBlankLines(source);
  // Render into a detached child so a rejected render can never leave a half-rendered card.
  const child = host.ownerDocument.createElement('div');
  child.className = 'folio-card-rendered markdown-rendered';
  try {
    Promise.resolve(ctx.markdown(source, child, path, { inline })).then(() => {
      if (!host.isConnected || !child.childNodes.length) return;
      host.replaceChildren(child);
      if (!inline) watchOverflow(host, child);
      const measure = noteMeasurements.get(host);
      if (measure) {
        noteMeasurements.delete(host);
        if (child.offsetHeight) measure(Math.min(1800,Math.max(60, child.offsetHeight + host.offsetTop + 14)));
      }
      if (host.classList.contains('folio-card-markdown') && child.querySelector('.callout'))
        host.closest('.folio-card')?.classList.add('folio-has-callout');
    }).catch(() => {});
  } catch {
    // Plain text remains available if the Markdown renderer rejects a source.
  }
}

function navigateFile(ctx: CardContext, file: string, subpath: string, newPane: boolean, sourcePath: string = ctx.file?.path || '') {
  Promise.resolve(ctx.app?.workspace?.openLinkText?.(`${file}${subpath}`, sourcePath, newPane)).catch(() => {});
}

function renderFile(body: HTMLElement, node: CanvasNode, ctx: CardContext) {
  const path = string(node.file);
  const subpath = string(node.subpath);
  const resource = ctx.app?.vault?.getAbstractFileByPath?.(path);
  const file = ctx.sampleFile ?? (isVaultFile(resource) ? resource : null);
  const name = file?.name || path.split('/').at(-1) || t("widget.file");
  const bare = file && isImagePath(file.name) && node.folio?.showName === false;
  if (bare && body.parentElement) body.parentElement.dataset.image = 'bare';
  const media: CardMedia = {};
  const kindOfPath = (path.split('.').at(-1) || '').toLowerCase();
  const visual = IMAGE_EXTENSIONS.includes(kindOfPath) || VIDEO_EXTENSIONS.includes(kindOfPath);
  if (visual) media.link = renderMediaLink(body, node, ctx) ?? undefined;
  const note = kindOfPath === 'md';
  const bodyOnly = note && node.folio?.noteView === 'body';
  if (path && !bare) button(body, bodyOnly ? '↗' : name, (event) => navigateFile(ctx, path, subpath, node.folio?.newTab === true || event.metaKey || event.ctrlKey), bodyOnly ? 'folio-file-open fc-note-open' : 'folio-file-open', t("widget.open", { name }));
  if (!file) {
    element(body, 'div', 'folio-card-muted', path ? t("widget.missing", { path }) : t("widget.noFileSpecified"));
    return media;
  }
  const vault = ctx.app?.vault;
  if (node.folio?.fileOnly === true || (note && node.folio?.noteView === 'title')) return media;
  if (!vault && !ctx.sampleFile) return media;
  const extension = file.extension.toLowerCase();
  const embed = !/[\]\r\n]/.test(path + subpath) ? `![[${path}${subpath}]]` : '';
  const buildPreview = <K extends "video" | "audio" | "img">(tag: K, className: string) => {
    const preview = element(body, tag, className);
    if (ctx.sampleFile) {
      if (tag === 'img') preview.src = ctx.sampleFile.content;
    } else if (isVaultFile(resource)) preview.src = vault?.getResourcePath?.(resource) || '';
    return preview;
  };
  if (IMAGE_EXTENSIONS.includes(extension)) {
    const image = buildPreview('img', 'folio-file-preview');
    image.alt = name;
    image.draggable = false;
    image.loading = 'lazy';
    // A crop and a flip only change what the card shows (folio.crop, folio.flipH, folio.flipV).
    const box = viewBox(cropOf(node));
    if (box) image.style.setProperty('object-view-box', box);
    const flip = flipTransform(flipOf(node));
    if (flip) image.style.transform = flip;
    media.image = image;
    media.gif = extension === 'gif';
    // The frame-by-frame player reads the bytes through the vault rather than fetching the resource URL.
    if (media.gif && vault?.readBinary && isVaultFile(resource)) media.read = () => vault.readBinary(resource);
    // A magnifier at the picture's bottom-right corner (on hover) opens the picture viewer.
    if (ctx.viewImage) {
      const zoom = button(body, '', () => ctx.viewImage?.({ src: image.currentSrc || image.src, alt: name }), 'folio-media-zoom', t("widget.zoomIn"));
      ctx.icon?.(zoom, 'maximize-2');
      body.classList.add('has-media-zoom');
      media.zoom = zoom;
    }
  } else if (['mp4', 'webm', 'mov', 'mp3', 'wav', 'm4a', 'ogg', 'flac'].includes(extension)) {
    const player = control(buildPreview(VIDEO_EXTENSIONS.includes(extension) ? 'video' : 'audio', 'folio-file-preview'));
    player.controls = true;
    player.preload = 'metadata';
    const flip = VIDEO_EXTENSIONS.includes(extension) ? flipTransform(flipOf(node)) : '';
    if (flip) player.style.transform = flip;
    if ('videoWidth' in player) media.video = player;
  } else if (extension === 'md') {
    const preview = element(body, 'div', 'folio-file-markdown');
    preview.dataset.sourcePath = path;
    // Obsidian resolves heading and block subpaths through embeds. An ordinary file preview reuses its Markdown renderer.
    if (node.folio?.noteView === 'body') preview.classList.add('fc-note-body-only');
    if (ctx.sampleFile) markdown(preview, ctx.sampleFile.content, ctx);
    else if (subpath && ctx.markdown && embed) {
      markdown(preview, embed, ctx);
    } else if (vault?.cachedRead && isVaultFile(resource)) {
      Promise.resolve(vault.cachedRead(resource)).then((value) => {
        if (preview.isConnected) markdown(preview, value, ctx, path);
      }).catch(() => {
        if (preview.isConnected) preview.textContent = t("widget.previewUnavailableForThisNote");
      });
    }
  } else if (['pdf', 'base'].includes(extension) && ctx.markdown && embed) {
    markdown(element(body, 'div', 'folio-file-markdown'), embed, ctx);
  } else {
    element(body, 'div', 'folio-card-muted', path);
  }
  if (media.image || media.video) {
    // The description sits under the picture, as part of the card.
    const desc = element(body, 'div', 'folio-media-desc');
    const text = string(node.folio?.caption);
    if (text) markdown(desc, text, ctx);
    else if (node.folio?.captionArea === true) element(desc,'span','folio-card-muted',t("card.addCaption"));
    else desc.hidden = true;
    media.desc = desc;
    if ((text || media.link || node.folio?.captionArea === true) && body.parentElement) body.parentElement.dataset.mediaExtras = 'true';
  }
  return media;
}

/** A tab-like strip above a picture with its link (folio.link). */
function renderMediaLink(body: HTMLElement, node: CanvasNode, ctx: CardContext) {
  const url = safeUrl(string(node.folio?.link));
  if (!url) return null;
  const bar = element(body, 'a', 'folio-media-link');
  bar.href = url.href;
  bar.target = '_blank';
  bar.rel = 'noopener noreferrer';
  bar.title = url.href;
  bar.draggable = false;
  ctx.icon?.(bar, 'globe');
  const label = `${url.host}${url.pathname === '/' ? '' : url.pathname}${url.search}`.replace(/^www\./, '');
  element(bar, 'span', 'folio-media-link-text', label);
  // The first press selects the card; a press on a selected card follows the link.
  let armed = false;
  bar.addEventListener('pointerdown', () => { armed = Boolean(ctx.selected); });
  bar.addEventListener('click', (event) => {
    if (!armed) event.preventDefault();
    armed = false;
  });
  bar.addEventListener('dblclick', (event) => event.stopPropagation());
  return bar;
}

function renderLink(body: HTMLElement, node: CanvasNode) {
  const raw = string(node.url);
  const url = safeUrl(raw);
  if (!url) {
    element(body, 'div', 'folio-card-muted', raw || t("widget.noLinkSpecified"));
    return;
  }
  const domain = node.folio?.showDomain !== false;
  const title = node.folio?.showTitle !== false && (domain || !!string(node.title));
  const address = `${url.pathname}${url.search}${url.hash}`;
  const display = node.folio?.address === 'full' ? url.href : node.folio?.address === 'none' || address === '/' ? '' : address;
  if (domain && (title || display)) element(body, 'div', 'folio-link-domain', url.hostname);
  const link = control(element(body, 'a', 'folio-link-title',
    string(node.title) || url.hostname));
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  if (!title) link.textContent = display || (domain ? url.hostname : url.href);
  else if (display) element(body, 'div', 'folio-card-muted folio-link-path', display);
  const description = string(node.description);
  if (description) element(body, 'p', 'folio-link-description', description);
}

function renderGroup(card: HTMLElement, body: HTMLElement, node: CanvasNode, ctx: CardContext, kind: string) {
  const title = element(body, 'div', 'folio-group-title');
  const label = string(node.label) || (ctx.selected ? LABELS()[kind] : '');
  element(title, 'span', 'folio-group-label', label);
  title.classList.toggle('is-unlabelled', !label);
  if (node.background) {
    const resource = ctx.app?.vault?.getAbstractFileByPath?.(node.background);
    const path = isVaultFile(resource) && ctx.app?.vault?.getResourcePath?.(resource);
    if (path) {
      card.style.backgroundImage = `url(${JSON.stringify(path)})`;
      card.style.backgroundSize = node.backgroundStyle === 'cover' ? 'cover' : node.backgroundStyle === 'repeat' ? 'auto' : 'contain';
      card.style.backgroundRepeat = node.backgroundStyle === 'repeat' ? 'repeat' : 'no-repeat';
    }
  }
  return title;
}

function renderText(body: HTMLElement, node: CanvasNode, ctx: CardContext, kind: string) {
  const source = string(node.text);
  if (kind !== 'text' || node.folio?.markdown === true) {
    body.classList.add('folio-card-markdown');
    markdown(body, source, ctx);
  } else {
    body.textContent = source;
  }
  if (!source) body.dataset.placeholder = t("widget.doubleClickToEdit");
  return body;
}

export { keepBlankLines, markdown, navigateFile, renderFile, renderGroup, renderLink, renderText };
