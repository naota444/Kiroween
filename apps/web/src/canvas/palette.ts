import type { Rgb } from './png/types.js';

/** Pen stroke colours (8 colours, excluding white). The order is the order shown in the UI */
export const PEN_COLORS = [
  'black',
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
] as const;
export type PenColor = (typeof PEN_COLORS)[number];

/** Stroke widths in pixels: [thin, thick, extra thick] */
export const WIDTHS = [4, 10, 20] as const;
export type PenWidth = (typeof WIDTHS)[number];

/** Palette index of a pen colour (index 0 of PALETTE is white, so pen colours start at 1) */
export const penPaletteIndex = (penIndex: number): number => penIndex + 1;

/** White background colour */
export const WHITE: Rgb = [255, 255, 255];

/**
 * RGB value of each pen colour.
 * "gray" is a light, slightly bluish gray on purpose:
 * - slightly bluish: a neutral gray would sit exactly on the line between black and
 *   white, and the soft edge of a black stroke would be mistaken for gray;
 * - light: dark mixes such as the edge of a black stroke next to a red fill are
 *   nearer to black or red than to a mid-dark gray, so a boundary between two
 *   colours does not turn gray when the drawing is reduced to the palette.
 */
export const PEN_COLOR_RGB: Record<PenColor, Rgb> = {
  black: [0, 0, 0],
  gray: [148, 163, 184],
  red: [239, 68, 68],
  orange: [249, 115, 22],
  yellow: [250, 204, 21],
  green: [34, 197, 94],
  blue: [59, 130, 246],
  purple: [168, 85, 247],
};

const toCss = ([r, g, b]: Rgb): string => `rgb(${r},${g},${b})`;

/** CSS colour values for each pen colour */
export const PEN_COLOR_CSS: Record<PenColor, string> = {
  black: toCss(PEN_COLOR_RGB.black),
  gray: toCss(PEN_COLOR_RGB.gray),
  red: toCss(PEN_COLOR_RGB.red),
  orange: toCss(PEN_COLOR_RGB.orange),
  yellow: toCss(PEN_COLOR_RGB.yellow),
  green: toCss(PEN_COLOR_RGB.green),
  blue: toCss(PEN_COLOR_RGB.blue),
  purple: toCss(PEN_COLOR_RGB.purple),
};

/**
 * Palette used for PNG encoding.
 * Index 0 = white (background / eraser), 1..8 = pen colours in PEN_COLORS order.
 * 9 colours, so the PNG uses a 4-bit depth.
 */
export const PALETTE: readonly Rgb[] = [WHITE, ...PEN_COLORS.map((name) => PEN_COLOR_RGB[name])];
