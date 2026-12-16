import { el as element } from "./elements.ts";

function control<T extends HTMLElement>(el: T) {
  el.dataset.canvasControl = 'true';
  el.addEventListener('pointerdown', (event) => event.stopPropagation());
  el.addEventListener('dblclick', (event) => event.stopPropagation());
  el.addEventListener('keydown', (event) => {
    if (['Enter', ' '].includes(event.key)) event.stopPropagation();
  });
  return el;
}

function button(parent: HTMLElement, label: string, action: (event: MouseEvent) => void, className?: string | null, title?: string) {
  const el = control(element(parent, 'button', className, label));
  el.type = 'button';
  if (title) el.setAttribute('aria-label', title); // Obsidian shows it as the tooltip; a title would add a second
  el.addEventListener('click', (event) => {
    event.stopPropagation();
    action(event);
  });
  return el;
}

export { button, control, element };
