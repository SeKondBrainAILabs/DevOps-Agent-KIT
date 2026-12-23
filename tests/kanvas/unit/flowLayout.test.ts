/**
 * KC-S2.1.9: the places of the graph of the Overview. The tests measure every box, hexagon and
 * circle of the layout themselves: no two overlap, and nothing leaves the frame.
 */

import { describe, it, expect } from '@jest/globals';
import {
  FLOW_STATIONS,
  flowLayout,
  type FlowBox,
  type FlowCounts,
  type FlowLayout,
  type FlowLine,
  type FlowPoint,
  type StationKey,
} from '../../../renderer/components/features/coding/flowLayout';

const KEYS: StationKey[] = ['queue', 'setup', 'refiner', 'planner', 'gate', 'tests', 'coder', 'qa', 'review', 'pr'];
const UPPER = ['queue', 'setup', 'gate', 'qa', 'pr'];

/** n stories at every station: more than any real mix of n stories can ask for. */
const everywhere = (n: number): FlowCounts => Object.fromEntries(KEYS.map((key) => [key, n]));
/** n stories in all, one station after the other. */
const spread = (n: number): FlowCounts =>
  Object.fromEntries(KEYS.map((key, i) => [key, Math.floor((n + KEYS.length - 1 - i) / KEYS.length)]));

/**
 * The inside of the graph in the windows of the spec, taken from the mockup: its width, its height
 * with the smallest and with the largest box under it, and what the offline banner can take away. In
 * the smallest window the page scrolls and the graph is always 430 px high with its border.
 */
const WINDOWS: [window: string, width: number, tallest: number, lowest: number, banner: number][] = [
  ['900x700', 870, 428, 428, 0],
  ['1100x860', 756, 605, 441, 16],
  ['1200x700', 856, 445, 331, 16],
  ['1200x800', 856, 545, 381, 16],
  ['1280x720', 936, 465, 351, 16],
  ['1440x900', 1014, 630, 466, 16],
  ['1600x1000', 1174, 728, 464, 16],
];
const AREAS = WINDOWS.flatMap(([window, width, tallest, lowest, banner]) =>
  [tallest, lowest].flatMap((height) => [
    { at: window, width, height },
    { at: `${window} offline`, width, height: height - banner },
  ]),
);

// --- measuring ---------------------------------------------------------------------------------

interface Shape {
  name: string;
  points: FlowPoint[];
}

const ring = (p: FlowPoint, r: number, sides: number): FlowPoint[] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = (2 * Math.PI * i) / sides - Math.PI / 2;
    return { x: p.x + r * Math.cos(angle), y: p.y + r * Math.sin(angle) };
  });
const corners = (b: FlowBox): FlowPoint[] => [
  { x: b.x, y: b.y },
  { x: b.x + b.width, y: b.y },
  { x: b.x + b.width, y: b.y + b.height },
  { x: b.x, y: b.y + b.height },
];

/** Everything the graph draws, hexagons and circles with the ring around them. */
function shapes(f: FlowLayout): Shape[] {
  const out: Shape[] = f.machines ? [{ name: 'machines', points: corners(f.machines) }] : [];
  for (const s of Object.values(f.stations)) {
    out.push({ name: `${s.key} hexagon`, points: ring(s, s.r + f.halo, 6) });
    out.push({ name: `${s.key} name`, points: corners(s.label) });
    s.cards.forEach((card, i) => out.push({ name: `${s.key} card ${i + 1}`, points: corners(card) }));
    if (s.more) out.push({ name: `${s.key} more`, points: corners(s.more.box) });
  }
  for (const s of Object.values(f.services)) {
    out.push({ name: `${s.key} circle`, points: ring(s, s.r + f.halo, 24) });
    out.push({ name: `${s.key} name`, points: corners(s.label) });
  }
  return out;
}

const range = (points: FlowPoint[], dx: number, dy: number): [number, number] => {
  let low = Infinity;
  let high = -Infinity;
  for (const p of points) {
    const at = p.x * dx + p.y * dy;
    low = Math.min(low, at);
    high = Math.max(high, at);
  }
  return [low, high];
};
/** Two convex shapes are apart when some side of one of them has the other one behind it. */
function overlap(a: FlowPoint[], b: FlowPoint[]): boolean {
  const apart = (dx: number, dy: number) => {
    const [a0, a1] = range(a, dx, dy);
    const [b0, b1] = range(b, dx, dy);
    return a1 <= b0 + 0.01 || b1 <= a0 + 0.01;
  };
  if (apart(1, 0) || apart(0, 1)) return false;
  return ![a, b].some((shape) =>
    shape.some((p, i) => {
      const q = shape[(i + 1) % shape.length];
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      return apart((q.y - p.y) / length, (p.x - q.x) / length);
    }),
  );
}

/** What overlaps, what is outside the frame that was asked for, and what is not a number. */
function faults(width: number, height: number, counts: FlowCounts): string[] {
  const f = flowLayout(width, height, counts);
  const all = shapes(f);
  const out: string[] = f.width === width && f.height === height ? [] : [`frame ${f.width}x${f.height}`];
  all.forEach((a, i) => {
    const [x0, x1] = range(a.points, 1, 0);
    const [y0, y1] = range(a.points, 0, 1);
    if (!(x0 >= 0 && y0 >= 0 && x1 <= width && y1 <= height)) out.push(`${a.name} is outside`);
    for (const b of all.slice(0, i)) if (overlap(a.points, b.points)) out.push(`${a.name} on ${b.name}`);
  });
  return out.map((text) => `${width}x${height}: ${text}`);
}

/** How far a point is from a hexagon; negative inside. */
function toHexagon(p: FlowPoint, middle: FlowPoint, r: number): number {
  const points = ring(middle, r, 6);
  let inside = true;
  let nearest = Infinity;
  points.forEach((a, i) => {
    const b = points[(i + 1) % 6];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    if (dx * (p.y - a.y) - dy * (p.x - a.x) < 0) inside = false;
    const part = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    nearest = Math.min(nearest, Math.hypot(p.x - a.x - part * dx, p.y - a.y - part * dy));
  });
  return inside ? -nearest : nearest;
}

const along = ({ from, bend, to }: FlowLine, t: number): FlowPoint => ({
  x: (1 - t) ** 2 * from.x + 2 * t * (1 - t) * bend.x + t ** 2 * to.x,
  y: (1 - t) ** 2 * from.y + 2 * t * (1 - t) * bend.y + t ** 2 * to.y,
});

const heights = (first: number, last: number): number[] =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i);
/** Each width with the lowest graph it has. */
const WIDTHS: [width: number, lowest: number][] = [
  [560, 257], [758, 257], [858, 257], [938, 257], [974, 257], [975, 274], [1176, 274],
];

// --- the tests ---------------------------------------------------------------------------------

describe('flowLayout (KC-S2.1.9)', () => {
  it('the seven windows: nothing overlaps or leaves the frame', () => {
    const found: string[] = [];
    for (const { at, width, height } of AREAS) {
      for (let n = 0; n <= 12; n++) {
        for (const counts of [everywhere(n), spread(n), { qa: n }, { queue: n }]) {
          found.push(...faults(width, height, counts).map((fault) => `${at}, ${n} stories, ${fault}`));
        }
      }
    }
    expect(found.slice(0, 20)).toEqual([]);
  });

  it('every height from the lowest graph to 700 px: nothing overlaps or leaves the frame', () => {
    const found: string[] = [];
    for (const [width, lowest] of WIDTHS) {
      for (const height of heights(lowest, 700)) found.push(...faults(width, height, everywhere(12)));
    }
    expect(found.slice(0, 20)).toEqual([]);
  });

  it('circle against hexagon: always 2 px or more between them, and their rings do not touch', () => {
    const near: string[] = [];
    for (let width = 560; width <= 1300; width += 17) {
      for (const height of heights(width < 975 ? 257 : 274, 700)) {
        const f = flowLayout(width, height, {});
        for (const c of Object.values(f.services)) {
          for (const h of Object.values(f.stations)) {
            const bare = toHexagon(c, h, h.r) - c.r;
            const ringed = toHexagon(c, h, h.r + f.halo) - c.r - f.halo;
            if (!(bare >= 2 && ringed >= 0)) near.push(`${width}x${height} ${c.key} at ${h.key}: ${bare}, ${ringed}`);
          }
        }
      }
    }
    expect(near.slice(0, 20)).toEqual([]);
    expect(flowLayout(856, 428, {}).halo).toBe(4);
    expect(flowLayout(856, 332, {}).halo).toBe(0);
  });

  it('a card at Queue and one at Set up: each stands above its own station', () => {
    for (const { at, width, height } of AREAS) {
      const { stations } = flowLayout(width, height, { queue: 1, setup: 1, refiner: 1 });
      const cards = Object.values(stations).flatMap((s) => s.cards.map((card) => ({ s, card })));
      expect(cards.map(({ s }) => s.key)).toEqual(['queue', 'setup', 'refiner']);
      for (const { s, card } of cards) {
        const middle = card.x + card.width / 2;
        // The Queue is so near the frame that its card stands a little to the right.
        const off = Math.abs(middle - s.x);
        expect([at, s.key, off <= (s.key === 'queue' ? 12 : 1)]).toEqual([at, s.key, true]);
        if (s.key === 'refiner') expect(card.y).toBeGreaterThanOrEqual(s.label.y + s.label.height);
        else expect(card.y + card.height).toBeLessThanOrEqual(s.label.y);
      }
      const [queue, setup] = [stations.queue.cards[0], stations.setup.cards[0]];
      expect(setup.x - (queue.x + queue.width)).toBeGreaterThanOrEqual(4);
    }
  });

  it('more stories than places: the last place says how many have no card', () => {
    // Places at any station, and at QA, for a narrow, a wide and a big graph.
    const sizes: [number, number, number, number][] = [
      [856, 439, 1, 2], [856, 440, 2, 4], [856, 569, 2, 4], [856, 570, 3, 6],
      [975, 430, 1, 3], [1174, 470, 2, 6], [1100, 639, 3, 9], [1174, 640, 2, 4], [1400, 840, 3, 9],
    ];
    for (const [width, height, places, atQa] of sizes) {
      for (const key of KEYS) {
        const room = key === 'qa' ? atQa : places;
        const full = flowLayout(width, height, { [key]: room }).stations[key];
        expect([width, height, key, full.cards.length, full.more]).toEqual([width, height, key, room, null]);
        for (const n of [room + 1, 12]) {
          const s = flowLayout(width, height, { [key]: n }).stations[key];
          expect(s.cards).toEqual(full.cards.slice(0, room - 1));
          const last = full.cards[room - 1];
          expect(s.more).toEqual({ count: n - room + 1, box: { ...last, height: 22 } });
        }
        // The first card is the nearest one.
        const away = full.cards.map((c) => Math.hypot(c.x + c.width / 2 - full.x, c.y + c.height / 2 - full.y));
        expect(Math.min(...away)).toBe(away[0]);
      }
    }
  });

  it('the services: HAI and Kemory have their places from the start, and nothing moves when stories come', () => {
    for (const { width, height } of AREAS) {
      const [empty, busy] = [flowLayout(width, height, {}), flowLayout(width, height, everywhere(12))];
      const { stations, services } = empty;
      expect(services.hai.name).toBe('Kora HAI');
      expect(services.kemory.name).toBe('Kemory');
      expect(services.hai.y).toBe(stations.setup.y);
      expect(services.kemory.y).toBe(stations.setup.y);
      expect(services.hai.x).toBe(Math.round(width * (width < 900 ? 0.268 : 0.274)));
      expect(services.kemory.x).toBe(Math.round(width * 0.354));
      expect(busy.services).toEqual(services);
      expect(busy.machines).toEqual(empty.machines);
      for (const key of KEYS) {
        expect(empty.stations[key]).toMatchObject({ cards: [], more: null });
        expect({ ...busy.stations[key], cards: [], more: null }).toEqual(stations[key]);
      }
    }
  });

  it('the line of a service: there only with room for it, and clear of every hexagon and circle', () => {
    const lines = (width: number, height: number) =>
      Object.values(flowLayout(width, height, {}).services).filter((s) => s.line).map((s) => s.key);
    expect([lines(856, 428), lines(1174, 468), lines(1174, 728)]).toEqual(Array(3).fill(['hai', 'kemory']));
    expect([lines(856, 440), lines(1174, 455)]).toEqual([['kemory'], ['kemory']]);
    expect([lines(856, 332), lines(856, 257), lines(1174, 440), lines(1174, 274)]).toEqual(Array(4).fill([]));

    const crossed: string[] = [];
    for (const [width, lowest] of WIDTHS) {
      for (const height of heights(lowest, 700)) {
        const f = flowLayout(width, height, {});
        for (const s of Object.values(f.services)) {
          if (!s.line) continue;
          const at = `${width}x${height} ${s.key}`;
          const { refiner } = f.stations;
          if (s.line.to.y - s.line.from.y < 10) crossed.push(`${at} is too short`);
          if (Math.hypot(s.line.from.x - s.x, s.line.from.y - s.y) > s.r + 8) crossed.push(`${at} starts elsewhere`);
          if (toHexagon(s.line.to, refiner, refiner.r) > 10) crossed.push(`${at} ends elsewhere`);
          for (let t = 0; t <= 1; t += 0.1) {
            const p = along(s.line, t);
            for (const h of Object.values(f.stations)) {
              if (toHexagon(p, h, h.r + f.halo) < 1) crossed.push(`${at} crosses ${h.key}`);
            }
            for (const c of Object.values(f.services)) {
              if (Math.hypot(p.x - c.x, p.y - c.y) < c.r + f.halo) crossed.push(`${at} crosses ${c.key}`);
            }
          }
        }
      }
    }
    expect(crossed.slice(0, 20)).toEqual([]);
  });

  it('a low graph: names only below 332 px, or 352 px when wide, and no machine row below 316 px', () => {
    const at = (width: number, height: number) => {
      const f = flowLayout(width, height, {});
      const { queue, coder } = f.stations;
      const lines = [queue.label.lines, coder.label.lines, f.services.hai.label.lines, f.services.kemory.label.lines];
      return [f.namesOnly, lines, f.machines !== null];
    };
    const [full, names] = [[1, 2, 2, 2], [0, 0, 1, 1]];
    expect([at(856, 332), at(1174, 352)]).toEqual(Array(2).fill([false, full, true]));
    expect([at(856, 331), at(1174, 351), at(856, 316), at(1174, 316)]).toEqual(Array(4).fill([true, names, true]));
    expect([at(856, 315), at(1174, 315)]).toEqual(Array(2).fill([true, names, false]));
    expect(flowLayout(856, 332, {}).machines).toEqual({ x: 14, y: 298, width: 828, height: 24 });
  });

  it('the names: each stands at its own station and has the width and height its text needs', () => {
    // Widths of the names in semibold of 12, 13 and 15 px, rounded up.
    const need: Record<string, [number, number, number]> = {
      queue: [39, 42, 48], setup: [39, 42, 47], refiner: [44, 47, 53], planner: [47, 50, 57], gate: [57, 61, 69],
      tests: [65, 70, 79], coder: [37, 40, 45], qa: [18, 20, 22], review: [43, 46, 53], pr: [73, 78, 88],
      hai: [53, 57, 64], kemory: [47, 50, 57],
    };
    for (const [width, height, i] of [[756, 425, 0], [756, 300, 0], [975, 464, 1], [975, 300, 1], [975, 640, 2]]) {
      const f = flowLayout(width, height, {});
      for (const s of [...Object.values(f.stations), ...Object.values(f.services)]) {
        const { label } = s;
        expect([s.key, label.width >= need[s.key][i]]).toEqual([s.key, true]);
        expect(label.x + label.width / 2).toBe(s.x);
        expect(label.height).toBe([15, 16, 19][i] + label.lines * [14, 14, 15][i]);
        const gap = 'row' in s && s.row === 'lower' ? label.y - (s.y + s.r) : s.y - s.r - (label.y + label.height);
        expect([s.key, gap]).toEqual([s.key, 'row' in s ? 5 : 4]);
      }
    }
  });

  it('the mockup: stations in its order, at its shares of the width, in two rows and three sizes', () => {
    const shares = [0.055, 0.178, 0.248, 0.363, 0.445, 0.53, 0.655, 0.737, 0.853, 0.943];
    expect(FLOW_STATIONS.map((s) => [s.key, s.name])).toEqual([
      ['queue', 'Queue'], ['setup', 'Set up'], ['refiner', 'Refiner'], ['planner', 'Planner'], ['gate', 'Plan gate'],
      ['tests', 'Test writer'], ['coder', 'Coder'], ['qa', 'QA'], ['review', 'Review'], ['pr', 'Pull request'],
    ]);
    for (const { width, height } of AREAS) {
      const stations = Object.values(flowLayout(width, height, {}).stations);
      expect(stations.map((s) => s.key)).toEqual(KEYS);
      expect(stations.map((s) => s.x)).toEqual(shares.map((share) => Math.round(share * width)));
      expect(stations.filter((s) => s.row === 'upper').map((s) => s.key)).toEqual(UPPER);
      const [up, down] = ['upper', 'lower'].map((row) => {
        const ys = stations.filter((s) => s.row === row).map((s) => s.y);
        return [...new Set(ys)];
      });
      expect([up.length, down.length, up[0] < down[0]]).toEqual([1, 1, true]);
    }
    const size = (width: number, height: number) => {
      const { size: name, stations: s, services } = flowLayout(width, height, {});
      return [name, s.queue.r, s.coder.r, s.qa.r, s.pr.r, services.hai.r, services.kemory.r];
    };
    expect([size(974, 700), size(756, 428)]).toEqual(Array(2).fill(['narrow', 17, 24, 22, 19, 14, 14]));
    expect([size(975, 639), size(1174, 300)]).toEqual(Array(2).fill(['wide', 22, 30, 27, 24, 17, 17]));
    expect(size(975, 640)).toEqual(['big', 27, 36, 34, 29, 21, 21]);
  });

  it('a pure function: it says so when it needs more than it was given, and changes nothing', () => {
    const counts = Object.freeze({ queue: 3, qa: 12 });
    expect(flowLayout(1014, 466, counts)).toEqual(flowLayout(1014, 466, counts));
    expect(flowLayout(1014.6, 466.9, counts)).toEqual(flowLayout(1014, 466, counts));
    for (const [width, height] of [[0, 0], [559, 256], [300, 257], [560, 100]]) {
      expect(flowLayout(width, height, counts)).toEqual(flowLayout(560, 257, counts));
    }
    expect(flowLayout(1174, 200, counts)).toEqual(flowLayout(1174, 274, counts));
    expect(flowLayout(560, 257, counts)).toMatchObject({ width: 560, height: 257 });
    expect(faults(560, 257, counts)).toEqual([]);
  });
});
