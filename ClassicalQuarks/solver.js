'use strict';

/* ---------------------------------------------------------------------------
   Shortest colour-singlet string networks.

   Potential: V = sigma * L, where L is the total length of the shortest
   colour-singlet network spanning the quarks. A network is a partition of the
   quarks into singlet clusters, each cluster a tree of strings whose free
   junctions sit at their Steiner points (120 degrees everywhere, or collapsed
   onto a quark once its angle passes 120).

   Two solvers share one interface:

     FullSolver    up to six quarks. The fusion rules (3 x 3bar -> 1 ends a
                   string, 3 x 3 -> 3bar and 3bar x 3bar -> 3 make junctions)
                   generate every topology of every cluster; all are relaxed.
     PlasmaSolver  up to thirty. Clusters are mesons, (anti)baryons and
                   tetraquarks, whose lengths have closed forms. Dual prices
                   prove almost all of the thousands of clusters irrelevant,
                   so only a short list is evaluated each step -- and the
                   answer is still the exact minimum over those clusters.

   Both keep quarks and junctions in one coordinate array `xy`: nodes 0..n-1 are
   the quarks, later ones the junctions, so a string is just a pair of indices.
--------------------------------------------------------------------------- */

const BAR = '̄'; // combining macron, for antiquark labels
const FULL_MAX = 6;   // largest system for which every topology is kept
const KBEST = 3;      // the winning network and its runners-up
const SQRT3 = Math.sqrt(3);

const mod3 = (v) => ((v % 3) + 3) % 3;
const lowBit = (mask) => 31 - Math.clz32(mask & -mask);

/* ------------------------------ geometry ------------------------------ */

const P = { x: 0, y: 0 }; // fermatPoint's answer

// Fermat-Torricelli point of a triangle: the point whose summed distance to the
// corners is least. A corner whose angle reaches 120 degrees is that point;
// otherwise it is the first isogonic centre, the one the Napoleon-triangle
// construction picks out. In barycentric form its weights are a/sin(A+60) : ...,
// which reduce to 1/(2*area + sqrt3 * (AB.AC)) : ... with no trigonometry.
// Coincident corners fall into the first branch by themselves.
function fermatPoint(ax, ay, bx, by, cx, cy) {
    const ux = bx - ax, uy = by - ay, vx = cx - ax, vy = cy - ay;
    const c2 = ux * ux + uy * uy, b2 = vx * vx + vy * vy;
    const dA = ux * vx + uy * vy, dB = c2 - dA, dC = b2 - dA; // dot products at each corner
    const a2 = dB + dC;
    if (dA <= 0 && 4 * dA * dA >= b2 * c2) { P.x = ax; P.y = ay; return; }
    if (dB <= 0 && 4 * dB * dB >= a2 * c2) { P.x = bx; P.y = by; return; }
    if (dC <= 0 && 4 * dC * dC >= a2 * b2) { P.x = cx; P.y = cy; return; }
    const K = Math.abs(ux * vy - uy * vx);
    const wA = 1 / (K + SQRT3 * dA), wB = 1 / (K + SQRT3 * dB), wC = 1 / (K + SQRT3 * dC);
    const w = wA + wB + wC;
    P.x = (wA * ax + wB * bx + wC * cx) / w;
    P.y = (wA * ay + wB * by + wC * cy) / w;
}

// Length of the Y through that point, without finding the point.
function yLength(ax, ay, bx, by, cx, cy) {
    const ux = bx - ax, uy = by - ay, vx = cx - ax, vy = cy - ay;
    const c2 = ux * ux + uy * uy, b2 = vx * vx + vy * vy;
    const dA = ux * vx + uy * vy, dB = c2 - dA, dC = b2 - dA;
    const a2 = Math.max(dB + dC, 0);
    if (dA <= 0 && 4 * dA * dA >= b2 * c2) return Math.sqrt(b2) + Math.sqrt(c2);
    if (dB <= 0 && 4 * dB * dB >= a2 * c2) return Math.sqrt(a2) + Math.sqrt(c2);
    if (dC <= 0 && 4 * dC * dC >= a2 * b2) return Math.sqrt(a2) + Math.sqrt(b2);
    return Math.sqrt((a2 + b2 + c2) / 2 + SQRT3 * Math.abs(ux * vy - uy * vx));
}

const dist = (xy, a, b) => {
    const dx = xy[2 * a] - xy[2 * b], dy = xy[2 * a + 1] - xy[2 * b + 1];
    return Math.sqrt(dx * dx + dy * dy);
};
const yLen = (xy, a, b, c) =>
    yLength(xy[2 * a], xy[2 * a + 1], xy[2 * b], xy[2 * b + 1], xy[2 * c], xy[2 * c + 1]);

const HH = { ax: 0, ay: 0, bx: 0, by: 0, pinned: -1 }; // doubleY's junctions

// Double-Y joining p,q (one junction) to r,s (the other), by Melzak's
// construction: replace each pair by the apex of an equilateral triangle built
// on it, and the tree is as long as the apexes are apart. The junctions are
// where that line crosses the triangles' circumcircles.
//
// When the construction degenerates one junction sits on a quark, leaving a
// string plus a Y; those four cases are tried in turn. (Both junctions could
// also merge into a cross, but a cross is never shorter than two mesons.)
// Whatever is returned is the length of a real network.
function doubleY(xy, p, q, r, s) {
    const px = xy[2 * p], py = xy[2 * p + 1], qx = xy[2 * q], qy = xy[2 * q + 1];
    const rx = xy[2 * r], ry = xy[2 * r + 1], sx = xy[2 * s], sy = xy[2 * s + 1];
    const mx = (px + qx) / 2, my = (py + qy) / 2, nx = (rx + sx) / 2, ny = (ry + sy) / 2;
    const hx = (py - qy) * SQRT3 / 2, hy = (qx - px) * SQRT3 / 2;
    const kx = (ry - sy) * SQRT3 / 2, ky = (sx - rx) * SQRT3 / 2;

    let best = -1, si = 1, sj = 1;
    for (let i = -1; i <= 1; i += 2) {
        for (let j = -1; j <= 1; j += 2) {
            const dx = nx + j * kx - mx - i * hx, dy = ny + j * ky - my - i * hy;
            const d2 = dx * dx + dy * dy;
            if (d2 > best) { best = d2; si = i; sj = j; }
        }
    }
    const span = Math.sqrt(best);
    const ex = mx + si * hx, ey = my + si * hy, fx = nx + sj * kx, fy = ny + sj * ky;
    const ux = span > 0 ? (fx - ex) / span : 0, uy = span > 0 ? (fy - ey) / span : 0;
    const a = -4 / 3 * si * (ux * hx + uy * hy), b = -4 / 3 * sj * (ux * kx + uy * ky);
    HH.ax = ex + a * ux; HH.ay = ey + a * uy;
    HH.bx = fx + b * ux; HH.by = fy + b * uy;
    HH.pinned = -1;
    const len = (x1, y1, x2, y2) => Math.sqrt((x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2));
    let L = len(HH.ax, HH.ay, px, py) + len(HH.ax, HH.ay, qx, qy)
        + len(HH.ax, HH.ay, HH.bx, HH.by)
        + len(HH.bx, HH.by, rx, ry) + len(HH.bx, HH.by, sx, sy);
    if (L <= span + 1e-10) return L;

    const pq = len(px, py, qx, qy), rs = len(rx, ry, sx, sy);
    let v = pq + yLength(px, py, rx, ry, sx, sy);
    if (v < L) { L = v; HH.pinned = 0; }
    v = pq + yLength(qx, qy, rx, ry, sx, sy);
    if (v < L) { L = v; HH.pinned = 1; }
    v = rs + yLength(rx, ry, px, py, qx, qy);
    if (v < L) { L = v; HH.pinned = 2; }
    v = rs + yLength(sx, sy, px, py, qx, qy);
    if (v < L) { L = v; HH.pinned = 3; }
    return L;
}

/* ------------------------------ topologies ------------------------------ */

const KINDS = {
    '1,1': 'meson', '3,0': 'baryon', '0,3': 'antibaryon', '2,2': 'tetraquark',
    '4,1': 'pentaquark', '1,4': 'antipentaquark', '3,3': 'hexaquark',
    '6,0': 'dibaryon', '0,6': 'antidibaryon',
};

// A tree of strings. Every quark is a leaf and every junction, numbered from
// node j0 up, joins exactly three strings.
function makeTopology(edges, n, j0, nJ, kind) {
    const jn = new Int32Array(3 * nJ), fill = new Int32Array(nJ);
    const leaves = [], leafTo = [];
    const link = (a, b) => {
        if (a < n) { leaves.push(a); leafTo.push(b); }
        else jn[3 * (a - j0) + fill[a - j0]++] = b;
    };
    for (let e = 0; e < edges.length; e += 2) {
        link(edges[e], edges[e + 1]);
        link(edges[e + 1], edges[e]);
    }
    return { edges, jn, j0, nJ, leaves, leafTo, kind, size: leaves.length, seeds: null, L: 0, key: 0, flashUntil: 0 };
}

// every way of cutting a set into two non-empty halves (unordered)
function splits(set) {
    const out = [];
    for (let mask = 1; mask < (1 << set.length) - 1; mask += 2) { // set[0] always in a
        const a = [], b = [];
        for (let i = 0; i < set.length; i++) ((mask >> i) & 1 ? a : b).push(set[i]);
        out.push([a, b]);
    }
    return out;
}

// All fusion trees spanning `set` with one string left free. Each carries a
// colour charge (+1 = 3, -1 = 3bar). A tree is a quark index, or a pair of
// trees meeting at a junction.
function subtrees(set, charges) {
    if (set.length === 1) return [{ charge: charges[set[0]], tree: set[0] }];
    const out = [];
    for (const [a, b] of splits(set)) {
        const right = subtrees(b, charges);
        for (const ta of subtrees(a, charges)) {
            for (const tb of right) { // only 3 x 3 or 3bar x 3bar fuse
                if (ta.charge === tb.charge) out.push({ charge: -ta.charge, tree: [ta.tree, tb.tree] });
            }
        }
    }
    return out;
}

// Every connected singlet on `set`. Rooting the tree at the first quark's own
// string lists each unrooted tree exactly once.
function clusterTrees(set, charges) {
    return subtrees(set.slice(1), charges)
        .filter((t) => t.charge === -charges[set[0]])
        .map((t) => [set[0], t.tree]);
}

/* ------------------------------ exact cover ------------------------------ */

// The KBEST cheapest ways of covering all n quarks with disjoint items, by
// branch and bound. Item costs must be non-negative. `limit` is an exclusive
// ceiling on the total cost.
class Cover {
    constructor(n) {
        this.n = n;
        this.full = (1 << n) - 1;
        this.buckets = Array.from({ length: n }, () => []);
        this.path = new Int32Array(n);
        this.found = []; // [{ cost, items }], cheapest first
    }

    // every item is filed under each of its quarks
    load(masks, count) {
        for (const b of this.buckets) b.length = 0;
        for (let k = 0; k < count; k++) {
            for (let m = masks[k]; m; m &= m - 1) this.buckets[lowBit(m)].push(k);
        }
        this.masks = masks;
    }

    solve(costs, keep, limit) {
        this.costs = costs;
        this.keep = keep;
        this.limit = limit;
        this.found = [];
        for (const b of this.buckets) { // insertion sort: nearly sorted from last time
            for (let i = 1; i < b.length; i++) {
                const k = b[i], c = costs[k];
                let j = i - 1;
                while (j >= 0 && costs[b[j]] > c) { b[j + 1] = b[j]; j--; }
                b[j + 1] = k;
            }
        }
        this.descend(this.full, 0, 0);
        return this.found;
    }

    descend(left, cost, depth) {
        if (!left) {
            const f = this.found;
            let p = f.length;
            while (p > 0 && f[p - 1].cost > cost) p--;
            // in a fixed order, so that equal networks compare equal
            const items = Array.from(this.path.subarray(0, depth))
                .sort((a, b) => lowBit(this.masks[a]) - lowBit(this.masks[b]));
            f.splice(p, 0, { cost, items });
            if (f.length > this.keep) f.pop();
            if (f.length === this.keep) this.limit = f[f.length - 1].cost;
            return;
        }
        // Branch on the quark with the fewest usable items; none means a dead end.
        const { masks, costs, buckets } = this, room = this.limit - cost;
        let pick = null, fewest = Infinity;
        for (let rest = left; rest; rest &= rest - 1) {
            const b = buckets[lowBit(rest)];
            let usable = 0;
            for (let i = 0; i < b.length && usable < fewest; i++) {
                if (costs[b[i]] >= room) break; // sorted: the rest cost more
                if ((masks[b[i]] & left) === masks[b[i]]) usable++;
            }
            if (usable < fewest) { fewest = usable; pick = b; }
            if (!usable) return;
            if (usable === 1) break;
        }
        for (const k of pick) {
            const c = cost + costs[k];
            if (c >= this.limit) break;
            if ((masks[k] & left) !== masks[k]) continue;
            this.path[depth] = k;
            this.descend(left ^ masks[k], c, depth + 1);
        }
    }
}

/* ------------------------------ full solver ------------------------------ */

class FullSolver {
    constructor(charges) {
        const n = charges.length;
        this.n = n;
        this.cap = n;
        this.tops = [];
        const masks = [];
        let nodes = n;
        for (let mask = 1; mask < (1 << n); mask++) {
            const set = [];
            let nq = 0;
            for (let i = 0; i < n; i++) if ((mask >> i) & 1) { set.push(i); if (charges[i] > 0) nq++; }
            if (set.length < 2 || mod3(2 * nq - set.length)) continue; // colour neutrality
            const kind = KINDS[nq + ',' + (set.length - nq)];
            for (const [root, tree] of clusterTrees(set, charges)) {
                const j0 = nodes, edges = [], seeds = [];
                const walk = (t) => { // returns [node, quarks below it]
                    if (typeof t === 'number') return [t, [t]];
                    const id = nodes++, slot = seeds.push(null) - 1;
                    const [a, ma] = walk(t[0]), [b, mb] = walk(t[1]);
                    edges.push(id, a, id, b);
                    return [id, seeds[slot] = ma.concat(mb)];
                };
                edges.push(root, walk(tree)[0]);
                const t = makeTopology(edges, n, j0, nodes - j0, kind);
                t.seeds = seeds;
                t.key = masks.length;
                this.tops.push(t);
                masks.push(mask);
            }
        }
        this.masks = Int32Array.from(masks);
        this.xy = new Float64Array(2 * nodes);
        this.saved = new Float64Array(2 * n);
        this.costs = new Float64Array(masks.length);
        this.cover = new Cover(n);
        this.cover.load(this.masks, masks.length);
        this.networks = this.count((1 << n) - 1);
        this.network = [];
        this.length = 0;
        this.clock = 0;
    }

    count(left) {
        if (!left) return 1;
        let total = 0;
        for (const k of this.cover.buckets[lowBit(left)]) {
            if ((this.masks[k] & left) === this.masks[k]) total += this.count(left ^ this.masks[k]);
        }
        return total;
    }

    reset() {
        for (const t of this.tops) this.seed(t);
        this.network = [];
        this.update(400);
    }

    // Start each junction at the centroid of the quarks hanging below it, nudged
    // so that two junctions never begin exactly on top of each other.
    seed(t) {
        const xy = this.xy;
        t.seeds.forEach((members, j) => {
            let x = 0, y = 0;
            for (const m of members) { x += xy[2 * m]; y += xy[2 * m + 1]; }
            xy[2 * (t.j0 + j)] = x / members.length + 0.02 * Math.cos(j * 2.4);
            xy[2 * (t.j0 + j) + 1] = y / members.length + 0.02 * Math.sin(j * 2.4);
        });
    }

    // Sweep the junctions, each moved exactly onto the Fermat point of its three
    // neighbours; every move shortens the (convex) total length. A lone junction
    // is settled by one visit. Solving each exactly avoids the Weiszfeld trap,
    // where a junction pinned on a quark can barely crawl off it again.
    relax(t, sweeps) {
        const xy = this.xy, { jn, j0, nJ, edges } = t;
        for (let it = 0; it < sweeps; it++) {
            let move = 0;
            for (let j = 0; j < nJ; j++) {
                const a = 2 * jn[3 * j], b = 2 * jn[3 * j + 1], c = 2 * jn[3 * j + 2], o = 2 * (j0 + j);
                fermatPoint(xy[a], xy[a + 1], xy[b], xy[b + 1], xy[c], xy[c + 1]);
                move = Math.max(move, Math.abs(P.x - xy[o]), Math.abs(P.y - xy[o + 1]));
                xy[o] = P.x;
                xy[o + 1] = P.y;
            }
            if (nJ < 2 || move < 1e-9) break;
        }
        let L = 0;
        for (let e = 0; e < edges.length; e += 2) L += dist(xy, edges[e], edges[e + 1]);
        return (t.L = L);
    }

    // Moving one junction at a time can stall where several have piled up. The
    // winning network tracks its own basin, but an also-ran could be stuck too
    // long for good, so now and then each one is re-solved from scratch and the
    // shorter answer kept.
    refresh(t) {
        const xy = this.xy, from = 2 * t.j0, to = from + 2 * t.nJ;
        const warmL = t.L;
        this.saved.set(xy.subarray(from, to));
        this.seed(t);
        if (this.relax(t, 4000) > warmL) {
            xy.set(this.saved.subarray(0, to - from), from);
            t.L = warmL;
        }
    }

    // Re-solve for the current positions; true if the winning network changed.
    update(sweeps = 60) {
        const { tops, costs } = this;
        this.clock = (this.clock + 1) % 32;
        for (let k = 0; k < tops.length; k++) {
            this.relax(tops[k], sweeps);
            // staggered, so that no single step pays for all of them
            if (tops[k].nJ > 1 && (k & 31) === this.clock) this.refresh(tops[k]);
            costs[k] = tops[k].L;
        }
        const best = this.cover.solve(costs, 1, Infinity)[0];
        const net = best.items.map((k) => tops[k]);
        const changed = net.length !== this.network.length || net.some((t, i) => t !== this.network[i]);
        this.network = net;
        this.length = best.cost;
        return changed;
    }

    rivals() {
        return this.cover.solve(this.costs, KBEST, Infinity).slice(1)
            .map((f) => ({ L: f.cost, net: f.items.map((k) => this.tops[k]) }));
    }
}

/* ------------------------------ plasma solver ------------------------------ */

// Choosing the shortest partition is a set-partitioning problem. Give each quark
// a price y_i such that no cluster is worth more than it costs:
//
//     reduced cost  r(C) = L(C) - sum of y_i over C  >=  0   for every C.
//
// A network then costs sum(y) + the sum of its reduced costs, so once some
// network of length U is known, no cluster with r(C) > U - sum(y) can belong to
// a better one. With good prices that leaves a few dozen clusters out of
// thousands, few enough for branch and bound to finish in microseconds.
//
// The list survives from step to step. `slack` is a guaranteed lower bound on
// the reduced cost of everything left off it: lengths change no faster than
// their quarks move, so it is simply worn down by the motion (and by price
// changes), and the full scan is repeated only when it no longer proves enough.
const MARGIN = 0.8;     // spare slack bought by each full scan
const SOFTNESS = 0.03;  // smoothing of the price update, in string length
const SWEEPS = 3;       // price updates per step

class PlasmaSolver {
    constructor(charges) {
        const n = charges.length;
        this.n = n;
        this.cap = 4;
        this.quarks = [];
        this.antis = [];
        charges.forEach((c, i) => (c > 0 ? this.quarks : this.antis).push(i));
        this.slots = n >> 1; // junctions a network can need at most
        this.xy = new Float64Array(2 * (n + KBEST * this.slots));
        this.last = new Float64Array(2 * n);
        this.price = new Float64Array(n);
        this.before = new Float64Array(n);
        this.cover = new Cover(n);
        this.incident = Array.from({ length: n }, () => []);
        this.count = 0;
        this.grow(1024);
        this.networks = PlasmaSolver.countNetworks(this.quarks.length, this.antis.length);
        this.network = [];
        this.chosen = [];
        this.length = 0;
    }

    static countNetworks(nq, na) {
        const memo = new Map();
        const pairs = (k) => k * (k - 1) / 2;
        const f = (a, b) => {
            if (a < 0 || b < 0) return 0;
            if (a < b) return f(b, a);
            if (a === 0) return 1;
            const key = a * 64 + b;
            if (!memo.has(key)) {
                memo.set(key, b * f(a - 1, b - 1) + pairs(a - 1) * f(a - 3, b)
                    + (a - 1) * pairs(b) * f(a - 2, b - 2));
            }
            return memo.get(key);
        };
        return f(nq, na);
    }

    grow(size) {
        const bigger = (Type, old, len) => { const a = new Type(len); if (old) a.set(old); return a; };
        this.masks = bigger(Int32Array, this.masks, size);
        this.nodes = bigger(Int32Array, this.nodes, 4 * size);
        this.sizes = bigger(Int32Array, this.sizes, size);
        this.reduced = bigger(Float64Array, this.reduced, size);
    }

    add(size, a, b, c, d) {
        const k = this.count++;
        if (k === this.masks.length) this.grow(2 * k);
        const o = 4 * k;
        this.nodes[o] = a; this.nodes[o + 1] = b; this.nodes[o + 2] = c; this.nodes[o + 3] = d;
        this.sizes[k] = size;
        this.masks[k] = (1 << a) | (1 << b) | (size > 2 ? 1 << c : 0) | (size > 3 ? 1 << d : 0);
        this.incident[a].push(k);
        this.incident[b].push(k);
        if (size > 2) this.incident[c].push(k);
        if (size > 3) this.incident[d].push(k);
    }

    // The full scan: list every cluster whose reduced cost may be below `limit`.
    collect(limit) {
        const { xy, price: y, quarks, antis } = this;
        this.count = 0;
        for (const l of this.incident) l.length = 0;

        for (const a of quarks) {
            for (const b of antis) if (dist(xy, a, b) - y[a] - y[b] <= limit) this.add(2, a, b, 0, 0);
        }
        for (const set of [quarks, antis]) {
            for (let i = 0; i < set.length; i++) {
                for (let j = i + 1; j < set.length; j++) {
                    const a = set[i], b = set[j], ab = dist(xy, a, b), top = limit + y[a] + y[b];
                    for (let k = j + 1; k < set.length; k++) {
                        const c = set[k];
                        // a Y is at least half the triangle's perimeter
                        if ((ab + dist(xy, a, c) + dist(xy, b, c)) / 2 > top + y[c]) continue;
                        if (yLen(xy, a, b, c) <= top + y[c]) this.add(3, a, b, c, 0);
                    }
                }
            }
        }

        // The distance between any two Melzak apexes bounds a double-Y from below.
        // One that is longer than two mesons on the same quarks is never needed.
        const far = this.apexes(antis);
        const near = this.apexes(quarks);
        for (let i = 0; i < near.length; i += 6) {
            const a = near[i], b = near[i + 1];
            const x1 = near[i + 2], y1 = near[i + 3], x2 = near[i + 4], y2 = near[i + 5];
            const top = limit + y[a] + y[b];
            for (let j = 0; j < far.length; j += 6) {
                const c = far[j], d = far[j + 1], room = top + y[c] + y[d];
                if (room <= 0) continue;
                const x3 = far[j + 2], y3 = far[j + 3], x4 = far[j + 4], y4 = far[j + 5];
                const d2 = Math.max(
                    (x1 - x3) * (x1 - x3) + (y1 - y3) * (y1 - y3),
                    (x1 - x4) * (x1 - x4) + (y1 - y4) * (y1 - y4),
                    (x2 - x3) * (x2 - x3) + (y2 - y3) * (y2 - y3),
                    (x2 - x4) * (x2 - x4) + (y2 - y4) * (y2 - y4));
                if (d2 > room * room) continue;
                const mesons = Math.min(dist(xy, a, c) + dist(xy, b, d), dist(xy, a, d) + dist(xy, b, c));
                if (Math.sqrt(d2) <= mesons + MARGIN) this.add(4, a, b, c, d);
            }
        }
        this.slack = limit;
        this.mesonSlack = MARGIN;
        this.cover.load(this.masks, this.count);
    }

    // [p, q, apex, other apex] for every pair of the set, flattened
    apexes(set) {
        const xy = this.xy, out = [];
        for (let i = 0; i < set.length; i++) {
            for (let j = i + 1; j < set.length; j++) {
                const p = set[i], q = set[j];
                const mx = (xy[2 * p] + xy[2 * q]) / 2, my = (xy[2 * p + 1] + xy[2 * q + 1]) / 2;
                const hx = (xy[2 * p + 1] - xy[2 * q + 1]) * SQRT3 / 2;
                const hy = (xy[2 * q] - xy[2 * p]) * SQRT3 / 2;
                out.push(p, q, mx + hx, my + hy, mx - hx, my - hy);
            }
        }
        return out;
    }

    clusterLength(k) {
        const { xy, nodes } = this, o = 4 * k;
        if (this.sizes[k] === 2) return dist(xy, nodes[o], nodes[o + 1]);
        if (this.sizes[k] === 3) return yLen(xy, nodes[o], nodes[o + 1], nodes[o + 2]);
        return doubleY(xy, nodes[o], nodes[o + 1], nodes[o + 2], nodes[o + 3]);
    }

    // Evaluate the listed clusters and raise the prices towards the best bound:
    // a few soft-min sweeps, then a step that restores r(C) >= 0 exactly.
    evaluate(sweeps) {
        const { n, count, nodes, sizes, reduced, incident, price: y, before } = this;
        for (let k = 0; k < count; k++) {
            let r = this.clusterLength(k);
            for (let i = 0; i < sizes[k]; i++) r -= y[nodes[4 * k + i]];
            reduced[k] = r;
        }
        before.set(y);
        const shift = (i, d) => {
            y[i] += d;
            for (const k of incident[i]) reduced[k] -= d;
        };
        for (let s = 0; s < sweeps; s++) {
            for (let i = 0; i < n; i++) {
                const list = incident[i];
                if (!list.length) continue;
                let min = Infinity, sum = 0;
                for (const k of list) if (reduced[k] < min) min = reduced[k];
                for (const k of list) {
                    const z = (reduced[k] - min) / SOFTNESS;
                    if (z < 20) sum += Math.exp(-z);
                }
                shift(i, min - SOFTNESS * Math.log(sum));
            }
        }
        const fix = this.fix || (this.fix = new Float64Array(n));
        for (let i = 0; i < n; i++) {
            let m = Infinity;
            for (const k of incident[i]) m = Math.min(m, reduced[k] / sizes[k]);
            fix[i] = m < Infinity ? m : 0;
        }
        let rise = 0;
        this.bound = 0;
        for (let i = 0; i < n; i++) {
            shift(i, fix[i]);
            rise = Math.max(rise, y[i] - before[i]);
            this.bound += y[i];
        }
        for (let k = 0; k < count; k++) if (reduced[k] < 0) reduced[k] = 0; // rounding
        this.slack -= 4 * rise;
    }

    // Is everything off the list provably useless for a network of length L?
    proves(L) {
        return this.mesonSlack >= 0 && this.slack >= 0 && this.slack >= L - this.bound;
    }

    reset() {
        const { n, xy, price: y } = this;
        for (let i = 0; i < n; i++) { // opening prices: half the way to the nearest quark
            let m = Infinity;
            for (let j = 0; j < n; j++) if (j !== i) m = Math.min(m, dist(xy, i, j));
            y[i] = m / 2;
        }
        this.network = [];
        this.chosen = [];
        this.slack = -1;
        this.mesonSlack = -1;
        this.last.set(xy.subarray(0, 2 * n));
        this.update();
    }

    update() {
        const { n, xy, last } = this;
        let moved = 0;
        for (let i = 0; i < n; i++) {
            moved = Math.max(moved, Math.hypot(xy[2 * i] - last[2 * i], xy[2 * i + 1] - last[2 * i + 1]));
        }
        last.set(xy.subarray(0, 2 * n));
        this.slack -= 4 * moved;      // a cluster has at most four quarks
        this.mesonSlack -= 8 * moved; // and here two lengths are compared

        let best = null;
        if (this.slack > 0 && this.mesonSlack >= 0) {
            this.evaluate(SWEEPS);
            best = this.cover.solve(this.reduced, 1, Math.max(this.slack, 0))[0];
        }
        let limit = MARGIN;
        while (!best || !this.proves(this.bound + best.cost)) {
            this.collect(limit);
            this.evaluate(this.network.length ? SWEEPS : 60);
            // nothing under the slack: widen the net and look again
            best = this.slack > 0 ? this.cover.solve(this.reduced, 1, this.slack)[0] : null;
            limit = 1.5 * limit + 0.2;
        }
        this.length = this.bound + best.cost;

        const chosen = best.items.map((k) => this.masks[k]);
        const changed = chosen.length !== this.chosen.length || chosen.some((m, i) => m !== this.chosen[i]);
        this.chosen = chosen;
        if (changed) {
            this.network = this.build(best.items, 0);
            this.network.forEach((t, i) => { t.key = chosen[i]; });
        }
        this.place(best.items, this.network);
        return changed;
    }

    // Topologies for a list of clusters, with junctions from network slot `rank`.
    build(items, rank) {
        const { n, nodes, sizes } = this;
        let j = n + rank * this.slots;
        return items.map((k) => {
            const [a, b, c, d] = nodes.subarray(4 * k, 4 * k + 4);
            const j0 = j, size = sizes[k];
            j += size - 2;
            if (size === 2) return makeTopology([a, b], n, j0, 0, 'meson');
            if (size === 3) {
                const kind = this.quarks.includes(a) ? 'baryon' : 'antibaryon';
                return makeTopology([j0, a, j0, b, j0, c], n, j0, 1, kind);
            }
            return makeTopology([j0, a, j0, b, j0, j0 + 1, j0 + 1, c, j0 + 1, d], n, j0, 2, 'tetraquark');
        });
    }

    // Put the junctions of those topologies where they belong.
    place(items, net) {
        const { xy, nodes, sizes } = this;
        const put = (id, x, y) => { xy[2 * id] = x; xy[2 * id + 1] = y; };
        const fermat = (id, a, b, c) => {
            fermatPoint(xy[2 * a], xy[2 * a + 1], xy[2 * b], xy[2 * b + 1], xy[2 * c], xy[2 * c + 1]);
            put(id, P.x, P.y);
        };
        for (let i = 0; i < items.length; i++) {
            const o = 4 * items[i], j = net[i].j0;
            const a = nodes[o], b = nodes[o + 1], c = nodes[o + 2], d = nodes[o + 3];
            if (sizes[items[i]] === 3) fermat(j, a, b, c);
            if (sizes[items[i]] !== 4) continue;
            doubleY(xy, a, b, c, d);
            if (HH.pinned < 0) {
                put(j, HH.ax, HH.ay);
                put(j + 1, HH.bx, HH.by);
            } else {
                const q = nodes[o + HH.pinned], first = HH.pinned < 2;
                put(first ? j : j + 1, xy[2 * q], xy[2 * q + 1]);
                if (first) fermat(j + 1, q, c, d);
                else fermat(j, q, a, b);
            }
        }
    }

    // Runners-up, as far as the list is guaranteed to be complete.
    rivals() {
        return this.cover.solve(this.reduced, KBEST, this.slack).slice(1).map((f, r) => {
            const net = this.build(f.items, r + 1);
            this.place(f.items, net);
            return { L: this.bound + f.cost, net };
        });
    }
}

function makeSolver(charges) {
    return charges.length <= FULL_MAX ? new FullSolver(charges) : new PlasmaSolver(charges);
}

/* ------------------------------ forces ------------------------------ */

// A junction closer than this to a quark counts as sitting on it, and the force
// walk continues through it. At a relaxed junction the three unit vectors sum to
// zero, so adding the two far segments reproduces the near one exactly while
// staying well conditioned; aiming at a junction a micron away would not.
const COLLAPSE = 1e-3;

// Envelope theorem: the junctions sit at a minimum, so the force on a quark is
// sigma times the unit vector along its own string.
function stringForces(solver, tension, force) {
    const xy = solver.xy;
    for (const t of solver.network) {
        for (let l = 0; l < t.leaves.length; l++) {
            const i = t.leaves[l];
            force[2 * i] = force[2 * i + 1] = 0;
            pull(xy, t, i, i, t.leafTo[l], tension, force);
        }
    }
}

function pull(xy, t, i, from, node, tension, force) {
    const dx = xy[2 * node] - xy[2 * i], dy = xy[2 * node + 1] - xy[2 * i + 1];
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= COLLAPSE) {
        force[2 * i] += tension * dx / d;
        force[2 * i + 1] += tension * dy / d;
    } else if (node >= t.j0) {
        for (let k = 3 * (node - t.j0), end = k + 3; k < end; k++) {
            if (t.jn[k] !== from) pull(xy, t, i, node, t.jn[k], tension, force);
        }
    }
}
