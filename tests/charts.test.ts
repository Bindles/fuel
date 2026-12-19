import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { nutrientTrendChart, releaseChart, releaseCharts, weightChart } from '../src/ui/charts';

let window: Window;

class FakeResizeObserver {
  static active = new Set<Element>();
  constructor(_callback: ResizeObserverCallback) {}
  observe(target: Element): void {
    FakeResizeObserver.active.add(target);
  }
  unobserve(target: Element): void {
    FakeResizeObserver.active.delete(target);
  }
  disconnect(): void {
    FakeResizeObserver.active.clear();
  }
}

interface Segment {
  from: [number, number];
  to: [number, number];
  style: string;
  dash: number[];
}

interface DrawnPoint {
  x: number;
  y: number;
  style: string;
}

interface DrawnLabel {
  text: string;
  x: number;
  y: number;
  align: string;
  baseline: string;
  style: string;
}

function fakeCanvas(width = 300, height = 156): {
  canvas: HTMLCanvasElement;
  segments: Segment[];
  points: DrawnPoint[];
  labels: DrawnLabel[];
} {
  const segments: Segment[] = [];
  const points: DrawnPoint[] = [];
  const labels: DrawnLabel[] = [];
  let path: Array<{ x: number; y: number }> = [];
  let dash: number[] = [];
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    setTransform() {},
    clearRect() {},
    beginPath() {
      path = [];
    },
    moveTo(x: number, y: number) {
      path.push({ x, y });
    },
    lineTo(x: number, y: number) {
      path.push({ x, y });
    },
    stroke() {
      const [from, to] = path;
      if (from && to) {
        segments.push({
          from: [from.x, from.y],
          to: [to.x, to.y],
          style: String(ctx.strokeStyle),
          dash: [...dash],
        });
      }
    },
    arc(x: number, y: number) {
      points.push({ x, y, style: String(ctx.fillStyle) });
    },
    fill() {},
    closePath() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    setLineDash(next: number[]) {
      dash = [...next];
    },
    fillText(text: string, x: number, y: number) {
      labels.push({
        text: String(text),
        x,
        y,
        align: String(ctx.textAlign),
        baseline: String(ctx.textBaseline),
        style: String(ctx.fillStyle),
      });
    },
  };
  const canvas = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({
      width,
      height,
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      toJSON() {},
    }),
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, segments, points, labels };
}

beforeEach(() => {
  window = new Window({ url: 'http://localhost/' });
  const runtime = globalThis as unknown as Record<string, unknown>;
  runtime.window = window;
  runtime.document = window.document;
  runtime.getComputedStyle = window.getComputedStyle.bind(window);
  runtime.requestAnimationFrame = (callback: (time: number) => void) => {
    callback(performance.now());
    return 1;
  };
  runtime.cancelAnimationFrame = () => {};
  runtime.ResizeObserver = FakeResizeObserver;
  FakeResizeObserver.active.clear();
});

afterEach(() => {
  releaseCharts();
  window.close();
});

describe('nutrient trend chart', () => {
  test('joins adjacent days, leaves gaps and marks points above target', () => {
    const chart = fakeCanvas();
    const points = Array.from({ length: 30 }, (_, index) => {
      if (index === 0 || index === 1 || index === 2) return { value: 100, logged: true };
      if (index === 4) return { value: 130, logged: true };
      return { value: undefined, logged: false };
    });

    nutrientTrendChart(chart.canvas, points, 100, 'goal', 'g');
    expect(FakeResizeObserver.active.has(chart.canvas)).toBe(true);

    const dataSegments = chart.segments.filter(
      (segment) => segment.dash.length === 0 && segment.from[0] > 0
    );
    expect(dataSegments.length).toBe(2);
    expect(dataSegments.every((segment) => segment.style === '#c6f24e')).toBe(true);
    expect(chart.points.map((point) => point.style)).toEqual([
      '#c6f24e',
      '#c6f24e',
      '#c6f24e',
      '#ffb648',
    ]);
    expect(
      chart.segments.some(
        (segment) =>
          segment.dash.join(',') === '3,4' &&
          segment.from[0] === 0 &&
          segment.to[0] === 300
      )
    ).toBe(true);

    releaseChart(chart.canvas);
    expect(FakeResizeObserver.active.has(chart.canvas)).toBe(false);
  });

  test('keeps the scale and target labels in the top margin', () => {
    const chart = fakeCanvas();
    const points = Array.from({ length: 30 }, (_, index) =>
      index === 4 ? { value: 130, logged: true } : { value: undefined, logged: false }
    );

    nutrientTrendChart(chart.canvas, points, 100, 'goal', 'g');
    expect(chart.labels.find((label) => label.text === '130')).toMatchObject({
      x: 0,
      y: 0,
      align: 'left',
      baseline: 'top',
    });
    expect(chart.labels.find((label) => label.text === '100 g target')).toMatchObject({
      x: 300,
      y: 0,
      align: 'right',
      baseline: 'top',
    });
  });

  test('labels an upper limit and marks a value above it amber', () => {
    const chart = fakeCanvas();
    const points = Array.from({ length: 30 }, (_, index) =>
      index === 0 ? { value: 110, logged: true } : { value: undefined, logged: false }
    );

    nutrientTrendChart(chart.canvas, points, 100, 'limit', 'mg');
    expect(chart.labels.some((label) => label.text === '100 mg limit')).toBe(true);
    expect(chart.points[0]?.style).toBe('#ffb648');
  });
});

describe('weight chart goal line', () => {
  const trend = [
    { x: 0, y: 80 },
    { x: 0.5, y: 79.5 },
    { x: 1, y: 79 },
  ];

  test('draws no goal line or goal label without a goal', () => {
    const chart = fakeCanvas();
    weightChart(chart.canvas, trend);
    expect(chart.segments.some((segment) => segment.dash.length > 0)).toBe(false);
    expect(chart.labels.some((label) => label.text.startsWith('Goal'))).toBe(false);
    expect(chart.labels.map((label) => label.text)).toEqual(['80.2', '78.8']);
  });

  test('draws a dashed goal line above the data inside the plot', () => {
    const chart = fakeCanvas();
    weightChart(chart.canvas, trend, { goal: 85, unit: 'kg' });
    const goalLine = chart.segments.find((segment) => segment.dash.join(',') === '4,4');
    expect(goalLine).toBeDefined();
    expect(goalLine?.from[0]).toBe(0);
    expect(goalLine?.to[0]).toBe(300);
    // The line is inside the canvas and above every plotted weight point.
    const lowestPoint = Math.min(...chart.points.map((point) => point.y));
    expect(goalLine!.from[1]).toBeGreaterThan(0);
    expect(goalLine!.from[1]).toBeLessThan(lowestPoint);
    expect(chart.labels.find((label) => label.text === 'Goal 85.0 kg')).toMatchObject({
      x: 300,
      align: 'right',
    });
    // The scale expands to include the goal, so the top label sits above it.
    const top = chart.labels.find((label) => label.align === 'left' && label.baseline === 'top');
    expect(Number(top?.text)).toBeGreaterThan(85);
  });

  test('keeps a goal below the data inside the plot too', () => {
    const chart = fakeCanvas();
    weightChart(chart.canvas, trend, { goal: 70, unit: 'lb' });
    const goalLine = chart.segments.find((segment) => segment.dash.join(',') === '4,4');
    expect(goalLine).toBeDefined();
    const highestPoint = Math.max(...chart.points.map((point) => point.y));
    expect(goalLine!.from[1]).toBeGreaterThan(highestPoint);
    expect(goalLine!.from[1]).toBeLessThan(156);
    expect(chart.labels.find((label) => label.text === 'Goal 70.0 lb')).toBeDefined();
    const bottom = chart.labels.find((label) => label.align === 'left' && label.baseline === 'bottom');
    expect(Number(bottom?.text)).toBeLessThan(70);
  });

  test('ignores a goal that is not a finite number', () => {
    const chart = fakeCanvas();
    weightChart(chart.canvas, trend, { goal: Number.NaN, unit: 'kg' });
    expect(chart.segments.some((segment) => segment.dash.length > 0)).toBe(false);
    expect(chart.labels.some((label) => label.text.startsWith('Goal'))).toBe(false);
  });
});
