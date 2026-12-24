/**
 * flowLayout (KC-S2.1.9): where everything in the graph of the Overview stands. It is a pure
 * function of the size of the graph and of the number of stories at each station: it reads no
 * page and draws nothing. The graph draws each thing inside the box it gets here, a name longer
 * than its box is cut there, and nothing overlaps or leaves the frame.
 *
 * All numbers are px from the upper left corner of the graph. The sizes are those of the mockup.
 */

export type StationKey =
  | 'queue' | 'setup' | 'refiner' | 'planner' | 'gate' | 'tests' | 'coder' | 'qa' | 'review' | 'pr';

export type ServiceKey = 'hai' | 'kemory';

/** Stories per station; a station that is not named has none. */
export type FlowCounts = Partial<Record<StationKey, number>>;

export interface FlowPoint {
  x: number;
  y: number;
}

/** x and y are the upper left corner. */
export interface FlowBox extends FlowPoint {
  width: number;
  height: number;
}

/** The box of a name and of the small lines of text under it. */
export interface FlowLabel extends FlowBox {
  /** How many small lines have room under the name; 0 means the name only. */
  lines: number;
}

/** A hexagon with a corner on top. x and y are its middle, r reaches to its corners. */
export interface FlowStation extends FlowPoint {
  key: StationKey;
  name: string;
  /** The upper row is the harness's own work, the lower one the work of a model. */
  row: 'upper' | 'lower';
  r: number;
  label: FlowLabel;
  /** The places of the cards that are drawn, the one nearest to the station first. */
  cards: FlowBox[];
  /** The box "+ n more" for the stories without a card, or null when all have one. */
  more: { count: number; box: FlowBox } | null;
}

/** The line of a service to the Refiner: a curve from one point to the other, drawn towards bend. */
export interface FlowLine {
  from: FlowPoint;
  bend: FlowPoint;
  to: FlowPoint;
}

/** A circle: a service outside the harness. x and y are its middle. */
export interface FlowService extends FlowPoint {
  key: ServiceKey;
  name: string;
  r: number;
  label: FlowLabel;
  /** null when there is no room for the line: then only the circle shows the state of a call. */
  line: FlowLine | null;
}

export interface FlowLayout {
  /** The size this layout needs. It is larger than the size asked for only below the smallest one. */
  width: number;
  height: number;
  /** The size of the type: narrow 12 px names, wide 13, big 15. */
  size: 'narrow' | 'wide' | 'big';
  /** The graph is too low for model and machine under the names of the stations. */
  namesOnly: boolean;
  /** A ring this wide has room around every hexagon and circle; 0 when the graph is too low. */
  halo: number;
  stations: Record<StationKey, FlowStation>;
  services: Record<ServiceKey, FlowService>;
  /** The row of the machines at the bottom, or null when the graph is too low for it. */
  machines: FlowBox | null;
}

/** The stations in the order of the usual path. x is a share of the width, r a radius before scaling. */
export const FLOW_STATIONS: readonly { key: StationKey; name: string; x: number; lower: boolean; r: number }[] = [
  { key: 'queue', name: 'Queue', x: 0.055, lower: false, r: 19 },
  { key: 'setup', name: 'Set up', x: 0.178, lower: false, r: 19 },
  { key: 'refiner', name: 'Refiner', x: 0.248, lower: true, r: 26 },
  { key: 'planner', name: 'Planner', x: 0.363, lower: true, r: 26 },
  { key: 'gate', name: 'Plan gate', x: 0.445, lower: false, r: 19 },
  { key: 'tests', name: 'Test writer', x: 0.53, lower: true, r: 26 },
  { key: 'coder', name: 'Coder', x: 0.655, lower: true, r: 26 },
  { key: 'qa', name: 'QA', x: 0.737, lower: false, r: 24 },
  { key: 'review', name: 'Review', x: 0.853, lower: true, r: 26 },
  { key: 'pr', name: 'Pull request', x: 0.943, lower: false, r: 21 },
];

/** From this width on the graph is drawn wide; the mockup does so in a window above 1400 px. */
const WIDE_FROM = 975;
const MIN_WIDTH = 560;
const MIN_HEIGHT = { narrow: 257, wide: 274 };

/**
 * Per size: scale of the hexagons, room for one in its row, radius of a circle, height of a name, of a
 * small line and of a card, the greatest width of a card and its share of the width of the graph.
 */
const SIZES = {
  narrow: { scale: 0.92, row: 25, circle: 14, name: 15, line: 14, card: 40, cardMax: 116, share: 0.115 },
  wide: { scale: 1.14, row: 29, circle: 17, name: 16, line: 14, card: 40, cardMax: 116, share: 0.103 },
  big: { scale: 1.4, row: 36, circle: 21, name: 19, line: 15, card: 48, cardMax: 132, share: 0.115 },
};

const HALO = 4;
const CARD_GAP = 4;
const MORE_HEIGHT = 22;
const LABEL_MAX = 120;
const MACHINES_HEIGHT = 24;

export function flowLayout(width: number, height: number, counts: FlowCounts): FlowLayout {
  const W = Math.max(MIN_WIDTH, Math.floor(width));
  const wide = W >= WIDE_FROM;
  const H = Math.max(MIN_HEIGHT[wide ? 'wide' : 'narrow'], Math.floor(height));
  const size = !wide ? 'narrow' : H >= 640 ? 'big' : 'wide';
  const s = SIZES[size];
  const namesOnly = H < (wide ? 352 : 332);
  const withMachines = H >= 316;

  // The two rows. Above the upper one and below the lower one: the names, then the cards.
  const deep = size === 'big' ? (H >= 840 ? 3 : 2) : H < 440 ? 1 : H < 570 ? 2 : 3;
  const step = s.card + CARD_GAP;
  const [above, below] = namesOnly ? [22, 22] : size === 'big' ? [43, 60] : [36, 50];
  const bottom = withMachines ? 44 : 10;
  const free = H - bottom - 2 * deep * step - above - below - 112;
  const top = Math.max(6, Math.min(34, Math.floor(free / 4)));
  const upperY = top + deep * step + above + 8 + s.row;
  const lowestY = H - bottom - deep * step - below - 10 - s.row;
  const lowerY = Math.min(lowestY, upperY + (size === 'big' ? 300 : 185));

  const spots = FLOW_STATIONS.map((st) => ({
    ...st,
    px: Math.round(st.x * W),
    py: st.lower ? lowerY : upperY,
    R: Math.round(st.r * s.scale),
  }));
  const spot = (key: StationKey) => spots.find((p) => p.key === key)!;
  const refiner = spot('refiner');
  const halo = lowerY - upperY >= s.circle + refiner.R + 2 * HALO + 2 ? HALO : 0;
  const circles = {
    hai: Math.round((W < 900 ? 0.268 : 0.274) * W),
    kemory: Math.round(0.354 * W),
  };

  // A name may reach half way to the next one in its row, and not over the frame.
  const upperXs = [...spots.filter((p) => !p.lower).map((p) => p.px), circles.hai, circles.kemory];
  const lowerXs = spots.filter((p) => p.lower).map((p) => p.px);
  const label = (x: number, row: number[], y: number, up: boolean, lines: number): FlowLabel => {
    const next = Math.min(...row.filter((other) => other !== x).map((other) => Math.abs(other - x)));
    const half = Math.floor(Math.min(LABEL_MAX / 2, (next - CARD_GAP) / 2, x - 2, W - x - 2));
    const tall = s.name + lines * s.line;
    return { x: x - half, y: up ? y - tall : y, width: 2 * half, height: tall, lines };
  };

  const cardWidth = Math.min(s.cardMax, Math.floor(W * s.share) - 3);
  const cardLeft = (x: number) =>
    Math.round(Math.max(CARD_GAP, Math.min(W - CARD_GAP - cardWidth, x - cardWidth / 2)));
  // Many stories wait in QA, so it has a column of cards at each side that has room for one.
  const columns = (key: StationKey, x: number): number[] => {
    const middle = cardLeft(x);
    if (key !== 'qa') return [middle];
    const left = middle - cardWidth - CARD_GAP;
    const right = middle + cardWidth + CARD_GAP;
    return [
      middle,
      ...(left >= cardLeft(spot('gate').px) + cardWidth + 2 ? [left] : []),
      ...(right + cardWidth + 2 <= cardLeft(spot('pr').px) ? [right] : []),
    ];
  };

  const stations = Object.fromEntries(
    spots.map((p): [StationKey, FlowStation] => {
      const lefts = columns(p.key, p.px);
      const slot = (i: number, boxHeight: number): FlowBox => {
        const away = (i % deep) * step;
        const y = p.lower ? p.py + p.R + below + 8 + away : p.py - p.R - above - 8 - away - s.card;
        return { x: lefts[Math.floor(i / deep)], y, width: cardWidth, height: boxHeight };
      };
      const count = counts[p.key] ?? 0;
      const slots = deep * lefts.length;
      const shown = count > slots ? slots - 1 : count;
      const nameY = p.lower ? p.py + p.R + 5 : p.py - p.R - 5;
      const station: FlowStation = {
        key: p.key,
        name: p.name,
        row: p.lower ? 'lower' : 'upper',
        x: p.px,
        y: p.py,
        r: p.R,
        label: label(p.px, p.lower ? lowerXs : upperXs, nameY, !p.lower, namesOnly ? 0 : p.lower ? 2 : 1),
        cards: Array.from({ length: shown }, (_, i) => slot(i, s.card)),
        more: count > shown ? { count: count - shown, box: slot(shown, MORE_HEIGHT) } : null,
      };
      return [p.key, station];
    }),
  ) as Record<StationKey, FlowStation>;

  // HAI's line goes down to the top of the Refiner, that of Kemory to its upper right side.
  const service = (key: ServiceKey, name: string): FlowService => {
    const x = circles[key];
    const side = (refiner.R + halo) * Math.cos(Math.PI / 6) + 3;
    const to =
      key === 'hai'
        ? { x: refiner.px + 4, y: lowerY - refiner.R - halo - 3 }
        : { x: refiner.px + side / 2, y: lowerY - side * Math.cos(Math.PI / 6) };
    const from = { x: key === 'hai' ? x : x - s.circle / 2, y: upperY + s.circle + halo + 2 };
    const bend = { x: x - (key === 'hai' ? 2 : 12), y: (from.y + to.y) / 2 + 4 };
    return {
      key,
      name,
      x,
      y: upperY,
      r: s.circle,
      label: label(x, upperXs, upperY - s.circle - 4, true, namesOnly ? 1 : 2),
      line: halo > 0 && to.y - from.y >= 10 ? { from, bend, to } : null,
    };
  };

  return {
    width: W,
    height: H,
    size,
    namesOnly,
    halo,
    stations,
    services: { hai: service('hai', 'Kora HAI'), kemory: service('kemory', 'Kemory') },
    machines: withMachines
      ? { x: 14, y: H - 10 - MACHINES_HEIGHT, width: W - 28, height: MACHINES_HEIGHT }
      : null,
  };
}

/** The gap between the graph and the terminal under it, and what the graph has more than the terminal (terminal.css). */
const TERMINAL_GAP = 12;
const GRAPH_MORE = 24;
/** The least height of the graph beside the terminal. */
const BESIDE_TERMINAL = 290;

/** Is `height` enough for the graph and the open terminal? */
export function hasRoomForBoth(height: number): boolean {
  return (height - TERMINAL_GAP - GRAPH_MORE) / 2 + GRAPH_MORE >= BESIDE_TERMINAL;
}
