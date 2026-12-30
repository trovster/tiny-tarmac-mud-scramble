import type { Corner, Ground, Patch, Stretch, TrackDef } from './Tracks'

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** From the edge of the road to the barrier: room for two wheels (m). */
export const VERGE = 1.7
/** Half the width of the road at the start, where all six cars line up side by side (m). */
export const START = 8.8
/**
 * The road at one point. `yaw` is the way it goes, as three.js turns things: forward is (sin, cos) in (x, z), and right of
 * that is (-cos, sin). Curvature is 1 / radius, and positive to the right, like every sideways distance. `half` is half its width.
 */
export interface Frame { x: number; z: number; yaw: number; curve: number; half: number }
/** A corner as driven: where it starts and ends (m), and its inside, 1 for right and -1 for left. */
export interface Bend { from: number; to: number; side: 1 | -1; radius: number }
/** Mud or water on the road: its middle (m round, and m right), and how long and wide it is. */
export interface Puddle { kind: 'mud' | 'water'; s: number; d: number; length: number; width: number }
/** Where this road and the other one part and meet again, and between those, where there is room for a barrier between them (m round this one). */
export interface Fork { split: number; open: number; close: number; merge: number }
interface Piece { s: number; length: number; x: number; z: number; yaw: number; curve: number }

/**
 * The middle of the road, as exact straight lines and arcs, measured from the start line. The joker lap is a second track, a whole lap
 * long, that is the same as the first except between `fork.split` and `fork.merge`. Each has the other as `other`.
 */
export class Track {
  readonly def: TrackDef
  readonly length: number
  readonly bends: Bend[] = []
  /** Evenly spaced points round the lap, `step` apart. */
  readonly points: Frame[]
  readonly step: number
  readonly puddles: Puddle[] = []
  readonly joker: boolean
  other!: Track
  fork!: Fork
  private kerbs: [left: Uint8Array, right: Uint8Array]
  private loose: Uint8Array

  constructor(def: TrackDef, main?: Track) {
    this.def = def; this.joker = !!main
    const { after, until } = def.joker, corners: Corner[] = main ? [...def.corners.slice(0, after + 1), ...def.joker.corners, ...def.corners.slice(until)] : def.corners
    const n = corners.length, at = (i: number) => corners[(i + n) % n], name = def.name + (main ? ' joker' : '')
    const way = corners.map(([x, z], i) => { const [u, w] = at(i + 1); return { yaw: Math.atan2(u - x, w - z), length: Math.hypot(u - x, w - z) } })
    // How far each corner's arc starts before the corner itself.
    const cut = corners.map(([, , r], i) => r * Math.tan(Math.abs(wrap(way[i].yaw - way[(i + n - 1) % n].yaw)) / 2))
    const pieces: Piece[] = []
    let s = -(def.start - cut[0])
    for (let i = 0; i < n; i++) {
      const [x, z] = at(i), { yaw, length } = way[i], next = (i + 1) % n, straight = length - cut[i] - cut[next]
      if (straight < 0) throw new Error(`${name}: corners ${i} and ${next} overlap by ${(-straight).toFixed(1)} m`)
      const sx = Math.sin(yaw), cz = Math.cos(yaw)
      pieces.push({ s, length: straight, x: x + sx * cut[i], z: z + cz * cut[i], yaw, curve: 0 }); s += straight
      const turn = -wrap(way[next].yaw - yaw), r = at(next)[2], side = Math.sign(turn) as 1 | -1, arc = Math.abs(turn) * r
      pieces.push({ s, length: arc, x: x + sx * (length - cut[next]), z: z + cz * (length - cut[next]), yaw, curve: side / r })
      this.bends.push({ from: s, to: s + arc, side, radius: r }); s += arc
    }
    this.length = s - pieces[0].s
    const count = Math.round(this.length / 16) * 16 // the racing line is found at 1/16 of the detail, then 1/8, and so on
    this.step = this.length / count
    if (main) {
      const split = this.bends[after].from, merge = this.bends[after + def.joker.corners.length - 1].to, extra = this.length - main.length
      this.other = main; main.other = this
      this.fork = { split, open: split, close: merge, merge }; main.fork = { split, open: split, close: merge - extra, merge: merge - extra }
    }
    const first = this.bends[0].from
    this.points = Array.from({ length: count }, (_, i) => {
      let d = i * this.step
      if (d > s) d -= this.length
      const lap = i * this.step, before = lap - this.length // before the line, as a negative distance
      const wide = Math.max(clamp((first - 6 - lap) / 42, 0, 1), clamp((before + 46) / 26, 0, 1))
      let half = def.half + (START - def.half) * ease(wide)
      if (main) half -= 1.1 * ease(clamp(Math.min(lap - this.fork.split - 8, this.fork.merge - 8 - lap) / 24, 0, 1))
      return { ...along(pieces.findLast(p => p.s <= d + 1e-9)!, d), half }
    })
    // What it's made of. The joker shares everything outside the fork with the main road.
    this.loose = new Uint8Array(count)
    const lay = (dirt: Stretch[], from: number, long: number) => { for (const [a, b] of dirt) for (let k = Math.ceil((from + a * long) / this.step); k * this.step <= from + b * long; k++) this.loose[k % count] = 1 }
    const spill = (patches: Patch[], from: number, long: number) => { for (const [kind, u, d, length, width] of patches) this.puddles.push({ kind, s: from + u * long, d, length, width }) }
    if (main) {
      const { split, merge } = this.fork, extra = this.length - main.length
      for (let i = 0; i < count; i++) { const lap = i * this.step; if (lap < split) this.loose[i] = main.loose[main.index(lap)]; else if (lap > merge) this.loose[i] = main.loose[main.index(lap - extra)] }
      lay(def.joker.dirt, split, merge - split); spill(def.joker.patches, split, merge - split)
      for (const p of main.puddles) if (p.s < main.fork.split || p.s > main.fork.merge) this.puddles.push(p.s < split ? p : { ...p, s: p.s + extra })
    } else { lay(def.dirt, 0, this.length); spill(def.patches, 0, this.length) }

    this.kerbs = [new Uint8Array(count), new Uint8Array(count)]
    for (const b of this.bends) { // round the inside, and along the outside on the way out, where there's tarmac to put a kerb beside
      this.paint(b.side, b.from - 3, b.to + 3)
      this.paint(-b.side as 1 | -1, b.to - 1, b.to + 11)
    }
    if (main) { this.part(); main.part() } else new Track(def, this)
  }
  /** Finds where the two roads are far enough apart for a barrier. */
  private part() {
    const { fork, other } = this, clear = (s: number) => { const p = this.at(s); return other.distance(p.x, p.z) > p.half + other.def.half + VERGE * 2 }
    while (fork.open < fork.merge && !clear(fork.open)) fork.open += 0.5
    while (fork.close > fork.open && !clear(fork.close)) fork.close -= 0.5
  }
  private paint(side: 1 | -1, from: number, to: number) { for (let s = from; s <= to; s += this.step / 2) if (this.ground(s) === 'tarmac') this.kerbs[side > 0 ? 1 : 0][this.index(s)] = 1 }
  /** The nearest of `points`. */
  index(s: number) { const n = this.points.length; return ((Math.round(s / this.step) % n) + n) % n }
  kerb(s: number, side: number) { return this.kerbs[side > 0 ? 1 : 0][this.index(s)] === 1 }
  /** What the road is made of, and what is on it at one place. */
  ground(s: number): 'tarmac' | 'dirt' { return this.loose[this.index(s)] ? 'dirt' : 'tarmac' }
  surface(s: number, d: number): Ground {
    for (const p of this.puddles) if (((s - p.s) * 2 / p.length) ** 2 + ((d - p.d) * 2 / p.width) ** 2 < 1) return p.kind
    return this.ground(s)
  }
  /** Distance round the lap, from 0 up to its length. */
  lap(s: number) { return ((s % this.length) + this.length) % this.length }
  at(s: number): Frame {
    const u = this.lap(s) / this.step, n = this.points.length, i = Math.floor(u) % n, t = u - Math.floor(u), a = this.points[i], b = this.points[(i + 1) % n]
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: a.yaw + wrap(b.yaw - a.yaw) * t, curve: t < 0.5 ? a.curve : b.curve, half: a.half + (b.half - a.half) * t }
  }
  /** From the middle of the road to the barrier (m). */
  edge(s: number) { return this.at(s).half + VERGE }
  /** A place beside the middle of the road: `d` to the right. */
  beside(s: number, d: number) { const f = this.at(s); return { x: f.x - Math.cos(f.yaw) * d, z: f.z + Math.sin(f.yaw) * d, yaw: f.yaw } }
  /** Where a point is on the road. It only looks near `hint`, so a car can't jump to another part that passes close by. */
  locate(x: number, z: number, hint: number) {
    const n = this.points.length, from = this.index(hint)
    let best = Infinity, near = from
    for (let k = -10; k <= 10; k++) {
      const i = (from + k + n) % n, p = this.points[i], d = (p.x - x) ** 2 + (p.z - z) ** 2
      if (d < best) { best = d; near = i }
    }
    const p = this.points[near], s = near * this.step + clamp((x - p.x) * Math.sin(p.yaw) + (z - p.z) * Math.cos(p.yaw), -this.step, this.step), f = this.at(s)
    return { s: this.lap(s), d: -(x - f.x) * Math.cos(f.yaw) + (z - f.z) * Math.sin(f.yaw), frame: f }
  }
  /** Metres from the middle of the road, anywhere on the lap. */
  distance(x: number, z: number) { let best = Infinity; for (const p of this.points) best = Math.min(best, (p.x - x) ** 2 + (p.z - z) ** 2); return Math.sqrt(best) }
  /** How far outside this road's barriers a point is (m): negative on the road. */
  outside(x: number, z: number) { let best = Infinity, half = 0; for (const p of this.points) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; half = p.half } } return Math.sqrt(best) - half - VERGE }
  /** Shortest way round from one distance to another: ahead is positive. */
  gap(from: number, to: number) { const g = this.lap(to - from); return g > this.length / 2 ? g - this.length : g }

  /** Whether a distance is on the part that only this road has. */
  apart(s: number) { return s > this.fork.split && s < this.fork.merge }
  /** Whether a distance is where the two roads run into each other. */
  joined(s: number) { const f = this.fork; return s > f.split && s < f.open || s > f.close && s < f.merge }
  /** The same place on the other road, or undefined where it isn't on it. Where they join it is close, not exact. */
  across(s: number) {
    const f = this.fork, o = this.other.fork
    return s < f.open ? s : s > f.close ? s - f.merge + o.merge : undefined
  }
  /** How far round the main lap it counts as, so that cars on either road can be put in order. */
  progress(s: number) {
    if (!this.joker || s <= this.fork.split) return s
    const { split, merge } = this.fork, end = this.other.fork.merge
    return s >= merge ? s - merge + end : split + (s - split) * (end - split) / (merge - split)
  }
}
const ease = (t: number) => t * t * (3 - 2 * t)

function along(p: Piece, s: number) {
  const t = s - p.s, yaw = p.yaw - p.curve * t
  if (!p.curve) return { x: p.x + Math.sin(yaw) * t, z: p.z + Math.cos(yaw) * t, yaw, curve: 0 }
  const r = 1 / p.curve, cx = p.x - Math.cos(p.yaw) * r, cz = p.z + Math.sin(p.yaw) * r
  return { x: cx + Math.cos(yaw) * r, z: cz - Math.sin(yaw) * r, yaw, curve: p.curve }
}

/** The way round that bends least, as metres right of the middle at each point, and how tight it is there. All the rivals share it. */
export interface RacingLine { track: Track; offset: Float32Array; curve: Float32Array }
const lines = new WeakMap<Track, RacingLine>()
/** Runs work that comes in slices all the way to the end. */
export function finish<T>(work: Generator<void, T>) { for (;;) { const r = work.next(); if (r.done) return r.value } }
export const racingLine = (track: Track) => finish(plot(track))
/** Finds a track's racing line, in slices of a millisecond or so, and remembers it. */
export function* plot(track: Track): Generator<void, RacingLine> {
  const known = lines.get(track)
  if (known) return known
  const { points } = track, n = points.length
  const right = points.map(p => [-Math.cos(p.yaw), Math.sin(p.yaw)])
  // Onto the kerbs where there are any, and off the verge where there aren't.
  const limits = [-1, 1].map(side => Float64Array.from({ length: n }, (_, i) => track.kerb(i * track.step, side) ? points[i].half - 0.35 : points[i].half - 1.35))
  const limit = (i: number, side: number) => limits[side > 0 ? 1 : 0][i]
  let d = new Float64Array(n), every = 16
  for (; every >= 2; every /= 2) {
    const m = n / every, x = new Float64Array(m), z = new Float64Array(m)
    const place = (j: number) => { const i = j * every; x[j] = points[i].x + right[i][0] * d[i]; z[j] = points[i].z + right[i][1] * d[i] }
    // The middle of every real corner is on its inside edge. The rest of the line swings out to suit.
    const pins = new Set<number>()
    for (const b of track.bends) if ((b.to - b.from) / b.radius > 0.6) { const j = Math.round(track.index((b.from + b.to) / 2) / every) % m; pins.add(j); d[j * every] = b.side * limit(j * every, b.side) }
    for (let j = 0; j < m; j++) place(j)
    for (let pass = 0; pass < 1500; pass++) { if (pass % 50 === 0) yield; for (let j = 0; j < m; j++) if (!pins.has(j)) { // slide each point sideways to where the bending round it is least
      const a = (j + m - 2) % m, b = (j + m - 1) % m, c = (j + 1) % m, e = (j + 2) % m, i = j * every
      const gx = x[a] - 4 * x[b] + 6 * x[j] - 4 * x[c] + x[e], gz = z[a] - 4 * z[b] + 6 * z[j] - 4 * z[c] + z[e]
      d[i] = clamp(d[i] - (gx * right[i][0] + gz * right[i][1]) / 6, -limit(i, -1), limit(i, 1)); place(j)
    } }
    const fine = new Float64Array(n) // fill in between for the next pass
    for (let i = 0; i < n; i++) { const j = Math.floor(i / every) * every, t = (i - j) / every; fine[i] = d[j] * (1 - t) + d[(j + every) % n] * t }
    d = fine
  }
  const spot = (i: number) => { const k = (i + n) % n; return [points[k].x + right[k][0] * d[k], points[k].z + right[k][1] * d[k]] }
  const line = { track, offset: Float32Array.from(d), curve: Float32Array.from({ length: n }, (_, i) => { // how far the line turns over 8 m
    const [ax, az] = spot(i - 4), [bx, bz] = spot(i), [cx, cz] = spot(i + 4)
    return Math.abs(wrap(Math.atan2(cx - bx, cz - bz) - Math.atan2(bx - ax, bz - az))) / (Math.hypot(cx - ax, cz - az) / 2)
  }) }
  lines.set(track, line)
  return line
}
