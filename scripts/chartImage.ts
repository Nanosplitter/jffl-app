/**
 * Draws one archive chart to a PNG for Discord. ECharts renders SVG without a browser,
 * and sharp turns that into an image Discord can show inline.
 */
import * as echarts from 'echarts';
import sharp from 'sharp';
import { DARK_THEME, type Theme } from '../src/history/chartKit.ts';

const WIDTH = 1100;

function shiftTop(value: unknown, by: number, fallback: number) {
  return (typeof value === 'number' ? value : fallback) + by;
}

/** Puts the chart title into the image and drops the zoom slider, which cannot be used in a picture. */
export function presentOption(option: Record<string, unknown>, title: string, subtitle: string | undefined, theme: Theme = DARK_THEME) {
  const band = subtitle ? 64 : 46;
  const grid = option.grid && typeof option.grid === 'object' && !Array.isArray(option.grid)
    ? { ...(option.grid as Record<string, unknown>) }
    : {};
  grid.top = shiftTop(grid.top, band, 20);
  if (grid.bottom === 56) grid.bottom = 16;
  const legend = option.legend && typeof option.legend === 'object' && !Array.isArray(option.legend)
    ? { ...(option.legend as Record<string, unknown>), top: shiftTop((option.legend as { top?: unknown }).top, band, 0) }
    : option.legend;
  const dataZoom = Array.isArray(option.dataZoom)
    ? option.dataZoom.filter(item => !item || typeof item !== 'object' || (item as { type?: string }).type !== 'slider')
    : option.dataZoom;
  return {
    ...option,
    backgroundColor: theme.surface,
    animation: false,
    title: {
      text: title,
      subtext: subtitle || undefined,
      left: 8,
      top: 6,
      textStyle: { color: theme.text, fontSize: 20, fontWeight: 600 },
      subtextStyle: { color: theme.muted, fontSize: 14 },
    },
    grid,
    legend,
    dataZoom,
  };
}

export async function renderChartPng(option: Record<string, unknown>, title: string, subtitle: string | undefined, height: number): Promise<Buffer> {
  const plotHeight = Math.max(420, Math.min(1200, Math.round(height))) + (subtitle ? 64 : 46);
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: WIDTH, height: plotHeight });
  try {
    chart.setOption(presentOption(option, title, subtitle));
    const svg = chart.renderToSVGString();
    return await sharp(Buffer.from(svg)).png().toBuffer();
  } finally {
    chart.dispose();
  }
}
