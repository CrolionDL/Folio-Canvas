import { string } from "../core/values.ts";
import { button, control, element } from "./buttons.ts";

export type SetColor = (value: string, variant?: string) => boolean | void;
type ColorOptions = { empty?: string, customLabel?: string, defaultColor?: string };
const LIGHT = [
  ['白', '#FFFFFF', '#D6D9DF', '#4B505A'], ['灰', '#F2F3F5', '#C4C8D0', '#4B505A'],
  ['雾蓝', '#E9F0F7', '#AFC4D8', '#35566F'], ['鼠尾草绿', '#ECF3EE', '#B0C9B8', '#3F5F4A'],
  ['灰紫', '#F1EEF7', '#C2B7D6', '#574A78'], ['暖沙', '#F8F2E9', '#D8C5AB', '#6B563B'],
];
const CLASSIC = [['红', '#E95854'], ['橙', '#E69035'], ['黄', '#D3AD28'],
  ['绿', '#45A66A'], ['青', '#36A9AE'], ['紫', '#9866D9']];
const GRAPHITE = '#595959';
const NEUTRALS = [['白', '#FFFFFF'], ['黑', '#000000']];

function paletteOptions(colors: string[][], variant: string) {
  return colors.map(([name, color]) => [color, variant ? `${variant} ${name}` : name, color]);
}

function colorField(parent: HTMLElement, title: string, current: { value: string, variant?: string }, groups: [string, string[][]][], change: SetColor, { customLabel = `${title}自定义颜色`, defaultColor }: ColorOptions = {}) {
  const field = element(parent, 'fieldset', 'folio-card-palette');
  if (title === '卡片颜色') field.setAttribute('aria-label', title);
  else element(field, 'legend', 'folio-popover-label', title);
  const buttons: { el: HTMLElement, value: string, variant?: string }[] = [];
  const normalized = (value: string) => string(value).toLowerCase();
  function markSelection(value: string, variant?: string) {
    for (const swatch of buttons) {
      swatch.el.setAttribute('aria-pressed',
        String(normalized(swatch.value) === normalized(value) && (!swatch.variant || swatch.variant === variant)));
    }
    if (/^#[0-9a-f]{6}$/i.test(value)) custom.value = value;
  }
  for (const [name, options] of groups) {
    if (name) element(field, 'div', 'folio-palette-caption', name);
    const colors = element(field, 'div', 'folio-card-colors');
    for (const [value, label, appearance, variant] of options) {
      const el = button(colors, appearance ? '' : label, () => {
        if (change(value, variant) !== false) markSelection(value, variant);
      }, 'folio-card-color', label);
      if (appearance) {
        el.style.backgroundColor = appearance;
        el.dataset.hasColor = 'true';
      }
      buttons.push({ el, value, variant });
    }
  }
  const customRow = element(field, 'label', 'folio-card-custom-field');
  element(customRow, 'span', null, '自定义颜色');
  const custom = control(element(customRow, 'input', 'folio-card-custom-color'));
  custom.type = 'color';
  custom.setAttribute('aria-label', customLabel);
  if (defaultColor) custom.value = defaultColor;
  custom.addEventListener('change', () => {
    if (change(custom.value) !== false) markSelection(custom.value);
  });
  markSelection(current.value, current.variant);
}

function surfaceColors(parent: HTMLElement, title: string, current: string | null | undefined, change: SetColor, { empty = '默认颜色', ...options }: ColorOptions = {}) {
  colorField(parent, title, { value: current || '' }, [
    ['', [['', empty]]],
    ['浅色', paletteOptions(LIGHT, '浅色')],
    ['经典', paletteOptions([...CLASSIC, ...NEUTRALS], '经典')],
  ], change, options);
}

export { LIGHT, CLASSIC, GRAPHITE, NEUTRALS, paletteOptions, colorField, surfaceColors };
