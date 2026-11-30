import { createMemo, createUniqueId, For, type JSX } from "solid-js";

/** The ten marks. Each belongs to one quiet moment: a list that is done, a book that balances, a place that
 * is ready for its first thing. */
export type LedgerMarkName =
  | "caught-up"
  | "balanced"
  | "closed-book"
  | "reviewed"
  | "ready-inbox"
  | "ledger-start"
  | "filter-empty"
  | "rules-sort"
  | "tax-folder"
  | "archive-box";

export interface LedgerMarkProps {
  name: LedgerMarkName;
  /** The drawn size in pixels, square. Without it the mark is 48, or what its place's stylesheet says
   * through `--rt-mark-size` (an empty state's mark is 40 on a phone). */
  size?: number | undefined;
  class?: string | undefined;
}

/* ---- Geometry ----------------------------------------------------------------------------------------
   Every mark is built from solids in one 2:1 isometric projection (the drafting table's 26.57° axes, which
   land on whole and half pixels): a step along x moves one pixel right and half a pixel down, a step along y
   one pixel left and half a pixel down, a step up z one pixel up. The faces are shaded the way a drawing
   board is lit, the same on every mark: the top is paper, the face turned to the left is the well, the face
   turned to the right is hatched at 45°. Built once when the module loads, then centred in a 48 box. */

type V3 = readonly [number, number, number];
type P2 = readonly [number, number];
type Fill = "paper" | "well" | "hatch" | "ink" | "none";
type Stroke = "ink" | "muted" | "paper" | "none";

interface Part {
  /** The outline in screen pixels, before the mark is centred. */
  points: P2[];
  closed: boolean;
  fill: Fill;
  stroke: Stroke;
  width: number;
  /** An ellipse, for the one round thing in the set (the loupe's glass): its centre and radii. */
  ellipse?: { cx: number; cy: number; rx: number; ry: number } | undefined;
  /** The side of an upright cylinder: from the bottom ellipse up `rise` pixels. */
  rise?: number | undefined;
  /** An opening cut through a closed outline (a tray's rim). */
  hole?: P2[] | undefined;
}

const OUTLINE = 1.5;
const RULE = 1;

const project = ([x, y, z]: V3): P2 => [x - y, (x + y) / 2 - z];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];

function polygon(points: V3[], fill: Fill, stroke: Stroke = "ink", width = OUTLINE): Part {
  return { points: points.map(project), closed: true, fill, stroke, width };
}

function line(points: V3[], stroke: Stroke = "muted", width = RULE): Part {
  return { points: points.map(project), closed: false, fill: "none", stroke, width };
}

/** The shade of a face turned towards `normal`: the top is paper, a face turned right is hatched, a face
 * turned left or straight at the viewer is the well. */
function shade(normal: V3): Fill {
  const across = normal[0] - normal[1];
  if (normal[2] > 0 && normal[2] >= Math.abs(across) / 2) return "paper";
  return across > 0 ? "hatch" : "well";
}

interface Faces {
  top?: Fill;
  left?: Fill;
  right?: Fill;
}

/** A solid with corner `o` and edges `a`, `b`, `c`: the faces a viewer on the drafting axis (1, 1, 1) can
 * see, outlined in ink and shaded. A convex solid's visible faces never overlap, so their order is free. */
function solid(o: V3, a: V3, b: V3, c: V3, faces: Faces = {}): Part[] {
  const hand = Math.sign(dot(cross(a, b), c));
  const sides: [V3[], V3][] = [
    [[o, add(o, a), add(add(o, a), b), add(o, b)], scale(cross(a, b), -hand)],
    [
      [add(o, c), add(add(o, a), c), add(add(add(o, a), b), c), add(add(o, b), c)],
      scale(cross(a, b), hand),
    ],
    [[o, add(o, b), add(add(o, b), c), add(o, c)], scale(cross(b, c), -hand)],
    [
      [add(o, a), add(add(o, a), b), add(add(add(o, a), b), c), add(add(o, a), c)],
      scale(cross(b, c), hand),
    ],
    [[o, add(o, c), add(add(o, c), a), add(o, a)], scale(cross(c, a), -hand)],
    [
      [add(o, b), add(add(o, b), c), add(add(add(o, b), c), a), add(add(o, b), a)],
      scale(cross(c, a), hand),
    ],
  ];
  const parts: Part[] = [];
  for (const [corners, normal] of sides) {
    if (dot(normal, [1, 1, 1]) <= 1e-9) continue;
    const kind = shade(normal);
    const fill =
      kind === "paper"
        ? (faces.top ?? "paper")
        : kind === "hatch"
          ? (faces.right ?? "hatch")
          : (faces.left ?? "well");
    parts.push(polygon(corners, fill));
  }
  return parts;
}

/** An upright box from corner (x, y, z), `w` along x, `d` along y and `h` up. */
function box(x: number, y: number, z: number, w: number, d: number, h: number, faces?: Faces) {
  return solid([x, y, z], [w, 0, 0], [0, d, 0], [0, 0, h], faces);
}

/** A flat square lying in the plane at height z, filled in ink: the wordmark's square, the seal. */
function seal(x: number, y: number, z: number, side: number): Part {
  return polygon(
    [
      [x, y, z],
      [x + side, y, z],
      [x + side, y + side, z],
      [x, y + side, z],
    ],
    "ink",
  );
}

/** A tick drawn in paper across a seal lying at height z. */
function tick(x: number, y: number, z: number, side: number): Part {
  const at = (u: number, v: number): V3 => [x + side * u, y + side * v, z];
  return line([at(0.28, 0.5), at(0.46, 0.72), at(0.76, 0.3)], "paper", OUTLINE);
}

/** Rules along x on a face lying at height z: one at each y in `ys`, from x0 to x1. */
function rulesAlongX(x0: number, x1: number, ys: number[], z: number, stroke: Stroke = "muted") {
  return ys.map((y) =>
    line(
      [
        [x0, y, z],
        [x1, y, z],
      ],
      stroke,
    ),
  );
}

/** Rules along y on a face lying at height z: one at each x in `xs`, from y0 to y1. */
function rulesAlongY(y0: number, y1: number, xs: number[], z: number, stroke: Stroke = "muted") {
  return xs.map((x) =>
    line(
      [
        [x, y0, z],
        [x, y1, z],
      ],
      stroke,
    ),
  );
}

/* ---- The marks -------------------------------------------------------------------------------------- */

/** Three ruled cards stacked square, the top one sealed. */
function caughtUp(): Part[] {
  return [
    ...box(0, 0, 0, 24, 16, 2),
    ...box(0, 0, 4, 24, 16, 2),
    ...box(0, 0, 8, 24, 16, 2),
    ...rulesAlongX(3, 13, [4, 8, 12], 10),
    seal(15, 4, 10, 8),
    tick(15, 4, 10, 8),
  ];
}

/** A balance at rest, its beam level across the drawing and its two pans at one height. */
function balanced(): Part[] {
  const top = 14;
  const pan = (cx: number, cy: number) => [
    ...box(cx - 4.5, cy - 4.5, top, 9, 9, 1.5),
    polygon(
      [
        [cx - 2.5, cy - 2.5, top + 1.5],
        [cx + 2.5, cy - 2.5, top + 1.5],
        [cx + 2.5, cy + 2.5, top + 1.5],
        [cx - 2.5, cy + 2.5, top + 1.5],
      ],
      "none",
      "muted",
      RULE,
    ),
  ];
  return [
    ...box(5, 5, 0, 10, 10, 3),
    ...box(9, 9, 3, 2, 2, top - 4),
    ...solid([15.5, 3.5, top - 1.5], [-12, 12, 0], [1, 1, 0], [0, 0, 1.5]),
    line(
      [
        [10, 10, top],
        [10, 10, top + 5],
      ],
      "ink",
      OUTLINE,
    ),
    ...pan(5, 15),
    ...pan(15, 5),
  ];
}

/** A bound ledger lying closed, its strap over the fore-edge held by a square seal. */
function closedBook(): Part[] {
  const w = 23;
  const d = 17;
  const spine = 2;
  const h = 8;
  const cover = 1.5;
  const pageLine = (z: number) =>
    line([
      [w - 1, 1, z],
      [w - 1, d - spine, z],
    ]);
  const band = (x: number) =>
    line(
      [
        [x, d, 2],
        [x, d, h - 2],
      ],
      "paper",
      OUTLINE,
    );
  return [
    ...box(0, 0, 0, w, d - spine, cover),
    ...box(0, 0, cover, w - 1, d - spine, h - 2 * cover, { right: "paper" }),
    pageLine(3.5),
    pageLine(5),
    ...box(0, d - spine, 0, w, spine, h, { left: "ink", right: "ink" }),
    band(4.5),
    band(w - 4.5),
    ...box(0, 0, h - cover, w, d - spine, cover),
    // The strap over the fore-edge and the square seal that holds it.
    polygon(
      [
        [w - 7, 6, h],
        [w, 6, h],
        [w, 10, h],
        [w - 7, 10, h],
      ],
      "well",
    ),
    polygon(
      [
        [w, 6, h],
        [w, 10, h],
        [w, 10, 2.5],
        [w, 6, 2.5],
      ],
      "well",
    ),
    seal(w - 5.5, 6.5, h, 3),
  ];
}

/** An inspection stamp standing beside the ruled sheet it has just marked. */
function reviewed(): Part[] {
  return [
    ...box(0, 0, 0, 15, 19, 1),
    ...rulesAlongX(3, 12, [3.5, 7], 1),
    seal(3, 10.5, 1, 6),
    tick(3, 10.5, 1, 6),
    ...box(19, 7, 0, 8, 8, 3),
    ...box(21.5, 9.5, 3, 3, 3, 6),
    ...box(20, 8, 9, 6, 6, 3),
  ];
}

/** An open tray, a ruled card coming down into it. */
function readyInbox(): Part[] {
  const w = 22;
  const d = 17;
  const h = 6;
  const t = 1.5;
  return [
    // The far walls, seen from inside, and the floor.
    polygon(
      [
        [t, t, 0],
        [w - t, t, 0],
        [w - t, d - t, 0],
        [t, d - t, 0],
      ],
      "well",
    ),
    polygon(
      [
        [t, t, 0],
        [t, d - t, 0],
        [t, d - t, h],
        [t, t, h],
      ],
      "hatch",
    ),
    polygon(
      [
        [t, t, 0],
        [w - t, t, 0],
        [w - t, t, h],
        [t, t, h],
      ],
      "well",
    ),
    // The near walls and the rim.
    ...solid([0, 0, 0], [w, 0, 0], [0, d, 0], [0, 0, h], { top: "none" }).filter(
      (part) => part.fill !== "none",
    ),
    {
      ...polygon(
        [
          [0, 0, h],
          [w, 0, h],
          [w, d, h],
          [0, d, h],
        ],
        "paper",
      ),
      hole: (
        [
          [t, t, h],
          [w - t, t, h],
          [w - t, d - t, h],
          [t, d - t, h],
        ] as V3[]
      ).map(project),
    },
    // The card, above the tray, with the lines it is coming down along.
    line(
      [
        [3.5, 13.5, h + 1],
        [3.5, 13.5, h + 8],
      ],
      "muted",
    ),
    line(
      [
        [18.5, 13.5, h + 1],
        [18.5, 13.5, h + 8],
      ],
      "muted",
    ),
    ...box(3.5, 3.5, h + 9, 15, 10, 1),
    ...rulesAlongX(6, 16, [6.5, 9.5], h + 10),
  ];
}

/** An open ledger folio, its ruled columns waiting for the first entries. */
function ledgerStart(): Part[] {
  // Two leaves open on their cover, the gutter running along x. On each leaf the rows run across from the
  // gutter, and one ink rule sets off the money column.
  const leaf = (y: number) => [
    ...box(0, y, 1.5, 20, 8, 1),
    ...rulesAlongY(y + 1.5, y + 6.5, [7, 13], 2.5),
    ...rulesAlongX(2, 18, [y + 5], 2.5, "ink"),
  ];
  return [...box(-1, -1, 0, 22, 18, 1.5), ...leaf(0), ...leaf(8)];
}

/** A drafting loupe standing on clean ruled lines. */
function filterEmpty(): Part[] {
  // A circle of radius r lying flat is an ellipse r√2 wide and r/√2 tall in this projection.
  const flat = (r: number, cx: number, cy: number) => ({
    cx,
    cy,
    rx: r * Math.SQRT2,
    ry: r / Math.SQRT2,
  });
  const rise = 3.5;
  const [cx, cy] = project([11.5, 9, 1]);
  const rim = flat(8.5, cx, cy - rise);
  const glass = flat(7, cx, cy - rise);
  // The glass is clear: nothing under it. One short glint on its far side, along an ellipse 0.65 the
  // glass's size, from 200° to 250°, drawn as a fine polyline that reads as an arc.
  const glint: Part = {
    points: Array.from({ length: 9 }, (_, i): P2 => {
      const angle = ((200 + (50 * i) / 8) * Math.PI) / 180;
      return [
        glass.cx + 0.65 * glass.rx * Math.cos(angle),
        glass.cy + 0.65 * glass.ry * Math.sin(angle),
      ];
    }),
    closed: false,
    fill: "none",
    stroke: "muted",
    width: OUTLINE,
  };
  const round = (
    ellipse: Part["ellipse"],
    fill: Fill,
    stroke: Stroke,
    width: number,
    up = 0,
  ): Part => ({
    points: [],
    closed: true,
    fill,
    stroke,
    width,
    ellipse,
    rise: up,
  });
  return [
    ...box(0, 0, 0, 22, 18, 1),
    ...rulesAlongX(3, 19, [4, 8, 12, 15], 1),
    round(flat(8.5, cx, cy), "hatch", "ink", OUTLINE, rise),
    round(rim, "paper", "ink", OUTLINE),
    round(glass, "none", "muted", RULE),
    glint,
  ];
}

/** A sorter: a ruled card going down into one of its three slots. */
function rulesSort(): Part[] {
  const h = 8;
  const slot = (x: number) =>
    polygon(
      [
        [x, 3, h],
        [x + 2, 3, h],
        [x + 2, 12, h],
        [x, 12, h],
      ],
      "ink",
    );
  const cardRule = (z: number) =>
    line([
      [13.5, 5, z],
      [13.5, 10, z],
    ]);
  return [
    ...box(0, 0, 0, 25, 15, h),
    slot(4.5),
    slot(18.5),
    slot(11.5),
    ...box(11.5, 3, h, 2, 9, 10, { right: "paper" }),
    cardRule(h + 7.5),
    cardRule(h + 4.5),
  ];
}

/** A tax folder standing upright, an ink tab on its back leaf and the sheet it holds just showing. */
function taxFolder(): Part[] {
  const w = 24;
  const h = 18;
  return [
    ...box(0, 0, 0, w, 2, h, { left: "paper" }),
    ...box(3, -0.5, h, 8, 2, 3.5, { left: "ink", top: "ink", right: "ink" }),
    ...box(2, 2, 2, w - 4, 1, h, { left: "paper", right: "paper" }),
    ...rulesAlongX(5, w - 5, [3], h - 0.5),
    ...box(0, 3, 0, w, 2, h - 4, { left: "paper" }),
    ...rulesAlongX(4, w - 4, [5], 7.5),
  ];
}

/** An archive box with its lid on, a label and a square seal on its face. */
function archiveBox(): Part[] {
  const w = 22;
  const d = 15;
  const lid = 12;
  const front = (x0: number, x1: number, z0: number, z1: number, y: number, fill: Fill) =>
    polygon(
      [
        [x0, y, z0],
        [x1, y, z0],
        [x1, y, z1],
        [x0, y, z1],
      ],
      fill,
    );
  return [
    ...box(0, 0, 0, w, d, lid),
    front(5, 17, 3, 9, d, "paper"),
    ...rulesAlongX(7, 15, [d], 6),
    polygon(
      [
        [w, 5.5, 7.5],
        [w, 9.5, 7.5],
        [w, 9.5, 9],
        [w, 5.5, 9],
      ],
      "ink",
    ),
    ...box(-0.75, -0.75, lid, w + 1.5, d + 1.5, 4),
    front(9.5, 12.5, lid + 0.5, lid + 3.5, d + 0.75, "ink"),
  ];
}

/* ---- Centring and drawing --------------------------------------------------------------------------- */

const VIEW = 48;

function extent(part: Part): P2[] {
  if (!part.ellipse) return part.points;
  const { cx, cy, rx, ry } = part.ellipse;
  return [
    [cx - rx, cy - ry - (part.rise ?? 0)],
    [cx + rx, cy + ry],
  ];
}

const num = (n: number) => String(Math.round(n * 100) / 100);

function pathOf(part: Part, dx: number, dy: number): string {
  if (part.ellipse) {
    const { rx, ry } = part.ellipse;
    const cx = part.ellipse.cx + dx;
    const cy = part.ellipse.cy + dy;
    const left = `${num(cx - rx)} ${num(cy)}`;
    const arc = `A${num(rx)} ${num(ry)} 0 0 0 ${num(cx + rx)} ${num(cy)}`;
    if (part.rise) {
      const top = cy - part.rise;
      return `M${num(cx - rx)} ${num(top)}L${left}${arc}L${num(cx + rx)} ${num(top)}Z`;
    }
    return `M${left}${arc}A${num(rx)} ${num(ry)} 0 0 0 ${left}Z`;
  }
  const ring = (points: P2[], closed: boolean) =>
    points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${num(x + dx)} ${num(y + dy)}`).join("") +
    (closed ? "Z" : "");
  return ring(part.points, part.closed) + (part.hole ? ring(part.hole, true) : "");
}

interface Drawn {
  d: string;
  fill: Fill;
  stroke: Stroke;
  width: number;
}

/** A mark's parts, moved so the drawing's middle is the box's middle, on a half pixel. */
function centre(parts: Part[]): Drawn[] {
  const all = parts.flatMap(extent);
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const half = (n: number) => Math.round(n * 2) / 2;
  const dx = half(VIEW / 2 - (Math.min(...xs) + Math.max(...xs)) / 2);
  const dy = half(VIEW / 2 - (Math.min(...ys) + Math.max(...ys)) / 2);
  return parts
    .filter((part) => part.points.length > 0 || part.ellipse)
    .map((part) => ({
      d: pathOf(part, dx, dy),
      fill: part.fill,
      stroke: part.stroke,
      width: part.width,
    }));
}

const MARKS: Record<LedgerMarkName, Drawn[]> = {
  "caught-up": centre(caughtUp()),
  balanced: centre(balanced()),
  "closed-book": centre(closedBook()),
  reviewed: centre(reviewed()),
  "ready-inbox": centre(readyInbox()),
  "ledger-start": centre(ledgerStart()),
  "filter-empty": centre(filterEmpty()),
  "rules-sort": centre(rulesSort()),
  "tax-folder": centre(taxFolder()),
  "archive-box": centre(archiveBox()),
};

/** Every mark's name, in the order of the set. */
export const LEDGER_MARK_NAMES = Object.keys(MARKS) as LedgerMarkName[];

/** Keeps older engines from putting a decorative drawing in the tab order. Solid's SVG types do not list the
 * attribute, so it is spread in. */
const NOT_FOCUSABLE = { focusable: "false" };

const TOKEN: Record<Exclude<Fill | Stroke, "hatch" | "none">, string> = {
  paper: "var(--rt-paper)",
  well: "var(--rt-well)",
  ink: "var(--rt-ink)",
  muted: "var(--rt-muted)",
};

/** A small isometric drawing in the ledger's own material (ruled paper, ink, a square seal) for a moment
 * worth marking: a list that is done, a book that balances, a place ready for its first thing. It is drawn
 * in the theme's paper, well, ink and grey, never in orange, and it is decoration: hidden from assistive
 * technology, since the words beside it say everything. */
export function LedgerMark(props: LedgerMarkProps): JSX.Element {
  const hatch = `rt-lm-hatch-${createUniqueId()}`;
  const parts = createMemo(() => MARKS[props.name]);
  const paint = (fill: Fill) =>
    fill === "none" ? "none" : fill === "hatch" ? `url(#${hatch})` : TOKEN[fill];
  return (
    <svg
      class={props.class ? `rt-ledger-mark ${props.class}` : "rt-ledger-mark"}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      width={props.size ?? VIEW}
      height={props.size ?? VIEW}
      style={props.size ? { "--rt-mark-size": `${props.size}px` } : undefined}
      aria-hidden="true"
      {...NOT_FOCUSABLE}
      data-mark={props.name}
      fill-rule="evenodd"
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      <defs>
        <pattern
          id={hatch}
          width="3"
          height="3"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="3" height="3" style={{ fill: TOKEN.paper }} />
          <path d="M0 0V3" style={{ stroke: TOKEN.muted, "stroke-width": "0.75" }} />
        </pattern>
      </defs>
      <For each={parts()}>
        {(part) => (
          <path
            d={part.d}
            style={{
              fill: paint(part.fill),
              stroke: part.stroke === "none" ? "none" : TOKEN[part.stroke],
              "stroke-width": String(part.width),
            }}
          />
        )}
      </For>
    </svg>
  );
}
