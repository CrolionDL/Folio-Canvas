import { t } from "../i18n/index.ts";
import { string } from "../core/values.ts";
import { button, control, element } from "./buttons.ts";

export type SetColor = (value: string, variant?: string) => boolean | void;
type ColorOptions = { hideLegend?: boolean, empty?: string, customLabel?: string, defaultColor?: string };
// Name, then fill, edge and ink in the light mode.
const LIGHT = () => [
  [t("color.white"), '#FFFFFF', '#D6D9DF', '#4B505A'], [t("color.gray"), '#F2F3F5', '#C4C8D0', '#4B505A'],
  [t("color.mistBlue"), '#E9F0F7', '#AFC4D8', '#35566F'], [t("color.sageGreen"), '#ECF3EE', '#B0C9B8', '#3F5F4A'],
  [t("color.grayViolet"), '#F1EEF7', '#C2B7D6', '#574A78'], [t("color.warmSand"), '#F8F2E9', '#D8C5AB', '#6B563B'],
];
type Shade = { fill: string, accent: string, ink: string };
/** The dark-mode fill, edge and ink of the soft numbered colours 1–6, in LIGHT's order. */
const LIGHT_NIGHT: Shade[] = [
  ['#26282C', '#4A4D55', '#E9EBED'], ['#303339', '#515760', '#CBD2DE'], ['#293646', '#455E78', '#B4D3F1'],
  ['#293A32', '#465F52', '#B8DDC2'], ['#353144', '#5B5270', '#D3C4EF'], ['#3E3828', '#6B5F3D', '#EBD495'],
].map(([fill, accent, ink]) => ({ fill, accent, ink }));
const CLASSIC = () => [[t("color.red"), '#E95854'], [t("color.orange"), '#E69035'], [t("color.yellow"), '#D3AD28'],
  [t("color.green"), '#45A66A'], [t("color.teal"), '#36A9AE'], [t("color.violet"), '#9866D9']];
const GRAPHITE = '#595959';
const GRAPHITE_NIGHT: Shade = { fill: '#2E2E2E', accent: '#8A8A8A', ink: '#D0D0D0' };
/** Classic colour `n` (1–6) as the scheme paints it: the official value unless the board follows the theme. */
const classicColor = (n: number) => `var(--folio-classic-${n}, ${CLASSIC()[n - 1][1]})`;
const NEUTRALS = () => [[t("color.white"), '#FFFFFF'], [t("color.black"), '#000000']];

function paletteOptions(colors: string[][], variant: string) {
  return colors.map(([name, color]) => [color, variant ? `${variant} ${name}` : name, color]);
}

function colorField(parent: HTMLElement, title: string, current: { value: string, variant?: string }, groups: [string, string[][]][], change: SetColor, { hideLegend, customLabel = t("color.customFor", { title }), defaultColor }: ColorOptions = {}) {
  const field = element(parent, 'fieldset', 'folio-card-palette');
  if (hideLegend) field.setAttribute('aria-label', title);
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
  element(customRow, 'span', null, t("color.customColor"));
  const custom = control(element(customRow, 'input', 'folio-card-custom-color'));
  custom.type = 'color';
  custom.setAttribute('aria-label', customLabel);
  if (defaultColor) custom.value = defaultColor;
  custom.addEventListener('change', () => {
    if (change(custom.value) !== false) markSelection(custom.value);
  });
  markSelection(current.value, current.variant);
}

function surfaceColors(parent: HTMLElement, title: string, current: string | null | undefined, change: SetColor, { empty = t("color.defaultColor"), ...options }: ColorOptions = {}) {
  colorField(parent, title, { value: current || '' }, [
    ['', [['', empty]]],
    [t("color.lightColors"), paletteOptions(LIGHT(), t("color.lightColors"))],
    [t("color.classic"), paletteOptions([...CLASSIC(), ...NEUTRALS()], t("color.classic"))],
  ], change, options);
}

export { LIGHT, LIGHT_NIGHT, CLASSIC, classicColor, GRAPHITE, GRAPHITE_NIGHT, NEUTRALS, paletteOptions, colorField, surfaceColors };
export type { Shade };
