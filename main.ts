// Entry for make.fun "One Image: The Fridge at 3 A.M.".
// Scene: the great egg escape. At 3 a.m. one egg rappels out of the carton on a rope of
// linked sausages while the fridge bulb sweeps over it like a prison searchlight and the
// milk-carton guard sleeps. Everything is drawn here with signed-distance shapes and
// written as a PNG with node:zlib; no network, no assets, no dependencies.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024, H = 1024;
type RGB = [number, number, number];
type Paint = RGB | ((x: number, y: number) => RGB);
type Shape = { d: (x: number, y: number) => number; bb: [number, number, number, number] };

// ---------- raster: float RGB canvas with SDF coverage anti-aliasing ----------
const px = new Float32Array(W * H * 3);

function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function fill(s: Shape, paint: Paint, alpha = 1) {
  const x0 = Math.max(0, Math.floor(s.bb[0] - 2)), y0 = Math.max(0, Math.floor(s.bb[1] - 2));
  const x1 = Math.min(W - 1, Math.ceil(s.bb[2] + 2)), y1 = Math.min(H - 1, Math.ceil(s.bb[3] + 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cy = y + 0.5;
      const cov = Math.min(1, Math.max(0, 0.5 - s.d(cx, cy))) * alpha;
      if (cov <= 0) continue;
      const c = typeof paint === "function" ? paint(cx, cy) : paint;
      const i = (y * W + x) * 3;
      px[i] += (c[0] - px[i]) * cov;
      px[i + 1] += (c[1] - px[i + 1]) * cov;
      px[i + 2] += (c[2] - px[i + 2]) * cov;
    }
  }
}

// ---------- shapes ----------
const circle = (cx: number, cy: number, r: number): Shape => ({
  d: (x, y) => Math.hypot(x - cx, y - cy) - r,
  bb: [cx - r, cy - r, cx + r, cy + r],
});

// Ellipse distance (Inigo Quilez's cheap approximation), optionally rotated.
const ellipse = (cx: number, cy: number, rx: number, ry: number, rot = 0): Shape => {
  const c = Math.cos(rot), s = Math.sin(rot), m = Math.max(rx, ry);
  return {
    d: (x, y) => {
      const dx = x - cx, dy = y - cy;
      const u = dx * c + dy * s, v = -dx * s + dy * c;
      const k0 = Math.hypot(u / rx, v / ry), k1 = Math.hypot(u / (rx * rx), v / (ry * ry));
      return k1 === 0 ? -Math.min(rx, ry) : (k0 * (k0 - 1)) / k1;
    },
    bb: [cx - m, cy - m, cx + m, cy + m],
  };
};

// Egg: narrower, taller top half; rounder bottom half.
const egg = (cx: number, cy: number, rx: number, ryTop: number, ryBot: number, rot = 0): Shape => {
  const top = ellipse(cx, cy, rx * 0.94, ryTop, rot), bot = ellipse(cx, cy, rx, ryBot, rot);
  const c = Math.cos(rot), s = Math.sin(rot), m = Math.max(rx, ryTop, ryBot);
  return {
    d: (x, y) => (-(x - cx) * s + (y - cy) * c < 0 ? top.d(x, y) : bot.d(x, y)),
    bb: [cx - m, cy - m, cx + m, cy + m],
  };
};

const rrect = (x0: number, y0: number, x1: number, y1: number, r: number): Shape => {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2 - r, hh = (y1 - y0) / 2 - r;
  return {
    d: (x, y) => {
      const qx = Math.abs(x - cx) - hw, qy = Math.abs(y - cy) - hh;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    },
    bb: [x0, y0, x1, y1],
  };
};

const seg = (ax: number, ay: number, bx: number, by: number, r: number): Shape => ({
  d: (x, y) => {
    const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
    const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
    return Math.hypot(pax - bax * h, pay - bay * h) - r;
  },
  bb: [Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r],
});

const poly = (pts: number[][]): Shape => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return {
    d: (x, y) => {
      let d = Infinity, sgn = 1;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [vx, vy] = pts[i], [wx, wy] = pts[j];
        const ex = wx - vx, ey = wy - vy, qx = x - vx, qy = y - vy;
        const h = Math.min(1, Math.max(0, (qx * ex + qy * ey) / (ex * ex + ey * ey)));
        d = Math.min(d, Math.hypot(qx - ex * h, qy - ey * h));
        const a = y >= vy, b = y < wy, c = ex * qy > ey * qx;
        if ((a && b && c) || (!a && !b && !c)) sgn = -sgn;
      }
      return sgn * d;
    },
    bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
  };
};

// Arc stroke: ring of radius r, thickness w, kept where the angle lies in [a0, a1].
const arc = (cx: number, cy: number, r: number, w: number, a0: number, a1: number): Shape => ({
  d: (x, y) => {
    const a = Math.atan2(y - cy, x - cx);
    const inside = a >= a0 && a <= a1;
    if (inside) return Math.abs(Math.hypot(x - cx, y - cy) - r) - w;
    const e0 = Math.hypot(x - cx - r * Math.cos(a0), y - cy - r * Math.sin(a0));
    const e1 = Math.hypot(x - cx - r * Math.cos(a1), y - cy - r * Math.sin(a1));
    return Math.min(e0, e1) - w;
  },
  bb: [cx - r - w, cy - r - w, cx + r + w, cy + r + w],
});

const inter = (a: Shape, b: Shape): Shape => ({ d: (x, y) => Math.max(a.d(x, y), b.d(x, y)), bb: a.bb });
const grow = (a: Shape, w: number): Shape => ({
  d: (x, y) => a.d(x, y) - w,
  bb: [a.bb[0] - w, a.bb[1] - w, a.bb[2] + w, a.bb[3] + w],
});
// Horizontal bands (inmate stripes) of period p starting at y0, clipped to a shape below y0.
const stripes = (a: Shape, y0: number, p: number): Shape => ({
  d: (x, y) => {
    const m = (((y - y0) % p) + p) % p;
    const band = Math.abs(m - p * 0.75) - p * 0.25;
    return Math.max(a.d(x, y), band, y0 - y);
  },
  bb: a.bb,
});
// Ink outline then body: keeps characters readable inside the bright beam.
function outlined(s: Shape, body: Paint, ink = 3.5) {
  fill(grow(s, ink), hex("#1c140c"));
  fill(s, body);
}

// ---------- palette ----------
const C = {
  night: hex("#0b1024"), counter: hex("#141a33"), fridgeBody: hex("#c9d2de"),
  wall: hex("#e9eef4"), side: hex("#cfd8e3"), shelf: hex("#bfe3ec"), shelfEdge: hex("#8fc3d3"),
  egg: hex("#f6e7cf"), eggShade: hex("#e2c9a6"), carton: hex("#b8a58a"), cartonDark: hex("#97856c"),
  sausage: hex("#d06a52"), sausageHi: hex("#f3a189"), ink: hex("#22180f"), white: hex("#ffffff"),
  milk: hex("#f4f7fb"), milkBlue: hex("#3d7fd6"), cap: hex("#1d2b57"), badge: hex("#f2c14e"),
  lettuce: hex("#6fb550"), lettuceDark: hex("#4b8a35"), tomato: hex("#e2452f"), crisper: hex("#d7ecf2"),
  jar: hex("#7a9a3c"), lid: hex("#c0392b"),
};

// ---------- scene ----------
const IN = { x0: 170, y0: 40, x1: 994, y1: 1000 }; // fridge interior opening
const SHELF1 = 372, SHELF2 = 700;
const BULB = { x: 312, y: 84 };
const RUNNER = { x: 600, y: 560 }; // the escaping egg: focal point of the beam

function kitchen() {
  fill(rrect(0, 0, W, H, 0), C.night);
  // fridge body frame around the interior
  fill(rrect(IN.x0 - 34, 0, W, H, 0), C.fridgeBody);
  // wall clock at 3:00 in the dark kitchen
  const cx = 84, cy = 150, r = 52;
  fill(circle(cx, cy, r + 6), hex("#2b3358"));
  fill(circle(cx, cy, r), hex("#e8e4d8"));
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    fill(seg(cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10), cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4), k % 3 ? 1.2 : 2.4), C.ink);
  }
  fill(seg(cx, cy, cx + 28, cy, 4.5), C.ink); // hour hand on the 3
  fill(seg(cx, cy, cx, cy - 40, 3), C.ink); // minute hand on the 12
  fill(circle(cx, cy, 5), C.lid);
  // moon through a dark window under the clock
  fill(rrect(22, 290, 146, 470, 6), hex("#1a2246"));
  fill(circle(98, 340, 22), hex("#f3efd2"));
  fill(circle(110, 332, 20), hex("#1a2246"));
  fill(seg(84, 290, 84, 470, 3), C.counter);
  fill(seg(22, 380, 146, 380, 3), C.counter);
  // counter
  fill(rrect(0, 760, IN.x0 - 34, H, 0), C.counter);
}

function interior() {
  const { x0, y0, x1, y1 } = IN, inset = 56;
  fill(rrect(x0, y0, x1, y1, 18), C.side);
  fill(rrect(x0 + inset, y0 + inset, x1 - inset, y1 - inset, 8), C.wall);
  // perspective seams of the side walls
  fill(seg(x0 + 4, y0 + 4, x0 + inset, y0 + inset, 2), hex("#b5c0cd"));
  fill(seg(x1 - 4, y0 + 4, x1 - inset, y0 + inset, 2), hex("#b5c0cd"));
  fill(seg(x0 + 4, y1 - 4, x0 + inset, y1 - inset, 2), hex("#b5c0cd"));
  fill(seg(x1 - 4, y1 - 4, x1 - inset, y1 - inset, 2), hex("#b5c0cd"));
  // bulb housing and bulb
  fill(rrect(BULB.x - 46, y0, BULB.x + 46, BULB.y - 10, 10), hex("#aab6c4"));
  fill(circle(BULB.x, BULB.y + 6, 22), hex("#fff6d8"));
}

function shelf(y: number) {
  const { x0, x1 } = IN;
  fill(poly([[x0 + 2, y + 18], [x0 + 56, y - 26], [x1 - 56, y - 26], [x1 - 2, y + 18]]), C.shelf, 0.55);
  fill(rrect(x0 + 2, y + 12, x1 - 2, y + 30, 4), C.shelfEdge);
  fill(rrect(x0 + 2, y + 12, x1 - 2, y + 16, 2), hex("#e8fbff"));
}

function face(cx: number, cy: number, s: number, look: [number, number], mood: "scared" | "watch" | "sleep") {
  const ex = 13 * s, ey = -6 * s;
  for (const side of [-1, 1]) {
    const x = cx + side * ex;
    if (mood === "sleep") {
      fill(arc(x, cy + ey - 2 * s, 8 * s, 1.8 * s, 0.25, Math.PI - 0.25), C.ink);
      continue;
    }
    const r = mood === "scared" ? 10 * s : 8 * s;
    outlined(ellipse(x, cy + ey, r, r * 1.15), C.white, 1.6 * s);
    fill(circle(x + look[0] * r * 0.45, cy + ey + look[1] * r * 0.45, r * 0.5), C.ink);
    // brows: scared = raised and tilted up in the middle
    const by = cy + ey - r * 1.5;
    fill(seg(x - side * 2 * s, by - (mood === "scared" ? 4 * s : 0), x + side * 9 * s, by + (mood === "scared" ? 2 * s : 0), 1.8 * s), C.ink);
  }
  if (mood === "scared") fill(ellipse(cx, cy + 14 * s, 5 * s, 7 * s), C.ink);
  else if (mood === "watch") fill(seg(cx - 5 * s, cy + 12 * s, cx + 5 * s, cy + 12 * s, 1.6 * s), C.ink);
}

// An inmate egg: outlined shell, black prison stripes on the lower half, face on top.
function eggChar(cx: number, cy: number, s: number, look: [number, number], mood: "scared" | "watch") {
  const body = egg(cx, cy, 34 * s, 50 * s, 46 * s);
  outlined(body, C.egg, 3 * s);
  fill(inter(body, circle(cx + 30 * s, cy + 26 * s, 40 * s)), C.eggShade, 0.6);
  fill(stripes(body, cy + 2 * s, 15 * s), hex("#26221e"));
  face(cx, cy - 22 * s, s, look, mood);
}

function cartonScene() {
  // open lid leaning back against the wall
  fill(poly([[400, 200], [740, 200], [760, 306], [384, 306]]), C.cartonDark);
  for (let k = 0; k < 6; k++) fill(ellipse(426 + k * 60, 250, 22, 16), C.carton, 0.7);
  // six-cup carton: five inmates watching the runner, one empty cup where the rope is tied
  CUPS.forEach((x, k) => {
    if (k === EMPTY_CUP) return;
    eggChar(x, 270, 0.82, [0.8, 0.6], k === 2 ? "scared" : "watch");
  });
  // carton tray with cups
  fill(rrect(388, 318, 756, SHELF1 + 2, 10), C.carton);
  for (const x of CUPS) fill(ellipse(x, 322, 26, 8), C.cartonDark);
  fill(ellipse(CUPS[EMPTY_CUP], 322, 26, 8), hex("#5e5040"));
}
const CUPS = [422, 482, 542, 602, 662, 722];
const EMPTY_CUP = 4;

function sausageRope(): [number, number] {
  // links hang from the empty cup, over the shelf edge, down toward the runner
  const pts: [number, number][] = [];
  const top: [number, number] = [CUPS[EMPTY_CUP], 326];
  const n = 3;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    pts.push([top[0] + (RUNNER.x + 4 - top[0]) * t + Math.sin(t * Math.PI) * 30, top[1] + (RUNNER.y - 100 - top[1]) * t]);
  }
  // three distinct sausages (about 42x24 px each): each body stops short of the joint, leaving a
  // visible gap where a thin pinched casing twist joins it to the next
  const r = 12, gap = 4;
  for (let k = 0; k < n; k++) {
    const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    const e = r + gap; // sausage capsule ends this far from each joint
    const sx = ax + ux * e, sy = ay + uy * e, tx = bx - ux * e, ty = by - uy * e;
    if (k > 0) outlined(seg(ax, ay, sx, sy, 2.2), hex("#a4492f"), 1.5); // twist out of the joint
    if (k < n - 1) outlined(seg(tx, ty, bx, by, 2.2), hex("#a4492f"), 1.5);
    outlined(seg(sx, sy, tx, ty, r), C.sausage, 3);
    fill(seg(sx - uy * 4, sy + ux * 4 - 2, tx - uy * 4, ty + ux * 4 - 2, 3), C.sausageHi, 0.9);
  }
  for (let k = 1; k < n; k++) outlined(ellipse(pts[k][0], pts[k][1], 4, 3), hex("#a4492f"), 1.5);
  return pts[n];
}

function runner(rope: [number, number]) {
  const { x, y } = RUNNER;
  // cast shadow on the back wall, thrown down-right along the beam
  fill(egg(x + 34, y + 44, 46, 62, 60), hex("#3a3a44"), 0.28);
  fill(seg(x + 34, y - 10, rope[0] + 34, rope[1] + 40, 8), hex("#3a3a44"), 0.2);
  // legs dangling, arms up gripping the last sausage link
  outlined(seg(x - 16, y + 44, x - 28, y + 96, 5), C.egg, 3);
  outlined(seg(x + 16, y + 44, x + 32, y + 92, 5), C.egg, 3);
  fill(ellipse(x - 30, y + 100, 12, 7), C.ink);
  fill(ellipse(x + 35, y + 96, 12, 7), C.ink);
  outlined(seg(x - 26, y - 20, rope[0] - 10, rope[1] + 8, 5.5), C.egg, 3);
  outlined(seg(x + 26, y - 20, rope[0] + 10, rope[1] + 8, 5.5), C.egg, 3);
  const body = egg(x, y, 44, 60, 58);
  outlined(body, C.egg, 4);
  fill(inter(body, circle(x + 40, y + 34, 50)), C.eggShade, 0.6);
  fill(stripes(body, y + 2, 17), hex("#26221e"));
  outlined(circle(rope[0] - 10, rope[1] + 8, 9), C.egg, 3);
  outlined(circle(rope[0] + 10, rope[1] + 8, 9), C.egg, 3);
  face(x, y - 26, 1.3, [-0.6, -0.7], "scared"); // eyes up into the light: caught
}

function guard() {
  // milk carton guard, asleep on duty in the shadow, middle shelf left
  const x0 = 250, x1 = 370, top = 470, bot = SHELF2 + 6;
  const mid = (x0 + x1) / 2;
  // gable-top carton: roof, spout and fold line stay visible
  outlined(poly([[x0, top + 40], [mid, top], [x1, top + 40], [x1, bot], [x0, bot]]), C.milk, 3);
  outlined(rrect(mid - 7, top - 16, mid + 7, top + 4, 2), C.milkBlue, 2.5);
  fill(seg(x0, top + 40, x1, top + 40, 1.6), hex("#9aa7b8"));
  // blue band lettered MILK, plus cow spots
  fill(rrect(x0, top + 150, x1, top + 184, 0), C.milkBlue);
  const L = (ax: number, ay: number, bx: number, by: number) => fill(seg(ax, ay, bx, by, 2.6), C.white);
  const lx = mid - 38, ly0 = top + 158, ly1 = top + 176;
  L(lx, ly1, lx, ly0); L(lx, ly0, lx + 7, ly0 + 9); L(lx + 7, ly0 + 9, lx + 14, ly0); L(lx + 14, ly0, lx + 14, ly1); // M
  L(lx + 25, ly0, lx + 25, ly1); // I
  L(lx + 36, ly0, lx + 36, ly1); L(lx + 36, ly1, lx + 48, ly1); // L
  L(lx + 58, ly0, lx + 58, ly1); L(lx + 58, ly0 + 10, lx + 70, ly0); L(lx + 61, ly0 + 8, lx + 70, ly1); // K
  for (const [sx, sy, rx, ry, a] of [[268, 532, 10, 7, 0.4], [356, 548, 8, 11, -0.3], [272, 676, 12, 8, 0.2], [348, 684, 9, 7, -0.5]]) {
    fill(ellipse(sx, sy, rx, ry, a), hex("#2a2a30"));
  }
  // small police cap tilted onto the left roof slope, so the gable peak and spout show
  const rot = (pts: number[][], cx: number, cy: number, a: number) =>
    pts.map(([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]);
  const ccx = x0 + 24, ccy = top + 20, tilt = -0.42;
  outlined(poly(rot([[ccx - 28, ccy + 8], [ccx - 22, ccy - 18], [ccx + 22, ccy - 18], [ccx + 28, ccy + 8]], ccx, ccy, tilt)), C.cap, 2);
  outlined(poly(rot([[ccx - 36, ccy + 6], [ccx + 36, ccy + 6], [ccx + 36, ccy + 15], [ccx - 36, ccy + 15]], ccx, ccy, tilt)), hex("#111a38"), 2);
  const [bx0, by0] = rot([[ccx, ccy - 6]], ccx, ccy, tilt)[0];
  fill(circle(bx0, by0, 6), C.badge);
  face(mid, top + 100, 1.3, [0, 0], "sleep");
  fill(ellipse(mid, top + 126, 9, 4), C.ink); // snore mouth
  // Z z z drifting up
  const z = (x: number, y: number, s: number) => {
    fill(seg(x, y, x + s, y, s * 0.12), hex("#8aa0c8"));
    fill(seg(x + s, y, x, y + s, s * 0.12), hex("#8aa0c8"));
    fill(seg(x, y + s, x + s, y + s, s * 0.12), hex("#8aa0c8"));
  };
  z(378, 450, 28); z(412, 424, 20); z(440, 408, 14); // kept below shelf 1's front edge (y 402)
}

function crisper() {
  const { x0, x1 } = IN;
  fill(rrect(x0 + 40, SHELF2 + 60, x1 - 40, IN.y1 - 30, 14), C.crisper, 0.9);
  // cabbage with leaf veins, two tomatoes with green stems
  outlined(circle(390, 836, 72), C.lettuceDark, 3);
  outlined(circle(450, 806, 62), C.lettuce, 3);
  for (const a of [-2.4, -1.6, -0.8]) fill(arc(450 + Math.cos(a) * 70, 806 + Math.sin(a) * 70, 56, 2, a + Math.PI - 0.5, a + Math.PI + 0.5), C.lettuceDark);
  for (const [tx, ty, tr] of [[700, 846, 46], [782, 866, 40]]) {
    outlined(circle(tx, ty, tr), C.tomato, 3);
    fill(ellipse(tx - tr * 0.35, ty - tr * 0.35, tr * 0.25, tr * 0.15, -0.6), hex("#ff9a85"), 0.8);
    for (const a of [-0.6, 0, 0.6]) fill(seg(tx, ty - tr + 2, tx + Math.sin(a) * 16, ty - tr + 2 - Math.cos(a) * 6, 3), C.lettuceDark);
  }
  fill(rrect(x0 + 40, SHELF2 + 120, x1 - 40, IN.y1 - 30, 14), hex("#e9f6fa"), 0.55);
  fill(rrect(x0 + 380, SHELF2 + 150, x1 - 380, SHELF2 + 170, 8), hex("#a9c9d3"));
}

function props() {
  // pickle jar on the middle shelf right, with pickles floating inside
  outlined(rrect(800, 560, 910, SHELF2 + 6, 16), hex("#9fc06a"), 3);
  for (const [px0, py0, a] of [[828, 630, 0.3], [870, 610, -0.2], [850, 668, 0.1], [884, 662, -0.4]]) {
    fill(seg(px0 - Math.sin(a) * 22, py0 - Math.cos(a) * 22, px0 + Math.sin(a) * 22, py0 + Math.cos(a) * 22, 11), C.jar);
  }
  fill(rrect(812, 576, 826, 690, 6), hex("#e6f5cc"), 0.45);
  outlined(rrect(806, 538, 904, 566, 6), C.lid, 3);
  // butter dish on the top shelf left
  fill(rrect(250, 316, 350, SHELF1 + 2, 8), hex("#f3d36b"));
  fill(rrect(240, 340, 360, SHELF1 + 4, 6), hex("#e5e9ef"));
}

// ---------- light: bulb as searchlight swept onto the runner ----------
function light() {
  const dirx = RUNNER.x - BULB.x, diry = RUNNER.y - BULB.y, dl = Math.hypot(dirx, diry);
  const ux = dirx / dl, uy = diry / dl;
  const coneCos = Math.cos(0.15), edgeCos = Math.cos(0.2);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      const inside = x >= IN.x0 && x <= IN.x1 && y >= IN.y0 && y <= IN.y1;
      const vx = x - BULB.x, vy = y - BULB.y, vl = Math.hypot(vx, vy) || 1;
      const cosA = (vx * ux + vy * uy) / vl;
      let cone = cosA <= edgeCos ? 0 : cosA >= coneCos ? 1 : (cosA - edgeCos) / (coneCos - edgeCos);
      cone = cone * cone * (3 - 2 * cone);
      const spot = Math.exp(-((x - RUNNER.x) ** 2 + (y - RUNNER.y) ** 2) / (2 * 150 * 150));
      const near = Math.exp(-(vl * vl) / (2 * 220 * 220));
      const k = inside ? 0.3 + 0.5 * cone + 0.22 * spot + 0.2 * near : 0.8;
      const r = inside ? 0.55 + 0.45 * Math.min(1, cone + near) : 0.6;
      px[i] *= Math.min(1.25, k * (r * 1.06 + (1 - r) * 0.7));
      px[i + 1] *= Math.min(1.2, k * (r * 1.0 + (1 - r) * 0.8));
      px[i + 2] *= Math.min(1.2, k * (r * 0.86 + (1 - r) * 1.15));
      // visible haze in the beam and the bulb's glow
      if (inside) {
        const haze = 0.05 * cone * Math.min(1, vl / 120);
        const glow = 0.85 * Math.exp(-(vl * vl) / (2 * 34 * 34));
        px[i] += haze + glow; px[i + 1] += haze * 0.92 + glow * 0.95; px[i + 2] += haze * 0.7 + glow * 0.75;
      }
    }
  }
}

// ---------- PNG ----------
function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const CRC = crcTable();
function chunk(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  let c = 0xffffffff;
  for (const b of Buffer.concat([head.subarray(4), data])) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([head, data, tail]);
}

function encodePNG(): Buffer {
  const stride = W * 3, raw = Buffer.alloc((stride + 1) * H);
  const rows: Uint8Array[] = [];
  for (let y = 0; y < H; y++) {
    const row = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) row[i] = Math.round(Math.min(1, Math.max(0, px[y * stride + i])) * 255);
    rows.push(row);
  }
  // per row, keep the filter (None/Sub/Up/Paeth) with the smallest absolute sum
  for (let y = 0; y < H; y++) {
    const cur = rows[y], prev = y ? rows[y - 1] : new Uint8Array(stride);
    let best = 0, bestSum = Infinity, bestRow = cur;
    for (const f of [0, 1, 2, 4]) {
      const out = new Uint8Array(stride);
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= 3 ? cur[i - 3] : 0, b = prev[i], c = i >= 3 ? prev[i - 3] : 0;
        let p = 0;
        if (f === 1) p = a;
        else if (f === 2) p = b;
        else if (f === 4) {
          const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
          p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (cur[i] - p) & 255;
        out[i] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) { bestSum = sum; best = f; bestRow = out; }
    }
    raw[y * (stride + 1)] = best;
    raw.set(bestRow, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------- main ----------
kitchen();
interior();
shelf(SHELF1);
props();
cartonScene();
shelf(SHELF2);
guard();
const ropeEnd = sausageRope();
runner(ropeEnd);
crisper();
light();

const png = encodePNG();
if (png.length > 1_048_576) throw new Error(`PNG too large: ${png.length} bytes`);
const outDir = process.env.OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${W}x${H} PNG, ${png.length} bytes, to ${join(outDir, "entry.png")}`);
