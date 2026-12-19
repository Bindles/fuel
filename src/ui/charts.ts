/** Crisp canvas charts, sized to the device pixel ratio. No chart library. */

type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

const draws = new WeakMap<HTMLCanvasElement, Draw>();
const tracked = new Set<HTMLCanvasElement>();
let observer: ResizeObserver | null = null;

function ensureObserver(): ResizeObserver | null {
  if (!observer && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const canvas = entry.target as HTMLCanvasElement;
        const draw = draws.get(canvas);
        if (draw) paint(canvas, draw);
      }
    });
  }
  return observer;
}

function paint(canvas: HTMLCanvasElement, draw: Draw): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 2) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(rect.width);
  const height = Math.round(rect.height);
  if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
    canvas.width = width * dpr;
    canvas.height = height * dpr;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  draw(ctx, width, height);
}

export function chart(canvas: HTMLCanvasElement, draw: Draw): void {
  draws.set(canvas, draw);
  tracked.add(canvas);
  ensureObserver()?.observe(canvas);
  requestAnimationFrame(() => paint(canvas, draw));
}

/** Stop observing one canvas that is about to be replaced or removed. */
export function releaseChart(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  if (observer) observer.unobserve(canvas);
  tracked.delete(canvas);
  draws.delete(canvas);
}

/** Drop observations for canvases that a view render is about to replace. */
export function releaseCharts(): void {
  for (const canvas of tracked) releaseChart(canvas);
}

const LIME = '#c6f24e';
const AMBER = '#ffb648';
const TRACK = '#232a2e';
const MUTED = '#6f787f';
const TEXT = '#939ba3';
const FONT = '10px ui-sans-serif, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Read the live palette so the canvas follows the light theme too. */
function palette() {
  const root = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string =>
    root.getPropertyValue(name).trim() || fallback;
  const light =
    document.documentElement.getAttribute('data-theme') === 'light' ||
    (!document.documentElement.hasAttribute('data-theme') &&
      window.matchMedia('(prefers-color-scheme: light)').matches);
  return {
    lime: read('--lime', LIME),
    amber: read('--amber', AMBER),
    track: read('--line', TRACK),
    muted: read('--dim', MUTED),
    text: read('--muted', TEXT),
    dotBg: read('--surface', '#0b0d0f'),
    grid: light ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.055)',
    rule: light ? 'rgba(0,0,0,0.42)' : 'rgba(244,246,248,0.5)',
  };
}

/** #rrggbb → rgba() for a canvas gradient. */
function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return `rgba(198,242,78,${alpha})`;
  const value = parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

function chartNumber(value: number): string {
  const rounded = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function roundTop(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, [radius, radius, 0, 0]);
  } else {
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  }
  ctx.fill();
}

export interface EnergyPoint {
  value: number;
  logged: boolean;
}

export function energyChart(canvas: HTMLCanvasElement, points: EnergyPoint[], target: number): void {
  chart(canvas, (ctx, width, height) => {
    const colors = palette();
    const top = 20;
    const bottom = height - 4;
    const max = Math.max(target * 1.25, ...points.map((p) => p.value), 1);
    const usable = bottom - top;
    const tallest = (v: number) => Math.max(1, (v / max) * usable);

    // grid
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const y = Math.round(top + (usable / 2) * i) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const n = points.length;
    const gap = n > 20 ? 2 : n > 10 ? 4 : 7;
    const barWidth = Math.max(2, (width - gap * (n - 1)) / n);

    points.forEach((point, index) => {
      const x = index * (barWidth + gap);
      if (!point.logged) {
        ctx.fillStyle = colors.track;
        ctx.globalAlpha = 0.55;
        roundTop(ctx, x, bottom - 2, barWidth, 2, 1);
        ctx.globalAlpha = 1;
        return;
      }
      const h = tallest(point.value);
      ctx.fillStyle = point.value > target * 1.1 ? colors.amber : colors.lime;
      ctx.globalAlpha = index === n - 1 ? 1 : 0.82;
      roundTop(ctx, x, bottom - h, barWidth, h, Math.min(3, barWidth / 2));
      ctx.globalAlpha = 1;
    });

    // target line
    const targetY = Math.round(bottom - tallest(target)) + 0.5;
    ctx.strokeStyle = colors.rule;
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, targetY);
    ctx.lineTo(width, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = FONT;
    ctx.fillStyle = colors.text;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${Math.round(target)} target`, width, targetY - 4);
  });
}

export interface NutrientChartPoint {
  value?: number;
  logged: boolean;
}

/** One nutrient over time, with gaps for missing days and a target or limit line. */
export function nutrientTrendChart(
  canvas: HTMLCanvasElement,
  points: NutrientChartPoint[],
  target: number,
  direction: 'goal' | 'limit',
  unit: string
): void {
  chart(canvas, (ctx, width, height) => {
    if (!points.length) return;
    const colors = palette();
    const top = 20;
    const bottom = height - 6;
    const usable = bottom - top;
    const values = points
      .map((point) => point.value)
      .filter((value): value is number => typeof value === 'number');
    const max = Math.max(target > 0 ? target * 1.25 : 0, ...values, 1);
    const px = (index: number) =>
      points.length <= 1 ? width / 2 : 3 + (index / (points.length - 1)) * (width - 6);
    const py = (value: number) => bottom - (Math.max(0, Math.min(max, value)) / max) * usable;
    const high = (value: number): boolean =>
      target > 0 && (direction === 'limit' ? value > target : value > target * 1.2);

    // grid
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const y = Math.round(top + (usable / 2) * i) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // line segments only join adjacent days. A missing day creates a gap.
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let index = 1; index < points.length; index++) {
      const previous = points[index - 1].value;
      const current = points[index].value;
      if (previous === undefined || current === undefined) continue;
      ctx.strokeStyle = high(previous) && high(current) ? colors.amber : colors.lime;
      ctx.beginPath();
      ctx.moveTo(px(index - 1), py(previous));
      ctx.lineTo(px(index), py(current));
      ctx.stroke();
    }

    // points
    const radius = points.length > 60 ? 1.6 : 2.2;
    for (let index = 0; index < points.length; index++) {
      const value = points[index].value;
      if (value === undefined) continue;
      ctx.fillStyle = high(value) ? colors.amber : colors.lime;
      ctx.beginPath();
      ctx.arc(px(index), py(value), radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // target or upper-limit line
    if (target > 0) {
      const targetY = Math.round(py(target)) + 0.5;
      ctx.strokeStyle = colors.rule;
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, targetY);
      ctx.lineTo(width, targetY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Axis labels sit in the top margin so a data point can never cover them.
    ctx.font = FONT;
    ctx.textBaseline = 'top';
    ctx.fillStyle = colors.muted;
    ctx.textAlign = 'left';
    ctx.fillText(chartNumber(max), 0, 0);
    if (target > 0) {
      ctx.fillStyle = colors.text;
      ctx.textAlign = 'right';
      const label = `${chartNumber(target)}${unit ? ` ${unit}` : ''} ${
        direction === 'limit' ? 'limit' : 'target'
      }`;
      ctx.fillText(label, width, 0);
    }
  });
}

export interface WeightPoint {
  x: number;
  y: number;
}

export function weightChart(
  canvas: HTMLCanvasElement,
  points: WeightPoint[],
  options?: { goal?: number; unit?: string }
): void {
  chart(canvas, (ctx, width, height) => {
    if (!points.length) return;
    const colors = palette();
    const top = 14;
    const bottom = height - 14;
    const usable = bottom - top;
    const values = points.map((p) => p.y);
    const goal = options?.goal;
    const hasGoal = typeof goal === 'number' && Number.isFinite(goal);
    // A goal line joins the scale so it always sits inside the plotted range.
    const scale = hasGoal ? [...values, goal] : values;
    let min = Math.min(...scale);
    let max = Math.max(...scale);
    if (max - min < 0.6) {
      min -= 0.4;
      max += 0.4;
    }
    const pad = (max - min) * 0.18;
    min -= pad;
    max += pad;
    const innerW = width - 2;
    const px = (x: number) => 1 + (points.length === 1 ? innerW / 2 : x * innerW);
    const py = (v: number) => bottom - ((v - min) / (max - min)) * usable;

    // grid
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const y = Math.round(top + (usable / 2) * i) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const lastX = px(points[points.length - 1].x);
    const lastY = py(points[points.length - 1].y);

    // goal line: dashed, drawn under the series
    if (hasGoal && goal !== undefined) {
      const goalY = Math.round(py(goal)) + 0.5;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = colors.muted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, goalY);
      ctx.lineTo(width, goalY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // area
    const gradient = ctx.createLinearGradient(0, top, 0, bottom);
    gradient.addColorStop(0, withAlpha(colors.lime, 0.22));
    gradient.addColorStop(1, withAlpha(colors.lime, 0));
    ctx.beginPath();
    ctx.moveTo(px(points[0].x), bottom);
    for (const point of points) ctx.lineTo(px(point.x), py(point.y));
    ctx.lineTo(lastX, bottom);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    // line
    ctx.beginPath();
    points.forEach((point, index) => {
      const x = px(point.x);
      const y = py(point.y);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = colors.lime;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();

    // dots
    if (points.length <= 40) {
      ctx.fillStyle = colors.lime;
      for (const point of points) {
        ctx.beginPath();
        ctx.arc(px(point.x), py(point.y), 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = colors.dotBg;
    ctx.fill();
    ctx.strokeStyle = colors.lime;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = colors.muted;
    ctx.font = FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(max.toFixed(1), 0, 0);
    ctx.textBaseline = 'bottom';
    ctx.fillText(min.toFixed(1), 0, height);
    if (hasGoal && goal !== undefined) {
      // Label the line on the right, above it unless it sits at the top edge.
      const goalY = py(goal);
      const above = goalY > top + 12;
      ctx.textAlign = 'right';
      ctx.textBaseline = above ? 'bottom' : 'top';
      ctx.fillText(
        `Goal ${goal.toFixed(1)}${options?.unit ? ` ${options.unit}` : ''}`,
        width,
        above ? goalY - 3 : goalY + 3
      );
    }
  });
}
