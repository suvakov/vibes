'use strict';

/* ---------------------------------------------------------------------------
   Classical quarks on a QCD string.

   Potential: V = sigma * L, where L is the total length of the shortest
   colour-singlet string network spanning the quarks. Fusion rules for the
   flux tubes (3 (x) 3bar -> 1 ends a string, 3 (x) 3 -> 3bar makes a baryonic
   junction, 3bar (x) 3bar -> 3 an antibaryonic one) generate every allowed
   topology; the free junctions of each relax to the Steiner geometry (120
   degrees everywhere) and the network with the smallest length wins.

   Three quarks therefore give a Y through the Fermat-Torricelli point -- the
   point the Napoleon-triangle construction picks out -- which slides onto a
   quark once its angle passes 120 degrees. Two quarks and two antiquarks give
   three rivals: two ways to pair them into mesons, plus the double-Y where
   both quarks run to a junction A, a string crosses to B, and B branches to
   the antiquarks.

   The networks are never enumerated whole. A network is a partition of the
   quarks into colour-singlet clusters, and the same cluster turns up in a
   great many partitions, so each cluster's own topologies are relaxed once and
   a subset dynamic program over the partitions combines them. Ten quarks have
   far too many networks to walk through sixty times a second; they have very
   few clusters.

   Forces come from the envelope theorem: the junctions sit at a minimum, so
   only the segment leaving a quark contributes and F_i = sigma * unit vector
   from quark i along its string. Where a junction has collapsed onto a quark,
   the walk continues through it to pick up all the segments that really pull.
--------------------------------------------------------------------------- */

/* ------------------------------ flavours ------------------------------ */

const BAR = '̄'; // combining macron, for antiquark labels

const FLAVOURS = {
    // masses are constituent-quark masses in units of m_u (336 MeV)
    u: { mass: 1.00, color: '#ff6b7d' },
    d: { mass: 1.01, color: '#5fd39a' },
    s: { mass: 1.45, color: '#ffd166' },
    c: { mass: 4.61, color: '#c792ea' },
    b: { mass: 14.08, color: '#ff9f43' },
};

const PRESETS = [
    { name: 'Meson — π⁺ (u d̄)', content: ['u', '-d'] },
    { name: 'Heavy–light meson — B⁻ (b ū)', content: ['b', '-u'] },
    { name: 'Baryon — proton (u u d)', content: ['u', 'u', 'd'] },
    { name: 'Baryon — Ω⁻ (s s s)', content: ['s', 's', 's'] },
    { name: 'Antibaryon — p̄ (ū ū d̄)', content: ['-u', '-u', '-d'] },
    { name: 'Tetraquark — T_cc (c c ū d̄)', content: ['c', 'c', '-u', '-d'] },
    { name: 'Two mesons — flip-flop (u d̄ · d ū)', content: ['u', '-d', 'd', '-u'] },
    { name: 'Pentaquark — P_c (u u d c c̄)', content: ['u', 'u', 'd', 'c', '-c'] },
    { name: 'Deuteron — p + n (u u d · u d d)', content: ['u', 'u', 'd', 'u', 'd', 'd'] },
    { name: 'Dibaryon — H (u u d d s s)', content: ['u', 'u', 'd', 'd', 's', 's'] },
    { name: 'Baryon–antibaryon — p p̄', content: ['u', 'u', 'd', '-u', '-u', '-d'] },
    { name: 'Quark plasma — random mix', plasma: true },
];

const PLASMA_INDEX = PRESETS.findIndex((p) => p.plasma);

/* -------------------- string-network topology enumeration -------------------- */

// every way of cutting a set into two non-empty halves (unordered)
function splits(set) {
    const out = [];
    for (let mask = 1; mask < (1 << set.length); mask += 2) { // set[0] always in a
        const a = [], b = [];
        for (let i = 0; i < set.length; i++) ((mask >> i) & 1 ? a : b).push(set[i]);
        if (b.length) out.push([a, b]);
    }
    return out;
}

// All fusion subtrees spanning `set`. A subtree carries a colour charge
// (+1 = 3, -1 = 3bar) and a handle: the node its one free string leaves from.
function subtrees(set, chargeOf, counter) {
    if (set.length === 1) {
        return [{ charge: chargeOf(set[0]), handle: set[0], edges: [], junctions: [] }];
    }
    const out = [];
    for (const [a, b] of splits(set)) {
        for (const ta of subtrees(a, chargeOf, counter)) {
            for (const tb of subtrees(b, chargeOf, counter)) {
                if (ta.charge !== tb.charge) continue; // only 3(x)3 or 3bar(x)3bar fuse
                const id = 'J' + counter.n++;
                out.push({
                    charge: -ta.charge,
                    handle: id,
                    junctions: ta.junctions.concat(tb.junctions, [{ id, members: set.slice() }]),
                    edges: ta.edges.concat(tb.edges, [[id, ta.handle], [id, tb.handle]]),
                });
            }
        }
    }
    return out;
}

// A connected singlet cluster: one string joining a 3 subtree to a 3bar one.
function componentTopologies(set, chargeOf) {
    const counter = { n: 0 };
    const out = [];
    for (const [a, b] of splits(set)) {
        for (const ta of subtrees(a, chargeOf, counter)) {
            for (const tb of subtrees(b, chargeOf, counter)) {
                if (ta.charge + tb.charge !== 0) continue;
                out.push({
                    members: set.slice(),
                    junctions: ta.junctions.concat(tb.junctions),
                    edges: ta.edges.concat(tb.edges, [[ta.handle, tb.handle]]),
                });
            }
        }
    }
    return dedupe(out);
}

// A leaf-labelled tree is fixed by the set of leaf splits its edges induce.
function signature(top) {
    const adj = new Map();
    for (const [u, v] of top.edges) {
        if (!adj.has(u)) adj.set(u, []);
        if (!adj.has(v)) adj.set(v, []);
        adj.get(u).push(v);
        adj.get(v).push(u);
    }
    const leaves = [...adj.keys()].filter((k) => typeof k === 'number');
    const sides = [];
    for (const [u, v] of top.edges) {
        const seen = new Set([u]), stack = [u], near = [];
        while (stack.length) {
            const x = stack.pop();
            if (typeof x === 'number') near.push(x);
            for (const y of adj.get(x)) {
                if ((x === u && y === v) || seen.has(y)) continue;
                seen.add(y);
                stack.push(y);
            }
        }
        near.sort((p, q) => p - q);
        const a = near.join(',');
        const b = leaves.filter((l) => !near.includes(l)).sort((p, q) => p - q).join(',');
        sides.push(a < b ? a + '|' + b : b + '|' + a);
    }
    return sides.sort().join(' ');
}

function dedupe(tops) {
    const seen = new Set(), out = [];
    for (const t of tops) {
        const s = signature(t);
        if (seen.has(s)) continue;
        seen.add(s);
        out.push(t);
    }
    return out;
}

function clusterKind(nq, nqb) {
    if (nq === 1 && nqb === 1) return 'meson';
    if (nq === 3 && nqb === 0) return 'baryon';
    if (nq === 0 && nqb === 3) return 'antibaryon';
    if (nq === 2 && nqb === 2) return 'tetraquark';
    if (nq === 4 && nqb === 1) return 'pentaquark';
    if (nq === 1 && nqb === 4) return 'antipentaquark';
    if (nq === 6 && nqb === 0) return 'dibaryon';
    if (nq === 0 && nqb === 6) return 'antidibaryon';
    if (nq === 3 && nqb === 3) return 'hexaquark';
    return nq + 'q+' + nqb + 'q' + BAR;
}

/* ------------------------------ clusters ------------------------------ */

// Flatten one cluster topology into typed arrays. Node ids: 0..nP-1 are the
// quarks themselves, nP+k is this topology's k-th junction. Every junction
// carries exactly three strings.
function compileTopology(t, nP) {
    const jIds = t.junctions.map((j) => j.id);
    const jSeed = t.junctions.map((j) => j.members.slice());
    const nodeOf = (id) => (typeof id === 'number' ? id : nP + jIds.indexOf(id));

    const edges = [];
    for (const [u, v] of t.edges) edges.push(nodeOf(u), nodeOf(v));

    const nJ = jIds.length;
    const jn = new Int32Array(3 * nJ);
    const fill = new Int32Array(nJ);
    for (let e = 0; e < edges.length; e += 2) {
        const a = edges[e], b = edges[e + 1];
        if (a >= nP) jn[3 * (a - nP) + fill[a - nP]++] = b;
        if (b >= nP) jn[3 * (b - nP) + fill[b - nP]++] = a;
    }

    return {
        edges: new Int32Array(edges),
        nJ,
        jn,
        jSeed,
        jpos: new Float64Array(2 * nJ),
        adj: null,
        L: 0,
    };
}

// Every colour-singlet subset of up to `cap` quarks, with its own topologies.
function buildClusters(charges, cap) {
    const n = charges.length;
    const clusters = [];
    for (let mask = 1; mask < (1 << n); mask++) {
        const members = [];
        for (let i = 0; i < n; i++) if (mask & (1 << i)) members.push(i);
        if (members.length < 2 || members.length > cap) continue;

        let nq = 0, nqb = 0;
        for (const i of members) (charges[i] > 0 ? nq++ : nqb++);
        if ((((nq - nqb) % 3) + 3) % 3 !== 0) continue; // colour neutrality

        const tops = componentTopologies(members, (i) => charges[i]).map((t) => compileTopology(t, n));
        if (!tops.length) continue;
        const cluster = {
            mask,
            members,
            low: members[0],
            kind: clusterKind(nq, nqb),
            size: members.length,
            tops,
            bestL: 0,
            bestTop: tops[0],
        };
        for (const t of tops) t.cluster = cluster;
        clusters.push(cluster);
    }
    return clusters;
}

// Relaxing every topology of every cluster has to fit in a frame, so the
// largest cluster considered shrinks as quarks are added. Up to six quarks
// nothing is left out; a plasma keeps the hadronic channels -- mesons,
// baryons, antibaryons, tetraquarks and sometimes pentaquarks -- and drops the
// exotic networks that would span more cluster at once.
//
// The cost has to be predicted rather than measured, because measuring means
// building, and the connected topologies of a single ten-quark cluster are far
// too many to enumerate even once. A cluster's topology count depends only on
// how many quarks and antiquarks it holds, so one representative count per
// composition prices the whole size class by multiplying out the binomials.
const MAX_CAP = 6;        // a bigger cluster is too slow even to enumerate once
const RELAX_BUDGET = 460; // summed (junctions + 1) over everything relaxed per substep
const DP_BUDGET = 140000; // masks x candidate clusters per solve

const compositionCache = new Map();

function compositionProfile(nq, nqb) {
    const key = nq + ',' + nqb;
    const hit = compositionCache.get(key);
    if (hit) return hit;
    const members = [];
    for (let i = 0; i < nq + nqb; i++) members.push(i);
    const tops = componentTopologies(members, (i) => (i < nq ? 1 : -1));
    let slots = 0;
    for (const t of tops) slots += t.junctions.length + 1;
    const profile = { tops: tops.length, slots };
    compositionCache.set(key, profile);
    return profile;
}

function binom(n, k) {
    if (k < 0 || k > n || n < 0) return 0;
    let r = 1;
    for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
    return Math.round(r);
}

function estimateCost(nq, nqb, cap) {
    let relax = 0, perLowQ = 0, perLowA = 0;
    for (let size = 2; size <= cap; size++) {
        for (let a = 0; a <= size; a++) {
            const b = size - a;
            if (a > nq || b > nqb) continue;
            if ((((a - b) % 3) + 3) % 3 !== 0) continue;
            const p = compositionProfile(a, b);
            if (!p.tops) continue;
            relax += binom(nq, a) * binom(nqb, b) * p.slots;
            perLowQ += binom(nq - 1, a - 1) * binom(nqb, b);
            perLowA += binom(nq, a) * binom(nqb - 1, b - 1);
        }
    }
    return { relax, perLow: Math.max(perLowQ, perLowA, 1) };
}

function chooseClusters(charges) {
    const n = charges.length;
    let nq = 0, nqb = 0;
    for (const c of charges) (c > 0 ? nq++ : nqb++);

    const caps = [...new Set([Math.min(n, MAX_CAP), Math.min(n, 5), Math.min(n, 4)])]
        .sort((a, b) => b - a);
    for (const cap of caps) {
        const est = estimateCost(nq, nqb, cap);
        if (est.relax > RELAX_BUDGET || (1 << n) * est.perLow > DP_BUDGET) continue;
        const clusters = buildClusters(charges, cap);
        if (coversEverything(clusters, n)) return { cap, clusters };
    }
    // Mesons and baryons alone always tile a colour-neutral set: pair every
    // antiquark off, and the surplus quarks come in multiples of three.
    const cap = Math.min(n, 4);
    return { cap, clusters: buildClusters(charges, cap) };
}

// Can these clusters tile the whole set? (They always can with cap 4: pair off
// every antiquark into a meson and the surplus quarks fall into baryons.)
function coversEverything(clusters, n) {
    const full = (1 << n) - 1;
    const reach = new Uint8Array(1 << n);
    reach[0] = 1;
    for (let mask = 1; mask <= full; mask++) {
        const low = 31 - Math.clz32(mask & -mask);
        for (const c of clusters) {
            if (c.low !== low || (c.mask & mask) !== c.mask) continue;
            if (reach[mask ^ c.mask]) { reach[mask] = 1; break; }
        }
    }
    return reach[full] === 1;
}

// How many whole networks the dynamic program is choosing between -- counted,
// not listed, since there are far too many to write down.
function countNetworks(clusters, n) {
    const full = (1 << n) - 1;
    const count = new Float64Array(1 << n);
    count[0] = 1;
    for (let mask = 1; mask <= full; mask++) {
        const low = 31 - Math.clz32(mask & -mask);
        let total = 0;
        for (const c of clusters) {
            if (c.low !== low || (c.mask & mask) !== c.mask) continue;
            total += c.tops.length * count[mask ^ c.mask];
        }
        count[mask] = total;
    }
    return count[full];
}

/* ------------------------------ simulation state ------------------------------ */

const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');

const S = {
    preset: 5,
    tension: 1,
    speed: 1,
    kick: 1.5,
    plasmaSize: 8,
    ghosts: true,
    trails: true,
    graph: true,
    paused: false,

    n: 0,
    flavour: [],
    charge: [],
    mass: null,
    radius: null,
    pos: null,
    vel: null,
    acc: null,

    clusters: [],
    byLow: [],
    cap: 0,
    networks: 0,
    dpL: null,
    dpPick: null,
    kL: null,
    kPick: null,
    kTop: null,
    kRank: null,
    kCount: null,
    network: [],       // winning cluster topologies, reused in place
    networkLen: 0,
    networkL: 0,
    label: '—',
    rivals: [],
    gap: Infinity,

    flips: 0,
    flashUntil: 0,
    trail: [],
    history: [],
    world: { w: 10, h: 10, scale: 80, ox: 0, oy: 0 },
    energy: { K: 0, V: 0 },
};

const TRAIL_LEN = 150;
const HIST_LEN = 260;
const KBEST = 3;

function randomPlasmaContent(n) {
    // a colour-neutral mix: n_q - n_qbar has to be a multiple of three
    const options = [];
    for (let nq = 0; nq <= n; nq++) if ((((2 * nq - n) % 3) + 3) % 3 === 0) options.push(nq);
    const nq = options[Math.floor(Math.random() * options.length)];
    const pool = ['u', 'u', 'd', 'd', 's'];
    const content = [];
    for (let i = 0; i < n; i++) {
        content.push((i < nq ? '' : '-') + pool[Math.floor(Math.random() * pool.length)]);
    }
    for (let i = content.length - 1; i > 0; i--) { // interleave quarks and antiquarks
        const j = Math.floor(Math.random() * (i + 1));
        [content[i], content[j]] = [content[j], content[i]];
    }
    return content;
}

function setupPreset(index) {
    const preset = PRESETS[index];
    if (!preset.plasma) setContent(preset.content); // a plasma rolls its own in randomize
    S.flips = 0;
    randomize();
}

function setContent(content) {
    S.flavour = content.map((c) => c.replace('-', ''));
    S.charge = content.map((c) => (c[0] === '-' ? -1 : 1));
    S.n = S.flavour.length;

    S.mass = new Float64Array(S.n);
    S.radius = new Float64Array(S.n);
    S.pos = new Float64Array(2 * S.n);
    S.vel = new Float64Array(2 * S.n);
    S.acc = new Float64Array(2 * S.n);
    for (let i = 0; i < S.n; i++) {
        S.mass[i] = FLAVOURS[S.flavour[i]].mass;
        S.radius[i] = 0.15 * Math.cbrt(S.mass[i]);
    }

    const chosen = chooseClusters(S.charge);
    S.cap = chosen.cap;
    S.clusters = chosen.clusters;
    S.byLow = Array.from({ length: S.n }, () => []);
    for (const c of S.clusters) S.byLow[c.low].push(c);
    S.networks = countNetworks(S.clusters, S.n);

    S.dpL = new Float64Array(1 << S.n);
    S.dpPick = new Int32Array(1 << S.n);
    S.kL = new Float64Array((1 << S.n) * KBEST);
    S.kPick = new Int32Array((1 << S.n) * KBEST);
    S.kTop = new Int32Array((1 << S.n) * KBEST);
    S.kRank = new Int32Array((1 << S.n) * KBEST);
    S.kCount = new Int32Array(1 << S.n);

    S.network = [];
    S.networkLen = 0;
    S.networkL = 0;
    S.label = '—';
    S.rivals = [];
    S.gap = Infinity;
}

function randomize() {
    if (PRESETS[S.preset].plasma) setContent(randomPlasmaContent(S.plasmaSize));

    // a plasma is strewn across the whole arena; a hadron starts as a huddle
    const plasma = PRESETS[S.preset].plasma;
    for (let i = 0; i < S.n; i++) {
        if (plasma) {
            const m = 0.8;
            S.pos[2 * i] = m + Math.random() * (S.world.w - 2 * m);
            S.pos[2 * i + 1] = m + Math.random() * (S.world.h - 2 * m);
        } else {
            const spread = Math.min(S.world.w, S.world.h) * 0.3;
            const a = Math.random() * Math.PI * 2;
            const r = spread * Math.sqrt(Math.random());
            S.pos[2 * i] = S.world.w / 2 + r * Math.cos(a);
            S.pos[2 * i + 1] = S.world.h / 2 + r * Math.sin(a);
        }
        const b = Math.random() * Math.PI * 2;
        const v = S.kick * (0.5 + Math.random());
        S.vel[2 * i] = v * Math.cos(b);
        S.vel[2 * i + 1] = v * Math.sin(b);
    }
    zeroMomentum();
    seedJunctions();
    S.trail = Array.from({ length: S.n }, () => []);
    S.history = [];
    S.networkLen = 0;
    primeForces(); // pick the opening network
    S.flips = 0;
}

function zeroMomentum() {
    let px = 0, py = 0, m = 0;
    for (let i = 0; i < S.n; i++) {
        px += S.mass[i] * S.vel[2 * i];
        py += S.mass[i] * S.vel[2 * i + 1];
        m += S.mass[i];
    }
    for (let i = 0; i < S.n; i++) {
        S.vel[2 * i] -= px / m;
        S.vel[2 * i + 1] -= py / m;
    }
}

// Start each junction at the centroid of the quarks hanging below it, nudged so
// that two junctions never begin life exactly on top of each other.
function seedTopology(t) {
    for (let j = 0; j < t.nJ; j++) {
        const members = t.jSeed[j];
        let x = 0, y = 0;
        for (const m of members) { x += S.pos[2 * m]; y += S.pos[2 * m + 1]; }
        t.jpos[2 * j] = x / members.length + 0.02 * Math.cos(j * 2.4);
        t.jpos[2 * j + 1] = y / members.length + 0.02 * Math.sin(j * 2.4);
    }
}

function seedJunctions() {
    for (const c of S.clusters) for (const t of c.tops) seedTopology(t);
}

/* --------------------------- Steiner relaxation --------------------------- */

const TINY = 1e-12;
const FERMAT = [0, 0];

// Exact Fermat-Torricelli point of a triangle: the point whose summed distance
// to the three corners is least. When one angle reaches 120 degrees it is that
// corner -- which is how a string comes to run straight through a quark.
// Otherwise it is the first isogonic centre, the point the Napoleon-triangle
// construction picks out, here in barycentric form a/sin(A+60) : b/... : c/...
function fermatPoint(ax, ay, bx, by, cx, cy) {
    const c = Math.hypot(bx - ax, by - ay); // |AB|, opposite C
    const a = Math.hypot(cx - bx, cy - by); // |BC|, opposite A
    const b = Math.hypot(ax - cx, ay - cy); // |CA|, opposite B

    // two corners on the same spot: their doubled pull wins outright
    if (a < TINY) { FERMAT[0] = bx; FERMAT[1] = by; return; }
    if (b < TINY) { FERMAT[0] = cx; FERMAT[1] = cy; return; }
    if (c < TINY) { FERMAT[0] = ax; FERMAT[1] = ay; return; }

    const cosA = (b * b + c * c - a * a) / (2 * b * c);
    const cosB = (c * c + a * a - b * b) / (2 * c * a);
    const cosC = (a * a + b * b - c * c) / (2 * a * b);
    if (cosA <= -0.5) { FERMAT[0] = ax; FERMAT[1] = ay; return; } // angle >= 120
    if (cosB <= -0.5) { FERMAT[0] = bx; FERMAT[1] = by; return; }
    if (cosC <= -0.5) { FERMAT[0] = cx; FERMAT[1] = cy; return; }

    const T = Math.PI / 3;
    const clamp = (v) => (v < -1 ? -1 : v > 1 ? 1 : v);
    const wA = a / Math.sin(Math.acos(clamp(cosA)) + T);
    const wB = b / Math.sin(Math.acos(clamp(cosB)) + T);
    const wC = c / Math.sin(Math.acos(clamp(cosC)) + T);
    const w = wA + wB + wC;
    FERMAT[0] = (wA * ax + wB * bx + wC * cx) / w;
    FERMAT[1] = (wA * ay + wB * by + wC * cy) / w;
}

// Relax one topology to its Steiner geometry by sweeping the junctions, each
// moved exactly onto the Fermat point of its three neighbours. Every junction
// has degree three, so each block solve is exact and the sweep walks the
// (convex) total length downhill; one sweep already settles a lone junction.
//
// Solving each junction exactly also sidesteps the Weiszfeld trap: a junction
// pinned on a quark by inverse-distance weights can barely crawl off again, so
// a Y stayed collapsed long after its 120 degree angle had opened back up, and
// the stale length showed up as drifting energy.
function relaxTopology(t, iters) {
    const { nJ, jn, jpos, edges } = t;
    const pos = S.pos, nP = S.n;
    const px = (id) => (id < nP ? pos[2 * id] : jpos[2 * (id - nP)]);
    const py = (id) => (id < nP ? pos[2 * id + 1] : jpos[2 * (id - nP) + 1]);

    for (let it = 0; it < iters; it++) {
        let move = 0;
        for (let j = 0; j < nJ; j++) {
            const n0 = jn[3 * j], n1 = jn[3 * j + 1], n2 = jn[3 * j + 2];
            fermatPoint(px(n0), py(n0), px(n1), py(n1), px(n2), py(n2));
            const dx = FERMAT[0] - jpos[2 * j], dy = FERMAT[1] - jpos[2 * j + 1];
            const d = Math.hypot(dx, dy);
            if (d > move) move = d;
            jpos[2 * j] = FERMAT[0];
            jpos[2 * j + 1] = FERMAT[1];
        }
        if (move < 1e-9) break;
    }

    let L = 0;
    for (let e = 0; e < edges.length; e += 2) {
        const a = edges[e], b = edges[e + 1];
        L += Math.hypot(px(a) - px(b), py(a) - py(b));
    }
    t.L = L;
    return L;
}

function nodeXY(t, id) {
    return id < S.n
        ? [S.pos[2 * id], S.pos[2 * id + 1]]
        : [t.jpos[2 * (id - S.n)], t.jpos[2 * (id - S.n) + 1]];
}

/* --------------------------- choosing the network --------------------------- */

// Sweeping junctions one at a time is coordinate descent on a convex but kinked
// length, so a topology whose junctions have piled up on one another can sit in
// a stall that no number of further sweeps escapes. The winning network tracks
// its own basin and is not affected, but an also-ran that stalls would report a
// length that is too long for good. Every so often each multi-junction topology
// is therefore re-solved from scratch and the shorter of the two answers kept.
let refreshClock = 0;

function refreshStalled() {
    for (const c of S.clusters) {
        for (const t of c.tops) {
            if (t.nJ < 2) continue;
            const warmL = t.L;
            const warm = Float64Array.from(t.jpos);
            seedTopology(t);
            if (relaxTopology(t, 4000) > warmL) {
                t.jpos.set(warm);
                t.L = warmL;
            }
        }
    }
}

function relaxAll(iters) {
    if (++refreshClock >= 32) { refreshClock = 0; refreshStalled(); }
    for (const c of S.clusters) {
        let bestL = Infinity, bestTop = c.tops[0];
        for (const t of c.tops) {
            const L = relaxTopology(t, iters);
            if (L < bestL) { bestL = L; bestTop = t; }
        }
        c.bestL = bestL;
        c.bestTop = bestTop;
    }
}

// Shortest network: a partition of the quarks into singlet clusters, chosen by
// a dynamic program over subsets. The lowest-numbered quark still uncovered has
// to sit in exactly one cluster, which pins down the recursion.
function solveBest() {
    const n = S.n, full = (1 << n) - 1;
    const f = S.dpL, pick = S.dpPick;
    f[0] = 0;
    for (let mask = 1; mask <= full; mask++) {
        const low = 31 - Math.clz32(mask & -mask);
        const list = S.byLow[low];
        let best = Infinity, bestK = -1;
        for (let k = 0; k < list.length; k++) {
            const c = list[k];
            if ((c.mask & mask) !== c.mask) continue;
            const v = c.bestL + f[mask ^ c.mask];
            if (v < best) { best = v; bestK = k; }
        }
        f[mask] = best;
        pick[mask] = bestK;
    }

    // walk the choices back out, reusing the network array so a substep allocates nothing
    const net = S.network;
    let mask = full, idx = 0, changed = false;
    while (mask) {
        const low = 31 - Math.clz32(mask & -mask);
        const c = S.byLow[low][pick[mask]];
        if (!c) break;
        if (net[idx] !== c.bestTop) changed = true;
        net[idx++] = c.bestTop;
        mask ^= c.mask;
    }
    if (idx !== S.networkLen) changed = true;
    S.networkLen = idx;
    S.networkL = f[full];

    if (changed) {
        if (S.label !== '—') { S.flips++; S.flashUntil = performance.now() + 420; }
        S.label = describe();
    }
    return net;
}

function describe() {
    const parts = [];
    for (let i = 0; i < S.networkLen; i++) {
        const c = S.network[i].cluster;
        parts.push({ kind: c.kind, size: c.size });
    }
    parts.sort((p, q) => q.size - p.size || p.kind.localeCompare(q.kind));
    const counts = [];
    for (const p of parts) {
        const last = counts[counts.length - 1];
        if (last && last.kind === p.kind) last.n++;
        else counts.push({ kind: p.kind, n: 1 });
    }
    return counts.map((c) => (c.n > 1 ? c.n + ' ' + c.kind + 's' : c.kind)).join(' + ');
}

// The same dynamic program keeping its best few answers per subset, so the
// runners-up can be drawn alongside the winner. Display only, once a frame.
function solveRivals() {
    const n = S.n, full = (1 << n) - 1;
    const { kL, kPick, kTop, kRank, kCount } = S;
    kCount[0] = 1;
    kL[0] = 0; kPick[0] = -1; kTop[0] = -1; kRank[0] = -1;

    for (let mask = 1; mask <= full; mask++) {
        const low = 31 - Math.clz32(mask & -mask);
        const list = S.byLow[low];
        const base = mask * KBEST;
        let count = 0;
        for (let k = 0; k < list.length; k++) {
            const c = list[k];
            if ((c.mask & mask) !== c.mask) continue;
            const rest = mask ^ c.mask;
            const restN = kCount[rest];
            for (let ti = 0; ti < c.tops.length; ti++) {
                const tl = c.tops[ti].L;
                for (let r = 0; r < restN; r++) {
                    const v = tl + kL[rest * KBEST + r];
                    if (count === KBEST && v >= kL[base + KBEST - 1]) continue;
                    let p = Math.min(count, KBEST - 1);
                    while (p > 0 && kL[base + p - 1] > v) {
                        kL[base + p] = kL[base + p - 1];
                        kPick[base + p] = kPick[base + p - 1];
                        kTop[base + p] = kTop[base + p - 1];
                        kRank[base + p] = kRank[base + p - 1];
                        p--;
                    }
                    kL[base + p] = v; kPick[base + p] = k; kTop[base + p] = ti; kRank[base + p] = r;
                    if (count < KBEST) count++;
                }
            }
        }
        kCount[mask] = count;
    }

    S.rivals = [];
    S.gap = Infinity;
    const total = kCount[full];
    for (let r = 1; r < total; r++) {
        const net = [];
        let mask = full, rank = r;
        while (mask) {
            const low = 31 - Math.clz32(mask & -mask);
            const idx = mask * KBEST + rank;
            const c = S.byLow[low][kPick[idx]];
            if (!c) break;
            net.push(c.tops[kTop[idx]]);
            rank = kRank[idx];
            mask ^= c.mask;
        }
        S.rivals.push({ net, L: kL[full * KBEST + r] });
    }
    if (S.rivals.length) S.gap = S.rivals[0].L - kL[full * KBEST];
}

/* ------------------------------ forces ------------------------------ */

// A junction closer than this to a quark counts as sitting on it, and the force
// walk continues through it. The threshold is deliberately loose: at a relaxed
// junction the three unit vectors sum to zero, so summing the two far segments
// reproduces the near one exactly while staying well conditioned -- aiming at a
// junction a micron away would amplify relaxation error into a force of
// arbitrary direction, which is what made the energy wander.
const COLLAPSE = 1e-3;

// F_i = sigma * sum of unit vectors along the strings that actually pull on
// quark i, walking through any junction that has collapsed onto it.
function computeForces() {
    const nP = S.n;
    S.acc.fill(0);

    for (let c = 0; c < S.networkLen; c++) {
        const t = S.network[c];
        const { adjList, adjStart } = t.adj || buildAdjacency(t);
        for (const i of topologyLeaves(t)) {
            const ix = S.pos[2 * i], iy = S.pos[2 * i + 1];
            let fx = 0, fy = 0;
            const stack = [i, -1];
            const seen = new Set([i]);
            while (stack.length) {
                const from = stack.pop();
                const node = stack.pop();
                for (let k = adjStart[node]; k < adjStart[node + 1]; k++) {
                    const nb = adjList[k];
                    if (nb === from || seen.has(nb)) continue;
                    const [nx, ny] = nodeXY(t, nb);
                    const d = Math.hypot(nx - ix, ny - iy);
                    if (d < COLLAPSE) { seen.add(nb); stack.push(nb, node); }
                    else { fx += (nx - ix) / d; fy += (ny - iy) / d; }
                }
            }
            S.acc[2 * i] = S.tension * fx / S.mass[i];
            S.acc[2 * i + 1] = S.tension * fy / S.mass[i];
        }
    }
}

function topologyLeaves(t) {
    if (!t.leaves) {
        const set = new Set();
        for (let e = 0; e < t.edges.length; e++) if (t.edges[e] < S.n) set.add(t.edges[e]);
        t.leaves = [...set];
    }
    return t.leaves;
}

function buildAdjacency(t) {
    const nNodes = S.n + t.nJ;
    const deg = new Int32Array(nNodes);
    for (let e = 0; e < t.edges.length; e++) deg[t.edges[e]]++;
    const adjStart = new Int32Array(nNodes + 1);
    for (let i = 0; i < nNodes; i++) adjStart[i + 1] = adjStart[i] + deg[i];
    const cursor = adjStart.slice(0, nNodes);
    const adjList = new Int32Array(t.edges.length);
    for (let e = 0; e < t.edges.length; e += 2) {
        const a = t.edges[e], b = t.edges[e + 1];
        adjList[cursor[a]++] = b;
        adjList[cursor[b]++] = a;
    }
    t.adj = { adjList, adjStart };
    return t.adj;
}

/* ------------------------------ integration ------------------------------ */

// Forces for the current positions, relaxed hard. Call whenever the positions
// or the tension are changed from outside the integrator.
function primeForces() {
    relaxAll(400);
    solveBest();
    computeForces();
}

// Velocity Verlet. S.acc is always left current for the new positions, so each
// step needs exactly one pass over the candidate topologies.
function step(dt) {
    for (let i = 0; i < S.n; i++) {
        S.vel[2 * i] += 0.5 * dt * S.acc[2 * i];
        S.vel[2 * i + 1] += 0.5 * dt * S.acc[2 * i + 1];
        S.pos[2 * i] += dt * S.vel[2 * i];
        S.pos[2 * i + 1] += dt * S.vel[2 * i + 1];
    }
    bounce();
    relaxAll(60);
    solveBest();
    computeForces();
    for (let i = 0; i < S.n; i++) {
        S.vel[2 * i] += 0.5 * dt * S.acc[2 * i];
        S.vel[2 * i + 1] += 0.5 * dt * S.acc[2 * i + 1];
    }
}

// perfectly elastic walls
function bounce() {
    for (let i = 0; i < S.n; i++) {
        const r = S.radius[i];
        for (let ax = 0; ax < 2; ax++) {
            const lim = ax === 0 ? S.world.w : S.world.h;
            let p = S.pos[2 * i + ax], v = S.vel[2 * i + ax];
            if (p < r) { p = r + (r - p); v = -v; }
            else if (p > lim - r) { p = (lim - r) - (p - (lim - r)); v = -v; }
            S.pos[2 * i + ax] = Math.min(Math.max(p, r), Math.max(lim - r, r));
            S.vel[2 * i + ax] = v;
        }
    }
}

function energies() {
    let K = 0;
    for (let i = 0; i < S.n; i++) {
        K += 0.5 * S.mass[i] * (S.vel[2 * i] ** 2 + S.vel[2 * i + 1] ** 2);
    }
    S.energy.K = K;
    S.energy.V = S.tension * S.networkL;
}

/* ------------------------------ rendering ------------------------------ */

let dpr = 1;

function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';

    // The arena is the bit of window the controls do not cover, so the walls the
    // quarks bounce off are the ones you can actually see.
    const panel = w > 760 ? 320 : 0;
    const padL = 16, padT = 56, padB = 16, padR = 16 + panel;
    const boxW = Math.max(160, w - padL - padR);
    const boxH = Math.max(160, h - padT - padB);
    const scale = Math.min(boxW, boxH) / 10; // short side spans 10 string-length units

    const old = S.world;
    S.world = { w: boxW / scale, h: boxH / scale, scale, ox: padL, oy: padT };
    if (S.pos) {
        const fx = S.world.w / old.w, fy = S.world.h / old.h;
        for (let i = 0; i < S.n; i++) {
            S.pos[2 * i] *= fx;
            S.pos[2 * i + 1] *= fy;
        }
        seedJunctions();
        S.trail = Array.from({ length: S.n }, () => []);
    }
}

const X = (x) => (S.world.ox + x * S.world.scale) * dpr;
const Y = (y) => (S.world.oy + y * S.world.scale) * dpr;

function drawString(ax, ay, bx, by, flash) {
    const layers = flash
        ? [[14, 0.18], [7, 0.45], [2.8, 1.0]]
        : [[12, 0.07], [6, 0.2], [2.2, 0.8]];
    for (const [w, alpha] of layers) {
        ctx.lineWidth = w * dpr;
        ctx.strokeStyle = flash
            ? `rgba(255, 255, 255, ${alpha})`
            : `rgba(166, 214, 255, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(X(ax), Y(ay));
        ctx.lineTo(X(bx), Y(by));
        ctx.stroke();
    }
}

function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawWalls();
    if (!S.networkLen) return;
    const flash = performance.now() < S.flashUntil;

    // runner-up networks, faded by how far behind they are
    if (S.ghosts) {
        ctx.setLineDash([5 * dpr, 6 * dpr]);
        for (const rival of S.rivals) {
            const alpha = 0.3 * Math.exp(-(rival.L - S.networkL) / 0.6);
            if (alpha < 0.012) continue;
            ctx.lineWidth = 1.5 * dpr;
            ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
            ctx.beginPath();
            for (const t of rival.net) {
                for (let e = 0; e < t.edges.length; e += 2) {
                    const [ax, ay] = nodeXY(t, t.edges[e]);
                    const [bx, by] = nodeXY(t, t.edges[e + 1]);
                    ctx.moveTo(X(ax), Y(ay));
                    ctx.lineTo(X(bx), Y(by));
                }
            }
            ctx.stroke();
        }
        ctx.setLineDash([]);
    }

    if (S.trails) {
        for (let i = 0; i < S.n; i++) {
            const tr = S.trail[i];
            if (tr.length < 4) continue;
            const col = FLAVOURS[S.flavour[i]].color;
            ctx.lineWidth = 1.6 * dpr;
            for (let k = 1; k < tr.length; k++) {
                ctx.strokeStyle = col + hex2(0.42 * (k / tr.length) ** 2);
                ctx.beginPath();
                ctx.moveTo(X(tr[k - 1][0]), Y(tr[k - 1][1]));
                ctx.lineTo(X(tr[k][0]), Y(tr[k][1]));
                ctx.stroke();
            }
        }
    }

    // the winning flux-tube network
    for (let c = 0; c < S.networkLen; c++) {
        const t = S.network[c];
        for (let e = 0; e < t.edges.length; e += 2) {
            const [ax, ay] = nodeXY(t, t.edges[e]);
            const [bx, by] = nodeXY(t, t.edges[e + 1]);
            drawString(ax, ay, bx, by, flash);
        }
    }

    for (let c = 0; c < S.networkLen; c++) {
        const t = S.network[c];
        for (let j = 0; j < t.nJ; j++) drawJunction(t.jpos[2 * j], t.jpos[2 * j + 1]);
    }

    for (let i = 0; i < S.n; i++) drawQuark(i);

    if (S.graph) drawGraph();
}

function drawWalls() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1 * dpr;
    roundRect(X(0), Y(0), S.world.w * S.world.scale * dpr, S.world.h * S.world.scale * dpr, 10 * dpr);
    ctx.stroke();
}

function drawJunction(wx, wy) {
    const x = X(wx), y = Y(wy), r = 4.2 * dpr;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    g.addColorStop(0.35, 'rgba(180, 220, 255, 0.5)');
    g.addColorStop(1, 'rgba(140, 190, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r * 3, 0, Math.PI * 2);
    ctx.fill();
}

function drawQuark(i) {
    const x = X(S.pos[2 * i]), y = Y(S.pos[2 * i + 1]);
    const r = S.radius[i] * S.world.scale * dpr;
    const col = FLAVOURS[S.flavour[i]].color;
    const anti = S.charge[i] < 0;

    const halo = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 2.6);
    halo.addColorStop(0, col + hex2(0.4));
    halo.addColorStop(1, col + '00');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.6, 0, Math.PI * 2);
    ctx.fill();

    if (anti) {
        ctx.lineWidth = Math.max(2 * dpr, r * 0.34);
        ctx.strokeStyle = col;
        ctx.fillStyle = 'rgba(11, 13, 22, 0.85)';
        ctx.beginPath();
        ctx.arc(x, y, r * 0.86, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    } else {
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.35, col);
        g.addColorStop(1, shade(col, 0.55));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.fillStyle = anti ? col : 'rgba(10, 12, 20, 0.9)';
    ctx.font = `600 ${Math.max(10, r * 1.05)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(S.flavour[i] + (anti ? BAR : ''), x, y + (anti ? r * 0.06 : r * 0.04));
}

function drawGraph() {
    const h = S.history;
    if (h.length < 2) return;
    const w = 206 * dpr, ht = 58 * dpr;
    const x0 = X(0) + 10 * dpr, y0 = Y(S.world.h) - ht - 10 * dpr;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 1 * dpr;
    roundRect(x0, y0, w, ht, 8 * dpr);
    ctx.fill();
    ctx.stroke();

    let max = 1e-9;
    for (const s of h) max = Math.max(max, s.K + s.V);
    const line = (key, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5 * dpr;
        ctx.beginPath();
        for (let k = 0; k < h.length; k++) {
            const px = x0 + (w - 2) * (k / (HIST_LEN - 1)) + 1;
            const py = y0 + ht - 4 * dpr - (ht - 8 * dpr) * (key(h[k]) / max);
            k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
    };
    line((s) => s.V, 'rgba(166, 214, 255, 0.95)');
    line((s) => s.K, 'rgba(255, 196, 107, 0.95)');
    line((s) => s.K + s.V, 'rgba(255, 255, 255, 0.55)');

    ctx.font = `${9 * dpr}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(166, 214, 255, 0.9)';
    ctx.fillText('σL', x0 + 7 * dpr, y0 + 5 * dpr);
    ctx.fillStyle = 'rgba(255, 196, 107, 0.9)';
    ctx.fillText('K', x0 + 30 * dpr, y0 + 5 * dpr);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText('E', x0 + 46 * dpr, y0 + 5 * dpr);
}

function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function hex2(a) {
    return Math.round(Math.min(Math.max(a, 0), 1) * 255).toString(16).padStart(2, '0');
}

function shade(hexColor, f) {
    const n = parseInt(hexColor.slice(1), 16);
    const r = Math.round(((n >> 16) & 255) * f);
    const g = Math.round(((n >> 8) & 255) * f);
    const b = Math.round((n & 255) * f);
    return `rgb(${r}, ${g}, ${b})`;
}

/* ------------------------------ UI ------------------------------ */

const el = (id) => document.getElementById(id);

function buildPresetOptions() {
    const sel = el('preset');
    PRESETS.forEach((p, i) => {
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = p.name;
        sel.appendChild(o);
    });
    sel.value = String(S.preset);
}

function formatCount(v) {
    if (v < 1e4) return String(Math.round(v));
    return v.toExponential(1).replace('e+', '×10^');
}

function updateStats() {
    energies();
    el('content').textContent = S.flavour
        .map((f, i) => f + (S.charge[i] < 0 ? BAR : ''))
        .join(' ');
    el('topology').textContent = S.label;
    el('candidates').textContent = formatCount(S.networks);
    el('cap').textContent = S.cap >= S.n ? 'all (' + S.n + ')' : S.cap;
    el('length').textContent = S.networkL.toFixed(3);
    el('gap').textContent = Number.isFinite(S.gap) ? '+' + S.gap.toFixed(3) : '—';
    el('pot').textContent = S.energy.V.toFixed(3);
    el('kin').textContent = S.energy.K.toFixed(3);
    el('tot').textContent = (S.energy.K + S.energy.V).toFixed(3);
    el('flips').textContent = S.flips;
}

function syncPlasmaRow() {
    el('plasma-row').style.display = PRESETS[S.preset].plasma ? 'flex' : 'none';
}

function bindUI() {
    el('preset').addEventListener('change', (e) => {
        S.preset = +e.target.value;
        syncPlasmaRow();
        setupPreset(S.preset);
    });
    const slider = (id, key, fmt, onChange) => {
        el(id).addEventListener('input', (e) => {
            S[key] = +e.target.value;
            el(id + '-label').textContent = fmt(S[key]);
            if (onChange) onChange();
        });
        el(id + '-label').textContent = fmt(S[key]);
    };
    slider('tension', 'tension', (v) => v.toFixed(2), primeForces);
    slider('speed', 'speed', (v) => v.toFixed(2));
    slider('kick', 'kick', (v) => v.toFixed(1));
    slider('plasma', 'plasmaSize', (v) => String(v), () => {
        if (PRESETS[S.preset].plasma) setupPreset(S.preset);
    });

    for (const id of ['ghosts', 'trails', 'graph']) {
        el(id).checked = S[id];
        el(id).addEventListener('change', (e) => { S[id] = e.target.checked; });
    }
    el('randomize').addEventListener('click', randomize);
    el('pause').addEventListener('click', togglePause);
    el('panel-toggle').addEventListener('click', () => el('panel').classList.toggle('open'));

    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space') { e.preventDefault(); togglePause(); }
        if (e.key === 'r' || e.key === 'R') randomize();
    });

    // click near a quark to kick it
    canvas.addEventListener('pointerdown', (e) => {
        const rect = canvas.getBoundingClientRect();
        const x = (e.clientX - rect.left - S.world.ox) / S.world.scale;
        const y = (e.clientY - rect.top - S.world.oy) / S.world.scale;
        let hit = -1, bestD = Infinity;
        for (let i = 0; i < S.n; i++) {
            const d = Math.hypot(S.pos[2 * i] - x, S.pos[2 * i + 1] - y);
            if (d < bestD) { bestD = d; hit = i; }
        }
        if (hit < 0 || bestD > Math.max(0.5, S.radius[hit] * 3)) return;
        const a = Math.random() * Math.PI * 2;
        const v = Math.max(0.8, S.kick) * 1.4;
        S.vel[2 * hit] += v * Math.cos(a);
        S.vel[2 * hit + 1] += v * Math.sin(a);
    });
}

function togglePause() {
    S.paused = !S.paused;
    el('pause').textContent = S.paused ? '▶ Resume' : '⏸ Pause';
}

/* ------------------------------ main loop ------------------------------ */

let last = performance.now();
let statClock = 0;

function frame(now) {
    const wall = Math.min((now - last) / 1000, 0.05);
    last = now;

    if (!S.paused) {
        const total = wall * S.speed * 1.2;
        const cap = S.n > 6 ? 6 : 12; // a big plasma costs more per step; take fewer
        const sub = Math.max(1, Math.min(cap, Math.ceil(total / 0.004)));
        const dt = total / sub;
        for (let k = 0; k < sub; k++) step(dt);

        if (S.trails) {
            for (let i = 0; i < S.n; i++) {
                const tr = S.trail[i];
                tr.push([S.pos[2 * i], S.pos[2 * i + 1]]);
                if (tr.length > TRAIL_LEN) tr.shift();
            }
        }
        energies();
        S.history.push({ K: S.energy.K, V: S.energy.V });
        if (S.history.length > HIST_LEN) S.history.shift();
    }

    if (S.ghosts || !S.paused) solveRivals();
    render();

    statClock += wall;
    if (statClock > 0.12) { statClock = 0; updateStats(); }

    requestAnimationFrame(frame);
}

window.addEventListener('resize', resize);
buildPresetOptions();
bindUI();
syncPlasmaRow();
resize();
setupPreset(S.preset);
updateStats();
requestAnimationFrame(frame);
