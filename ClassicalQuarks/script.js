'use strict';

/* ---------------------------------------------------------------------------
   Classical quarks on a QCD string: dynamics, drawing and controls.

   The potential V = sigma * L and the shortest string network behind it live in
   solver.js. This file moves the quarks under those forces with velocity Verlet.
--------------------------------------------------------------------------- */

/* ------------------------------ flavours ------------------------------ */

const FLAVOURS = {
    // masses are constituent-quark masses in units of m_u (336 MeV)
    u: { mass: 1.00, color: '#ff6b7d' },
    d: { mass: 1.01, color: '#5fd39a' },
    s: { mass: 1.45, color: '#ffd166' },
    c: { mass: 4.61, color: '#c792ea' },
    b: { mass: 14.08, color: '#ff9f43' },
};

// Everything but the plasma is a scattering experiment: each beam is a hadron
// (or a bare quark) and they are all fired at the same point.
const PRESETS = [
    { name: 'Quark plasma — random mix', plasma: true },
    { name: 'Meson — π⁺ (u d̄)', beams: [['u'], ['-d']] },
    { name: 'Heavy–light meson — B⁻ (b ū)', beams: [['b'], ['-u']] },
    { name: 'Baryon — proton (u u d)', beams: [['u'], ['u'], ['d']] },
    { name: 'Baryon — Ω⁻ (s s s)', beams: [['s'], ['s'], ['s']] },
    { name: 'Antibaryon — p̄ (ū ū d̄)', beams: [['-u'], ['-u'], ['-d']] },
    { name: 'Tetraquark — T_cc (c ū → ← c d̄)', beams: [['c', '-u'], ['c', '-d']] },
    { name: 'Two mesons — flip-flop (u d̄ → ← d ū)', beams: [['u', '-d'], ['d', '-u']] },
    { name: 'Pentaquark — P_c (u u d → ← c c̄)', beams: [['u', 'u', 'd'], ['c', '-c']] },
    { name: 'Deuteron — p + n (u u d → ← u d d)', beams: [['u', 'u', 'd'], ['u', 'd', 'd']] },
    { name: 'Dibaryon — H (u d s → ← u d s)', beams: [['u', 'd', 's'], ['u', 'd', 's']] },
    { name: 'Baryon–antibaryon — p p̄', beams: [['u', 'u', 'd'], ['-u', '-u', '-d']] },
];

/* ------------------------------ simulation state ------------------------------ */

const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');

const S = {
    preset: 0,
    tension: 1,
    speed: 1,
    kick: 1.5,
    plasmaSize: 20,
    ghosts: true,
    trails: true,
    graph: true,
    paused: false,

    n: 0,
    flavour: [],
    charge: [],
    mass: null,
    radius: null,
    pos: null,         // the quark part of solver.xy
    vel: null,
    force: null,

    solver: null,
    label: '—',
    rivals: [],
    rivalsStale: true,

    flips: 0,
    trail: null,       // ring buffer: TRAIL_LEN snapshots of pos
    trailHead: 0,
    trailCount: 0,
    history: [],
    world: { w: 10, h: 10, scale: 80, ox: 0, oy: 0 },
    energy: { K: 0, V: 0 },
};

const TRAIL_LEN = 150;
const TRAIL_BANDS = 10; // steps in the fade along a trail
const HIST_LEN = 260;
const MAX_DT = 0.004;
const MAX_SUBSTEPS = 16;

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

function setContent(content) {
    const n = content.length;
    S.n = n;
    S.flavour = content.map((c) => c.replace('-', ''));
    S.charge = content.map((c) => (c[0] === '-' ? -1 : 1));
    S.mass = Float64Array.from(S.flavour, (f) => FLAVOURS[f].mass);
    S.radius = S.mass.map((m) => 0.15 * Math.cbrt(m));
    S.solver = makeSolver(S.charge);
    S.pos = S.solver.xy.subarray(0, 2 * n);
    S.vel = new Float64Array(2 * n);
    S.force = new Float64Array(2 * n);
    S.trail = new Float32Array(2 * n * TRAIL_LEN);
}

// Deal the current preset afresh.
function randomize() {
    const { plasma, beams } = PRESETS[S.preset];
    setContent(plasma ? randomPlasmaContent(S.plasmaSize) : beams.flat());
    if (plasma) scatterPlasma();
    else aimBeams(beams);
    zeroMomentum();
    clearTrails();
    S.history = [];
    primeForces(); // pick the opening network
    S.flips = 0;
}

// quarks strewn across the whole arena, moving every which way
function scatterPlasma() {
    const m = 0.8;
    for (let i = 0; i < S.n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = S.kick * (0.5 + Math.random());
        S.pos[2 * i] = m + Math.random() * (S.world.w - 2 * m);
        S.pos[2 * i + 1] = m + Math.random() * (S.world.h - 2 * m);
        S.vel[2 * i] = v * Math.cos(a);
        S.vel[2 * i + 1] = v * Math.sin(a);
    }
}

// Beams start evenly spaced around the centre of the arena and are fired at it,
// each passing it by the same small impact parameter. Two beams come in along
// the arena's long side.
function aimBeams(beams) {
    const { w, h } = S.world;
    const pair = beams.length === 2;
    const reach = pair ? 0.32 * Math.min(Math.max(w, h), 16) : 0.36 * Math.min(w, h);
    const tilt = pair
        ? (w >= h ? 0 : Math.PI / 2) + (Math.random() - 0.5) * 0.4
        : Math.random() * Math.PI * 2;
    const impact = (0.1 + 0.25 * Math.random()) * (Math.random() < 0.5 ? -1 : 1);

    let first = 0;
    beams.forEach((beam, b) => {
        const a = tilt + (2 * Math.PI * b) / beams.length;
        const c = Math.cos(a), s = Math.sin(a);
        placeHadron(first, beam.length,
            w / 2 + reach * c - impact * s, h / 2 + reach * s + impact * c,
            -S.kick * c, -S.kick * s);
        first += beam.length;
    });
}

// A bound hadron in flight: its quarks circle their common centre of mass at
// the speed for which the string tension supplies the centripetal force.
function placeHadron(first, count, x, y, vx, vy) {
    const size = 0.55, phase = Math.random() * Math.PI * 2, spin = Math.random() < 0.5 ? -1 : 1;
    let M = 0, mx = 0, my = 0, px = 0, py = 0;
    for (let k = 0; k < count; k++) {
        const i = first + k, m = S.mass[i];
        const a = phase + (2 * Math.PI * k) / count;
        // in a meson the lighter quark takes the wider orbit
        const r = count === 1 ? 0
            : count === 2 ? 2 * size * S.mass[first + 1 - k] / (S.mass[first] + S.mass[first + 1])
                : size;
        const v = spin * Math.sqrt(S.tension * r / m);
        S.pos[2 * i] = r * Math.cos(a);
        S.pos[2 * i + 1] = r * Math.sin(a);
        S.vel[2 * i] = -v * Math.sin(a);
        S.vel[2 * i + 1] = v * Math.cos(a);
        M += m;
        mx += m * S.pos[2 * i]; my += m * S.pos[2 * i + 1];
        px += m * S.vel[2 * i]; py += m * S.vel[2 * i + 1];
    }
    for (let i = first; i < first + count; i++) {
        S.pos[2 * i] += x - mx / M;
        S.pos[2 * i + 1] += y - my / M;
        S.vel[2 * i] += vx - px / M;
        S.vel[2 * i + 1] += vy - py / M;
    }
}

function clearTrails() {
    S.trailHead = 0;
    S.trailCount = 0;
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

// "2 mesons + baryon", largest clusters first
function describe(network) {
    const counts = new Map();
    for (const t of [...network].sort((p, q) => q.size - p.size || p.kind.localeCompare(q.kind))) {
        counts.set(t.kind, (counts.get(t.kind) || 0) + 1);
    }
    return [...counts].map(([kind, c]) => (c > 1 ? c + ' ' + kind + 's' : kind)).join(' + ');
}

/* ------------------------------ integration ------------------------------ */

// Solve from scratch. Call whenever the positions or the tension are changed
// from outside the integrator.
function primeForces() {
    S.solver.reset();
    S.label = describe(S.solver.network);
    S.rivalsStale = true;
    stringForces(S.solver, S.tension, S.force);
}

function halfKick(dt) {
    for (let i = 0; i < S.n; i++) {
        const f = 0.5 * dt / S.mass[i];
        S.vel[2 * i] += f * S.force[2 * i];
        S.vel[2 * i + 1] += f * S.force[2 * i + 1];
    }
}

// Light up the clusters that a recombination has just made.
function flashNew(before, after) {
    const until = performance.now() + 420;
    const old = new Map(before.map((t) => [t.key, t.flashUntil]));
    for (const t of after) t.flashUntil = old.has(t.key) ? old.get(t.key) : until;
}

// Velocity Verlet. S.force is always left current for the new positions, so each
// step needs exactly one solve.
function step(dt) {
    halfKick(dt);
    for (let i = 0; i < 2 * S.n; i++) S.pos[i] += dt * S.vel[i];
    bounce();
    const before = S.solver.network;
    if (S.solver.update()) {
        S.flips++;
        flashNew(before, S.solver.network);
        S.label = describe(S.solver.network);
    }
    stringForces(S.solver, S.tension, S.force);
    halfKick(dt);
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
    S.energy.V = S.tension * S.solver.length;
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

    sprites.clear();
    const old = S.world;
    S.world = { w: boxW / scale, h: boxH / scale, scale, ox: padL, oy: padT };
    if (S.pos) {
        const fx = S.world.w / old.w, fy = S.world.h / old.h;
        for (let i = 0; i < S.n; i++) {
            S.pos[2 * i] *= fx;
            S.pos[2 * i + 1] *= fy;
        }
        clearTrails();
        primeForces();
    }
}

const X = (x) => (S.world.ox + x * S.world.scale) * dpr;
const Y = (y) => (S.world.oy + y * S.world.scale) * dpr;

function strokeStrings(net) { // every string of a network as one path
    const xy = S.solver.xy;
    ctx.beginPath();
    for (const { edges } of net) {
        for (let e = 0; e < edges.length; e += 2) {
            const a = 2 * edges[e], b = 2 * edges[e + 1];
            ctx.moveTo(X(xy[a]), Y(xy[a + 1]));
            ctx.lineTo(X(xy[b]), Y(xy[b + 1]));
        }
    }
    ctx.stroke();
}

function drawStrings(net, rgb, layers) {
    for (const [w, alpha] of layers) {
        ctx.lineWidth = w * dpr;
        ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
        strokeStrings(net);
    }
}

function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawWalls();

    const { network, length, xy } = S.solver;
    if (S.ghosts) drawRivals(length);
    if (S.trails) drawTrails();

    // the winning flux-tube network
    const now = performance.now();
    drawStrings(network.filter((t) => now >= t.flashUntil), '166, 214, 255',
        [[12, 0.07], [6, 0.2], [2.2, 0.8]]);
    drawStrings(network.filter((t) => now < t.flashUntil), '255, 255, 255',
        [[14, 0.18], [7, 0.45], [2.8, 1.0]]);
    for (const t of network) {
        for (let j = t.j0; j < t.j0 + t.nJ; j++) stamp(junctionSprite(), xy[2 * j], xy[2 * j + 1]);
    }

    for (let i = 0; i < S.n; i++) {
        stamp(quarkSprite(S.flavour[i], S.charge[i] < 0, S.radius[i]), S.pos[2 * i], S.pos[2 * i + 1]);
    }

    if (S.graph) drawGraph();
}

// runner-up networks, faded by how far behind they are
function drawRivals(length) {
    ctx.setLineDash([5 * dpr, 6 * dpr]);
    ctx.lineWidth = 1.5 * dpr;
    for (const rival of S.rivals) {
        const alpha = 0.3 * Math.exp(-(rival.L - length) / 0.6);
        if (alpha < 0.012) continue;
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
        strokeStrings(rival.net);
    }
    ctx.setLineDash([]);
}

function recordTrail() {
    S.trail.set(S.pos, 2 * S.n * S.trailHead);
    S.trailHead = (S.trailHead + 1) % TRAIL_LEN;
    S.trailCount = Math.min(S.trailCount + 1, TRAIL_LEN);
}

// The fade is drawn in a few bands of constant opacity, one path each.
function drawTrails() {
    const { trail, trailCount: count, trailHead, n } = S;
    if (count < 4) return;
    const oldest = trailHead - count + TRAIL_LEN;
    const segments = count - 1;
    ctx.lineWidth = 1.6 * dpr;
    ctx.lineCap = 'butt'; // round caps would show as dots where bands meet
    for (let i = 0; i < n; i++) {
        const col = FLAVOURS[S.flavour[i]].color;
        for (let b = 0; b < TRAIL_BANDS; b++) {
            const from = Math.floor(segments * b / TRAIL_BANDS);
            const to = Math.floor(segments * (b + 1) / TRAIL_BANDS);
            if (from === to) continue;
            ctx.strokeStyle = col + hex2(0.42 * ((b + 0.75) / TRAIL_BANDS) ** 2);
            ctx.beginPath();
            for (let k = from; k <= to; k++) {
                const o = 2 * (n * ((oldest + k) % TRAIL_LEN) + i);
                if (k === from) ctx.moveTo(X(trail[o]), Y(trail[o + 1]));
                else ctx.lineTo(X(trail[o]), Y(trail[o + 1]));
            }
            ctx.stroke();
        }
    }
    ctx.lineCap = 'round';
}

function drawWalls() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1 * dpr;
    roundRect(X(0), Y(0), S.world.w * S.world.scale * dpr, S.world.h * S.world.scale * dpr, 10 * dpr);
    ctx.stroke();
}

/* Quarks and junctions are gradients and text, which are slow to draw afresh, so
   each kind is painted once into a small canvas and stamped from there. */

const sprites = new Map(); // emptied when the scale changes

function sprite(key, half, paint) {
    let c = sprites.get(key);
    if (!c) {
        c = document.createElement('canvas');
        c.width = c.height = 2 * Math.ceil(half);
        const g = c.getContext('2d');
        g.translate(c.width / 2, c.height / 2);
        paint(g);
        sprites.set(key, c);
    }
    return c;
}

function stamp(img, wx, wy) {
    ctx.drawImage(img, X(wx) - img.width / 2, Y(wy) - img.height / 2);
}

function disc(g, r) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
}

function junctionSprite() {
    const r = 12.6 * dpr;
    return sprite('junction', r, (g) => {
        const glow = g.createRadialGradient(0, 0, 0, 0, 0, r);
        glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        glow.addColorStop(0.35, 'rgba(180, 220, 255, 0.5)');
        glow.addColorStop(1, 'rgba(140, 190, 255, 0)');
        g.fillStyle = glow;
        disc(g, r);
        g.fill();
    });
}

function quarkSprite(flavour, anti, radius) {
    const r = radius * S.world.scale * dpr;
    return sprite(flavour + anti, r * 2.6, (g) => {
        const col = FLAVOURS[flavour].color;
        const halo = g.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2.6);
        halo.addColorStop(0, col + hex2(0.4));
        halo.addColorStop(1, col + '00');
        g.fillStyle = halo;
        disc(g, r * 2.6);
        g.fill();

        if (anti) {
            g.lineWidth = Math.max(2 * dpr, r * 0.34);
            g.strokeStyle = col;
            g.fillStyle = 'rgba(11, 13, 22, 0.85)';
            disc(g, r * 0.86);
            g.fill();
            g.stroke();
        } else {
            const ball = g.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
            ball.addColorStop(0, '#ffffff');
            ball.addColorStop(0.35, col);
            ball.addColorStop(1, shade(col, 0.55));
            g.fillStyle = ball;
            disc(g, r);
            g.fill();
        }

        g.fillStyle = anti ? col : 'rgba(10, 12, 20, 0.9)';
        g.font = `600 ${Math.max(10, r * 1.05)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(flavour + (anti ? BAR : ''), 0, r * (anti ? 0.06 : 0.04));
    });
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

// "u d̄ s", or "4u 3d̄ 2s" once there are too many to list one by one
function describeContent() {
    const names = S.flavour.map((f, i) => f + (S.charge[i] < 0 ? BAR : ''));
    if (S.n <= FULL_MAX) return names.join(' ');
    const counts = new Map();
    for (const q of names.sort()) counts.set(q, (counts.get(q) || 0) + 1);
    return [...counts].map(([q, c]) => c + q).join(' ');
}

function updateStats() {
    energies();
    const { cap, networks, length } = S.solver;
    el('content').textContent = describeContent();
    el('topology').textContent = S.label;
    el('candidates').textContent = formatCount(networks);
    el('cap').textContent = cap >= S.n ? 'all (' + S.n + ')' : cap;
    el('length').textContent = length.toFixed(3);
    el('gap').textContent = S.rivals.length ? '+' + (S.rivals[0].L - length).toFixed(3) : '—';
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
        randomize();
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
    slider('plasma', 'plasmaSize', (v) => String(v), randomize);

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
        const sub = Math.max(1, Math.min(MAX_SUBSTEPS, Math.ceil(total / MAX_DT)));
        for (let k = 0; k < sub; k++) step(total / sub);
        S.rivalsStale = true;
        recordTrail();
        energies();
        S.history.push({ K: S.energy.K, V: S.energy.V });
        if (S.history.length > HIST_LEN) S.history.shift();
    }

    if (S.rivalsStale) {
        S.rivals = S.solver.rivals();
        S.rivalsStale = false;
    }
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
randomize();
updateStats();
requestAnimationFrame(frame);
