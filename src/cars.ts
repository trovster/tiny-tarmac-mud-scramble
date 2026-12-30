import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, SphereGeometry, TorusGeometry, Vector2 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { roundel } from './roundel'
import { Batch, flat, shade } from './Shapes'
import type { Colour, Place } from './Shapes'
import type { Car, CarDef, Model } from './game/Car'

const DARK = 0x26272d, BLACK = 0x15161a, CHROME = 0xd3d8dd, STEEL = 0x8f959d, CREAM = 0xf3ead6, YELLOW = 0xffbe3d, SMOKE = 0x223240, LEATHER = 0x8a5533
const BODY = 0xffffff // in the painted parts, white is whatever colour the car is
const WHEEL = 0.39, AXLES = [-1.4, 1.42], ARCH = 0.455, WELL = 0.55 // radius of a wheel, where they are, the hole each sits in, and how deep that goes (m from the middle)

type V = [x: number, y: number, z: number]
type Keys = number | [at: number, value: number][]
type Line = (at: number) => number
const pair = (f: (side: number) => void) => { f(-1); f(1) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const steps = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => mix(a, b, i / n))
/** A smooth line through some points that never overshoots them. */
function line(keys: Keys): Line {
  if (typeof keys === 'number') return () => keys
  const n = keys.length, d = keys.slice(1).map(([x, y], i) => (y - keys[i][1]) / (x - keys[i][0]))
  const m = keys.map((_, i) => i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]))
  return at => {
    if (at <= keys[0][0]) return keys[0][1]
    if (at >= keys[n - 1][0]) return keys[n - 1][1]
    const i = keys.findIndex(([x]) => x > at) - 1, w = keys[i + 1][0] - keys[i][0], t = (at - keys[i][0]) / w, u = 1 - t
    return keys[i][1] * (1 + 2 * t) * u * u + m[i] * w * t * u * u + keys[i + 1][1] * t * t * (3 - 2 * t) - m[i + 1] * w * t * t * u
  }
}

/** The lines a body is drawn from, each along the car from back to front (m). */
interface Lines {
  z: [back: number, front: number]
  /** Half the width at its widest, the sill, where the sides turn into the top, and the height along the middle. */
  waist: Keys; low: Keys; shoulder: Keys; deck: Keys
  /** How square the shoulders are, how far the sides lean in, and how much the arches swell. */
  square: number; lean: number; flare?: number
  /** Raised front wings, and how far out they are. */
  wing?: [x: number, height: Keys]
  /** The cockpit, from back to front. */
  pit: [number, number]
  /** The wheels are out in the open, so there are no arches to cut. */
  bare?: boolean
}
/** The glass and roof on top. `sides`, `rear` and `screen` are where the windows are. */
interface Top { z: [number, number]; height: Keys; base: Keys; edge: Keys; rear?: [number, number]; screen: [number, number]; sides: [number, number][] }
type Pick = (k: number, j: number) => [Batch, Colour]

/** Everything that goes into a car, sorted by what it is made of. */
class Kit {
  /** Painted, matt, shiny, and see-through. */
  paint = new Batch(); trim = new Batch(); shine = new Batch(); glass = new Batch()
  head = new Batch(); tail = new Batch()
  badges: { p: number[]; uv: number[] } = { p: [], uv: [] }
  private lines!: Lines
  private waist!: Line; private low!: Line; private shoulder!: Line; private deck!: Line; private wing!: Line
  private roof?: { height: Line; base: Line; edge: Line }

  /** Half the width of the body at a height. */
  side = (y: number, z: number) => {
    const lo = this.low(z), hi = this.shoulder(z), mid = mix(lo, hi, 0.58), w = this.waist(z) + (this.lines.flare ?? 0) * AXLES.reduce((n, a) => n + Math.exp(-(((z - a) / 0.42) ** 2)), 0)
    return w - (y < mid ? 0.07 * ((mid - y) / (mid - lo)) ** 2 : this.lines.lean * Math.min(1, (y - mid) / (hi - mid)) ** 2)
  }
  /** Height of the bodywork, without the roof. */
  top = (x: number, z: number) => {
    const s = this.shoulder(z), edge = this.side(s, z), u = Math.min(1, Math.abs(x) / edge), p = this.lines.square
    return s + (this.deck(z) - s) * (1 - u ** p) ** (1 / p) + this.wing(z) * Math.exp(-(((Math.abs(x) - (this.lines.wing?.[0] ?? 0)) / 0.17) ** 2))
  }
  /** Height of the roof and windows. */
  over = (x: number, z: number) => {
    const { height, base, edge } = this.roof!, foot = this.top(base(z), z) - 0.03, rim = mix(foot, height(z), 0.84), u = Math.min(1, Math.abs(x) / edge(z))
    return rim + (height(z) - rim) * (1 - u ** 3) ** (1 / 3)
  }

  /** Joins rings of points into a surface, on both sides of the car. Each ring goes from the middle underneath, out and up to the middle on top. */
  private skin(rings: V[][], pick: Pick) {
    const lots = new Map<Batch, Map<Colour, number[]>>()
    const lot = ([b, c]: [Batch, Colour]) => { let m = lots.get(b); if (!m) lots.set(b, m = new Map()); let p = m.get(c); if (!p) m.set(c, p = []); return p }
    for (let k = 0; k < rings.length - 1; k++) for (let j = 0; j < rings[k].length - 1; j++) {
      const a = rings[k][j], b = rings[k][j + 1], c = rings[k + 1][j + 1], d = rings[k + 1][j], p = lot(pick(k, j))
      for (const [q, r, s] of [[a, b, c], [a, c, d]]) { p.push(...q, ...r, ...s); p.push(-q[0], q[1], q[2], -s[0], s[1], s[2], -r[0], r[1], r[2]) }
    }
    for (const [b, m] of lots) for (const [c, p] of m) b.add(solid(p), c)
  }
  body(l: Lines) {
    this.lines = l; [this.waist, this.low, this.shoulder, this.deck] = [l.waist, l.low, l.shoulder, l.deck].map(line); this.wing = line(l.wing?.[1] ?? 0)
    const [z0, z1] = l.z, axles = l.bare ? [] : AXLES, well = l.bare ? 0.2 : WELL, across = [0.985, 0.95, 0.89, 0.8, 0.7, 0.62, 0.62, 0.45, 0.25, 0], FIRST = 10 + 6
    // Slices are closer round the arches. There are two in the same place where an arch or the cockpit starts, one each side of the step.
    const cuts: { z: number; arch: number; pit: boolean }[] = [], inPit = (z: number) => z > l.pit[0] && z < l.pit[1]
    for (const a of axles) for (const t of steps(0, Math.PI, 14)) cuts.push({ z: a - Math.cos(t) * ARCH, arch: a, pit: false })
    for (const a of axles) for (const s of [-1, 1]) cuts.push({ z: a + s * (ARCH + 1e-5), arch: NaN, pit: false })
    l.pit.forEach((z, i) => { for (const s of [-1, 1]) cuts.push({ z: z + s * 1e-5, arch: NaN, pit: i ? s < 0 : s > 0 }) })
    for (const z of steps(z0, z1, 40)) if (cuts.every(c => Math.abs(c.z - z) > 0.025)) cuts.push({ z, arch: axles.find(a => Math.abs(a - z) < ARCH) ?? NaN, pit: inPit(z) })
    cuts.sort((a, b) => a.z - b.z)
    const slice = ({ z, arch, pit }: typeof cuts[number]): V[] => {
      const lo = this.low(z), hi = this.shoulder(z), e = Number.isNaN(arch) ? lo : Math.max(lo, WHEEL + Math.sqrt(Math.max(0, ARCH ** 2 - (z - arch) ** 2))), out = this.side(hi, z)
      return [[0, lo, z], [well, lo, z], [well, e > lo ? Math.min(e, this.top(well, z) - 0.03) : e, z], ...steps(e, hi, 6).map((y): V => [this.side(y, z), y, z]), ...across.map((u, i): V => [u * out, pit && i > 5 ? 0.5 : this.top(u * out, z), z])]
    }
    const rings = cuts.map(slice), ends = (at: number, way: number) => steps(0, Math.PI / 2, 5).slice(1).map(t => { // the nose and tail are rounded off
      const r = 0.1, cy = (this.low(at) + this.deck(at)) / 2, pull = r * (1 - Math.cos(t)), w = this.waist(at), h = (this.deck(at) - this.low(at)) / 2
      return slice({ z: at, arch: NaN, pit: false }).map(([x, y]): V => [x * (1 - pull / w), cy + (y - cy) * (1 - pull / h), at + way * r * Math.sin(t)])
    })
    const back = ends(z0, -1).reverse(), front = ends(z1, 1), flat = (r: V[]): V[] => r.map(([, , z]) => [0, (this.low(z) + this.deck(z)) / 2, z])
    const all = [flat(back[0]), ...back, ...rings, ...front, flat(front[front.length - 1])], skip = back.length + 1
    this.skin(all, (k, j) => j < 3 && k > back.length && k < all.length - front.length - 1 ? [this.trim, BLACK] : j >= FIRST - 1 && (cuts[k - skip]?.pit || cuts[k + 1 - skip]?.pit) ? [this.trim, 0x33343c] : [this.paint, BODY])
    for (const a of axles) this.onSide(steps(0.08, Math.PI - 0.08, 18).map(t => [a - Math.cos(t) * (ARCH + 0.02), WHEEL + Math.sin(t) * (ARCH + 0.02)]), 0.04, this.paint, shade(BODY, 0.72), 0.01)
    return this
  }
  cabin(t: Top) {
    const height = line(t.height), base = line(t.base), edge = line(t.edge), within = (r: [number, number] | undefined, z: number) => !!r && z > r[0] && z < r[1]
    this.roof = { height, base, edge }
    const marks = [...t.z, ...t.screen, ...(t.rear ?? []), ...t.sides.flat()], cuts = [...marks, ...steps(...t.z, 30).filter(z => marks.every(m => Math.abs(m - z) > 0.03))].sort((a, b) => a - b)
    const rings = cuts.map(z => {
      const foot = this.top(base(z), z) - 0.03, rim = this.over(edge(z), z)
      return [...[0, 0.1, 0.3, 0.6, 0.88, 1].map((v): V => [mix(base(z), edge(z), v) + 0.025 * Math.sin(v * Math.PI), mix(foot, rim, v), z]), ...[0.985, 0.95, 0.88, 0.74, 0.6, 0.45, 0.3, 0].map((u): V => [u * edge(z), this.over(u * edge(z), z), z])]
    })
    this.skin(rings, (k, j) => {
      const z = (cuts[k] + cuts[k + 1]) / 2
      return j > 0 && j < 4 && t.sides.some(s => within(s, z)) || j > 7 && (within(t.screen, z) || within(t.rear, z)) ? [this.glass, SMOKE] : [this.paint, BODY]
    })
    // Black rubber round the windscreen, and two wipers.
    const [a, b] = t.screen, up = (x: number, z: number, lift = 0.02): V => [x, this.over(x, z) + lift, z]
    pair(s => this.rod(up(s * 0.22 + 0.2, b - 0.04), up(s * 0.22 - 0.2, mix(a, b, 0.74)), 0.011, this.trim, BLACK))
    return this
  }

  /** A strip of paint or a gap between panels that follows the bodywork, through [z, y] on both sides. */
  onSide(path: [number, number][], wide: number, b = this.trim, colour: Colour = BLACK, lift = 0.009) {
    this.strip(path, wide, (z, y, s) => [s * (this.side(y, z) + lift), y, z], b, colour); return this
  }
  /** The same on top, through [x, z]. `both` repeats it on the other side. */
  onTop(path: [number, number][], wide: number, b = this.trim, colour: Colour = BLACK, both = true, height = this.top) {
    const lift = b === this.shine ? 0.007 : 0.011 // gaps between panels go over stripes
    this.strip(path, wide, (x, z, s) => [s * x, height(x, z) + lift, z], b, colour, both); return this
  }
  private strip(path: [number, number][], wide: number, at: (u: number, v: number, side: number) => V, b: Batch, colour: Colour, both = true) {
    const fine = path.flatMap(([u, v], i) => { if (!i) return [[u, v]]; const [a, c] = path[i - 1], n = Math.ceil(Math.hypot(u - a, v - c) / 0.07); return steps(0, 1, n).slice(1).map(t => [mix(a, u, t), mix(c, v, t)]) })
    const across = Math.max(1, Math.ceil(wide / 0.08))
    for (const s of both ? [-1, 1] : [1]) {
      const rows = fine.map(([u, v], i) => { const [a, c] = fine[Math.max(0, i - 1)], [e, f] = fine[Math.min(fine.length - 1, i + 1)], l = Math.hypot(e - a, f - c) || 1; return steps(-wide / 2, wide / 2, across).map(o => at(u - (f - c) / l * o, v + (e - a) / l * o, s)) })
      b.add(sheet(rows), colour)
    }
  }
  /** White circles for the number: one lying on top, read from behind, and one on each door. */
  number(top: [z: number, r: number, on: 'roof' | 'body'], door: [z: number, y: number, r: number]) {
    const { p, uv } = this.badges, n = 8, [tz, tr, on] = top, [dz, dy, dr] = door, up = on === 'roof' ? this.over : this.top
    const patch = (at: (u: number, v: number) => V) => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (const [a, b] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) { p.push(...at(a / n * 2 - 1, b / n * 2 - 1)); uv.push(a / n, b / n) } }
    patch((u, v) => [-u * tr, up(u * tr, tz + v * tr) + 0.018, tz + v * tr])
    pair(s => patch((u, v) => [s * (this.side(dy + v * dr, dz - s * u * dr) + 0.014), dy + v * dr, dz - s * u * dr]))
    return this
  }

  /** A number on something flat: lying on top, or on one side. */
  flat([x, y, z]: V, r: number, way: 'up' | number) {
    const { p, uv } = this.badges
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { const u = a * 2 - 1, v = b * 2 - 1; p.push(...(way === 'up' ? [x - u * r, y, z + v * r] : [x, y + v * r, z - Number(way) * u * r])); uv.push(a, b) }
    return this
  }

  /** A box with soft edges. Its `y` is the middle, unlike Batch's boxes. */
  soft(b: Batch, colour: Colour, w: number, h: number, d: number, place: Place = {}, r = Math.min(w, h, d) * 0.32) { b.add(new RoundedBoxGeometry(w, h, d, 2, r), colour, place); return this }
  ring(b: Batch, colour: Colour, r: number, thick: number, place: Place = {}) { b.add(new TorusGeometry(r, thick, 8, 22), colour, place); return this }
  ball(b: Batch, colour: Colour, r: number, place: Place = {}) { b.add(new SphereGeometry(r, 18, 12), colour, place); return this }
  rod(a: V, b: V, r: number, to = this.shine, colour: Colour = CHROME) {
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], flat = Math.hypot(x, z)
    to.add(new CylinderGeometry(r, r, Math.hypot(flat, y), 8).translate(0, Math.hypot(flat, y) / 2, 0), colour, { x: a[0], y: a[1], z: a[2], ry: Math.atan2(x, z), rx: Math.atan2(flat, y) }); return this
  }
  /** A round lamp in a chrome ring, facing forwards or (`way` -1) backwards. */
  lamp(b: Batch, x: number, y: number, z: number, r: number, way = 1, rx = 0) {
    pair(s => { b.add(new SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1), 0xffffff, { x: s * x, y, z, rx: way * Math.PI / 2 + rx }); this.ring(this.shine, CHROME, r, r * 0.13, { x: s * x, y, z, rx }) }); return this
  }
  /** Two seats, a dashboard, and somebody in a yellow helmet on the right-hand side. */
  crew(z: number, dash: number, seat: Colour = LEATHER) {
    pair(s => this.soft(this.trim, seat, 0.46, 0.14, 0.5, { x: s * 0.32, y: 0.57, z: z + 0.12 }).soft(this.trim, seat, 0.46, 0.56, 0.14, { x: s * 0.32, y: 0.82, z: z - 0.14, rx: -0.16 }))
    this.soft(this.trim, DARK, 1.16, 0.2, 0.22, { y: 0.88, z: dash })
    this.soft(this.trim, 0x3f7f6e, 0.38, 0.44, 0.24, { x: -0.32, y: 0.8, z: z + 0.03, rx: -0.1 }).ball(this.shine, YELLOW, 0.185, { x: -0.32, y: 1.12, z: z + 0.04 })
    this.trim.add(new SphereGeometry(0.19, 14, 6, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.38, Math.PI * 0.22), BLACK, { x: -0.32, y: 1.12, z: z + 0.04, ry: 0 })
    const wheel = dash - 0.2
    this.ring(this.trim, BLACK, 0.16, 0.022, { x: -0.32, y: 0.9, z: wheel, rx: 0.35 })
    pair(s => this.rod([-0.32 + s * 0.2, 0.93, z + 0.06], [-0.32 + s * 0.15, 0.9, wheel], 0.05, this.trim, 0x3f7f6e))
    return this
  }
  /** Gaps round the doors, and handles. */
  doors(back: number, front: number, foot = 0.36, handle: Colour = CHROME) {
    const top = (z: number) => this.shoulder(z) - 0.01, r = 0.08
    this.onSide([[back, top(back)], [back + 0.02, foot + r], [back + 0.02 + r, foot], [front - r, foot], [front, foot + r], [front, top(front)]], 0.02)
    pair(s => this.soft(this.shine, handle, 0.035, 0.035, 0.17, { x: s * (this.side(top(back) - 0.09, back + 0.13) + 0.015), y: top(back) - 0.09, z: back + 0.13 }))
    return this
  }
  mirrors(z: number, y: number, colour: Colour | null = null) {
    pair(s => { const x = this.side(this.shoulder(z), z); this.rod([s * (x - 0.05), y - 0.1, z], [s * (x + 0.07), y, z], 0.016, this.trim, BLACK).soft(colour === null ? this.paint : this.shine, colour ?? BODY, 0.17, 0.11, 0.1, { x: s * (x + 0.12), y, z }).soft(this.shine, 0x9db4be, 0.13, 0.08, 0.02, { x: s * (x + 0.12), y, z: z - 0.045 }) })
    return this
  }
  plates(front: V, back: V) { return this.soft(this.trim, 0xffffff, 0.5, 0.12, 0.025, { x: front[0], y: front[1], z: front[2] }, 0.01).soft(this.trim, YELLOW, 0.5, 0.12, 0.025, { x: back[0], y: back[1], z: back[2] }, 0.01) }
  pipes(x: number, y: number, z: number, r = 0.055) { pair(s => { this.shine.add(new CylinderGeometry(r, r, 0.26, 14, 1, true), CHROME, { x: s * x, y, z, rx: Math.PI / 2 }); this.trim.add(new CylinderGeometry(r * 0.86, r * 0.86, 0.02, 14), BLACK, { x: s * x, y, z: z - 0.1, rx: Math.PI / 2 }) }); return this }
}
const solid = (p: number[]) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); return g }
/** Rows of points as a surface that faces away from the middle of the car. */
function sheet(rows: V[][]) {
  const p: number[] = []
  const tri = (a: V, b: V, c: V) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    p.push(...a, ...((u[1] * v[2] - u[2] * v[1]) * a[0] + (u[2] * v[0] - u[0] * v[2]) * (a[1] - 0.3) > 0 ? [...b, ...c] : [...c, ...b]))
  }
  for (let k = 0; k < rows.length - 1; k++) for (let j = 0; j < rows[k].length - 1; j++) { tri(rows[k][j], rows[k][j + 1], rows[k + 1][j + 1]); tri(rows[k][j], rows[k + 1][j + 1], rows[k + 1][j]) }
  return solid(p)
}

/** What they all have: mudflaps, a tow loop at each end, a scoop on the roof, and the bars of a roll cage behind the glass. */
function kitOut(k: Kit, { flaps = 0xd8352c, tow = 2.2, scoop }: { flaps?: number; tow?: number; scoop?: number }) {
  for (const z of AXLES) pair(s => k.soft(k.trim, flaps, 0.3, 0.32, 0.03, { x: s * 0.86, y: 0.27, z: z - 0.5, rx: 0.1 }, 0.012))
  k.ring(k.shine, 0xd8352c, 0.075, 0.022, { x: 0.46, y: 0.34, z: tow }).ring(k.shine, 0xd8352c, 0.075, 0.022, { x: -0.46, y: 0.4, z: -tow })
  if (scoop !== undefined) k.soft(k.paint, BODY, 0.44, 0.13, 0.46, { y: k.over(0, scoop) + 0.05, z: scoop - 0.08, rx: 0.06 }, 0.05).soft(k.trim, BLACK, 0.34, 0.08, 0.03, { y: k.over(0, scoop) + 0.065, z: scoop + 0.15 }, 0.012)
  return k
}
/** A wing on two posts. `chord` is how deep it is from front to back. */
function wing(k: Kit, wide: number, y: number, z: number, chord: number, foot: number, posts = 0.5) {
  k.soft(k.paint, BODY, wide, 0.05, chord, { y, z, rx: -0.16 }, 0.022).soft(k.trim, BLACK, wide, 0.04, chord * 0.42, { y: y + 0.13, z: z - chord * 0.42, rx: -0.42 }, 0.016)
  pair(s => k.soft(k.trim, BLACK, 0.035, 0.34, chord + 0.24, { x: s * wide / 2, y: y + 0.03, z: z - 0.06 }, 0.014).soft(k.trim, BLACK, 0.05, y - foot, 0.2, { x: s * posts, y: (y + foot) / 2, z: z + 0.04, rx: -0.2 }, 0.016))
}
/** The tubes of a roll cage, seen through the glass. */
function cage(k: Kit, back: number, front: number, high: number, colour: Colour = 0xe9e4d6) {
  pair(s => k.rod([s * 0.58, 0.6, back], [s * 0.46, high, back + 0.12], 0.026, k.trim, colour).rod([s * 0.46, high, back + 0.12], [s * 0.46, high, front - 0.4], 0.026, k.trim, colour).rod([s * 0.46, high, front - 0.4], [s * 0.6, 0.86, front + 0.3], 0.026, k.trim, colour))
  k.rod([-0.46, high, back + 0.12], [0.46, high, back + 0.12], 0.026, k.trim, colour).rod([-0.58, 0.62, back], [0.46, high, back + 0.12], 0.024, k.trim, colour)
}

const BODIES: Record<Model, (k: Kit) => void> = {
  /** A supermarket hatchback that has been on a course: wide arches, vents, and far too much wing. */
  nettle(k) {
    k.body({
      z: [-1.98, 2.04], square: 3.4, lean: 0.08, flare: 0.13, pit: [-1.0, 0.5],
      waist: [[-1.98, 0.8], [-1.7, 0.9], [-1.3, 0.94], [-0.3, 0.89], [0.6, 0.89], [1.4, 0.93], [1.8, 0.87], [2.04, 0.7]], low: [[-1.98, 0.42], [-1.8, 0.3], [-1, 0.22], [1, 0.22], [1.85, 0.24], [2.04, 0.3]],
      shoulder: [[-1.98, 0.9], [-1.4, 1.0], [-0.3, 0.92], [0.8, 0.88], [1.4, 0.9], [1.8, 0.79], [2.04, 0.6]], deck: [[-1.98, 0.98], [-1.2, 1.06], [0.4, 1.0], [0.9, 0.98], [1.5, 0.9], [1.85, 0.8], [2.04, 0.68]],
    }).cabin({ z: [-1.94, 0.98], height: [[-1.94, 1.04], [-1.62, 1.44], [-1.1, 1.54], [-0.2, 1.54], [0.1, 1.5], [0.98, 0.96]], base: [[-1.94, 0.7], [-1, 0.8], [0.1, 0.8], [0.98, 0.72]], edge: [[-1.94, 0.58], [-1, 0.62], [0.1, 0.62], [0.98, 0.64]], rear: [-1.9, -1.64], screen: [0.14, 0.9], sides: [[-1.5, -0.74], [-0.64, 0.6]] })
    cage(k, -0.95, 0.35, 1.42); k.crew(-0.3, 0.52, 0x2f3038).doors(-0.7, 0.66, 0.34, BLACK).mirrors(0.62, 1.06, null)
    kitOut(k, { scoop: -0.12, tow: 2.12 }); wing(k, 1.62, 1.66, -1.98, 0.42, 1.4, 0.42)
    for (const [x, w] of [[0.5, 0.05], [0.4, 0.05]]) k.onTop([[x, 1.0], [x - 0.05, 1.86]], w, k.shine, 0x26272d)
    pair(s => { // vents in the bonnet, vents behind the wheels, and lamps swept back round the corners
      for (let i = 0; i < 4; i++) k.soft(k.trim, BLACK, 0.24, 0.02, 0.05, { x: s * 0.2, y: k.top(0.2, 1.2 + i * 0.09) + 0.01, z: 1.2 + i * 0.09, rx: 0.3 }, 0.008)
      for (let i = 0; i < 3; i++) k.soft(k.trim, BLACK, 0.03, 0.05, 0.22, { x: s * (k.side(0.55 + i * 0.08, 0.84) + 0.006), y: 0.55 + i * 0.08, z: 0.84, rx: -0.25 }, 0.01)
      k.soft(k.trim, BLACK, 0.4, 0.17, 0.16, { x: s * 0.56, y: 0.72, z: 1.98, ry: s * 0.42, rx: -0.2 }, 0.05).soft(k.head, 0xffffff, 0.3, 0.08, 0.05, { x: s * 0.56, y: 0.74, z: 2.06, ry: s * 0.42, rx: -0.2 }, 0.02)
      k.soft(k.trim, BLACK, 0.18, 0.4, 0.1, { x: s * 0.7, y: 0.88, z: -2.03, ry: s * -0.3 }, 0.03).soft(k.tail, 0xffffff, 0.11, 0.32, 0.05, { x: s * 0.7, y: 0.88, z: -2.075, ry: s * -0.3 }, 0.02)
      k.soft(k.trim, BLACK, 0.1, 0.1, 0.62, { x: s * 0.94, y: 0.24, z: 0 }, 0.03)
    })
    k.soft(k.trim, BLACK, 1.12, 0.2, 0.08, { y: 0.46, z: 2.1 }, 0.035).soft(k.trim, BLACK, 0.7, 0.07, 0.05, { y: 0.68, z: 2.13 }, 0.02).soft(k.trim, BLACK, 1.66, 0.04, 0.34, { y: 0.25, z: 2.08 }, 0.015)
    for (let i = -4; i <= 4; i++) k.soft(k.trim, 0x565962, 0.02, 0.17, 0.02, { x: i * 0.12, y: 0.46, z: 2.145 }, 0.006)
    k.soft(k.trim, BLACK, 1.3, 0.26, 0.1, { y: 0.4, z: -2.04 }, 0.03); for (const x of [-0.42, -0.14, 0.14, 0.42]) k.soft(k.trim, 0x3a3c46, 0.03, 0.18, 0.16, { x, y: 0.36, z: -2.1 }, 0.01)
    k.onSide([[-0.92, 0.42], [0.92, 0.5]], 0.09, k.shine, 0x26272d).plates([0, 0.6, 2.14], [0, 0.64, -2.1]).pipes(0.42, 0.34, -2.08, 0.07).number([-0.82, 0.32, 'roof'], [-0.02, 0.68, 0.24])
  },
  /** A little round thing from the sixties, up on its toes, with more lamps than it has room for. */
  truffle(k) {
    k.body({
      z: [-1.86, 1.86], square: 2.1, lean: 0.1, flare: 0.13, pit: [-0.95, 0.42],
      waist: [[-1.86, 0.56], [-1.6, 0.76], [-1.2, 0.85], [-0.2, 0.86], [0.7, 0.85], [1.35, 0.83], [1.66, 0.72], [1.86, 0.52]], low: [[-1.86, 0.44], [-1.65, 0.32], [-0.9, 0.26], [0.9, 0.26], [1.65, 0.32], [1.86, 0.42]],
      shoulder: [[-1.86, 0.7], [-1.4, 0.86], [-0.3, 0.88], [0.7, 0.86], [1.35, 0.82], [1.66, 0.72], [1.86, 0.6]], deck: [[-1.86, 0.84], [-1.4, 1.08], [-0.6, 1.08], [0.6, 1.05], [1.1, 1.04], [1.55, 0.95], [1.86, 0.74]],
      wing: [0.6, [[0.8, 0], [1.3, 0.09], [1.66, 0.08], [1.86, 0]]],
    }).cabin({ z: [-1.6, 0.86], height: [[-1.6, 1.0], [-1.2, 1.42], [-0.7, 1.6], [-0.15, 1.62], [0.3, 1.5], [0.86, 0.98]], base: [[-1.6, 0.5], [-1, 0.74], [0.2, 0.77], [0.86, 0.66]], edge: [[-1.6, 0.42], [-0.9, 0.56], [0.1, 0.58], [0.86, 0.56]], rear: [-1.42, -1.02], screen: [0.3, 0.8], sides: [[-1.06, -0.6], [-0.5, 0.52]] })
    cage(k, -0.85, 0.3, 1.46, CREAM); k.crew(-0.32, 0.4, LEATHER).doors(-0.56, 0.6, 0.38).mirrors(0.56, 1.1, CHROME)
    kitOut(k, { flaps: 0x26272d, tow: 1.98, scoop: -0.02 })
    k.onTop([[0, 0.9], [0, 1.82]], 0.34, k.shine, CREAM, false).onTop([[0, -1.82], [0, -1.62]], 0.34, k.shine, CREAM, false).onTop([[0.42, 0.94], [0.36, 1.5], [0.24, 1.72], [0, 1.76]], 0.016)
    pair(s => {
      k.ball(k.paint, BODY, 0.18, { x: s * 0.6, y: 0.76, z: 1.6, sz: 1.2 }).rod([s * 0.5, 0.42, 1.9], [s * 0.5, 0.72, 1.98], 0.03).rod([s * 0.62, 0.52, -1.9], [s * 0.62, 0.3, -1.86], 0.03)
      k.onTop([[0.28, 0.96], [0.28, 1.6]], 0.045, k.trim, LEATHER)
      k.soft(k.shine, CHROME, 0.05, 0.1, 0.05, { x: s * 0.68, y: 0.6, z: 1.93 }, 0.015)
    })
    k.lamp(k.head, 0.6, 0.77, 1.79, 0.165)
    for (const x of [0.13, 0.4]) k.lamp(k.head, x, 0.76, 1.99, 0.12); pair(s => k.rod([s * 0.13, 0.5, 1.92], [s * 0.13, 0.68, 1.95], 0.02)) // four spotlights on a bar
    k.rod([-0.56, 0.58, 1.95], [0.56, 0.58, 1.95], 0.03).rod([-0.64, 0.42, 1.92], [0.64, 0.42, 1.92], 0.045).rod([-0.62, 0.42, -1.92], [0.62, 0.42, -1.92], 0.045)
    k.soft(k.trim, BLACK, 0.8, 0.18, 0.05, { y: 0.52, z: 1.88 }, 0.03); for (let i = -4; i <= 4; i++) k.soft(k.shine, CHROME, 0.016, 0.16, 0.03, { x: i * 0.085, y: 0.52, z: 1.9 }, 0.005)
    k.lamp(k.tail, 0.52, 0.66, -1.86, 0.08, -1).lamp(k.tail, 0.36, 0.6, -1.92, 0.05, -1)
    k.soft(k.trim, LEATHER, 0.7, 0.2, 0.36, { y: 1.24, z: -1.62, rx: -0.75 }, 0.06).ring(k.trim, 0x1d1e23, 0.27, 0.095, { y: 1.13, z: -1.72, rx: -0.95 }).ball(k.shine, CREAM, 0.13, { y: 1.16, z: -1.74, sy: 0.5 }) // the spare, strapped on the back
    k.onSide([[-0.9, 0.38], [0.9, 0.38]], 0.03, k.shine, CHROME).plates([0, 0.36, 1.97], [0, 0.62, -1.95]).pipes(0.3, 0.3, -1.9, 0.05).number([-0.5, 0.3, 'roof'], [0.02, 0.66, 0.24])
  },
  /** An eighties saloon drawn with a ruler, with boxes for arches and a stripe down its nose. */
  badger(k) {
    k.body({
      z: [-2.12, 2.16], square: 8, lean: 0.06, flare: 0.05, pit: [-0.95, 0.42],
      waist: [[-2.12, 0.84], [-1.6, 0.9], [-0.5, 0.88], [0.5, 0.88], [1.6, 0.89], [2.16, 0.84]], low: [[-2.12, 0.38], [-1.86, 0.28], [0, 0.22], [1.86, 0.22], [2.16, 0.26]],
      shoulder: [[-2.12, 0.94], [-1.2, 0.97], [0, 0.92], [0.9, 0.9], [1.6, 0.86], [2.16, 0.78]], deck: [[-2.12, 1.0], [-1.2, 1.03], [0, 0.99], [0.9, 0.96], [1.6, 0.9], [2.16, 0.82]],
    }).cabin({ z: [-1.5, 0.92], height: [[-1.5, 1.0], [-0.98, 1.44], [-0.6, 1.48], [0.1, 1.47], [0.92, 0.94]], base: [[-1.5, 0.74], [0, 0.79], [0.92, 0.74]], edge: [[-1.5, 0.64], [-0.9, 0.6], [0.1, 0.6], [0.92, 0.68]], rear: [-1.42, -1.02], screen: [0.14, 0.86], sides: [[-1.0, -0.62], [-0.52, 0.52]] })
    cage(k, -0.85, 0.3, 1.36); k.crew(-0.34, 0.46, 0x2f3038).doors(-0.6, 0.6, 0.34, BLACK).mirrors(0.54, 1.04)
    kitOut(k, { flaps: YELLOW, tow: 2.25, scoop: -0.1 }); wing(k, 1.74, 1.36, -1.96, 0.44, 0.98, 0.62)
    // Boxed arches, square at the shoulders.
    for (const z of AXLES) pair(s => { k.soft(k.paint, BODY, 0.17, 0.13, 1.16, { x: s * 0.96, y: 0.91, z }, 0.03); for (const e of [-1, 1]) k.soft(k.paint, BODY, 0.15, 0.44, 0.1, { x: s * 0.955, y: 0.7, z: z + e * 0.55, rx: e * 0.24 }, 0.03) })
    k.onTop([[0, 1.0], [0, 2.12]], 0.42, k.shine, 0x26272d, false).onTop([[0.42, 1.0], [0.42, 2.12]], 0.09, k.shine, 0x26272d).onTop([[0, -0.98], [0, -0.28]], 0.001, k.shine, 0x26272d, false, k.over).onTop([[0, -2.08], [0, -1.54]], 0.42, k.shine, 0x26272d, false)
    pair(s => {
      for (let i = 0; i < 5; i++) k.soft(k.trim, BLACK, 0.2, 0.02, 0.04, { x: s * 0.62, y: k.top(0.62, 1.2 + i * 0.08) + 0.008, z: 1.2 + i * 0.08 }, 0.006)
      for (const x of [0.42, 0.66]) k.soft(k.trim, BLACK, 0.23, 0.2, 0.05, { x: s * x, y: 0.62, z: 2.24 }, 0.02).soft(k.head, 0xffffff, 0.18, 0.14, 0.03, { x: s * x, y: 0.62, z: 2.265 }, 0.015)
      k.soft(k.trim, 0xff9d2e, 0.1, 0.1, 0.05, { x: s * 0.76, y: 0.4, z: 2.24 }, 0.015).soft(k.tail, 0xffffff, 0.34, 0.16, 0.05, { x: s * 0.62, y: 0.76, z: -2.215 }, 0.015).soft(k.trim, 0xff9d2e, 0.12, 0.16, 0.05, { x: s * 0.37, y: 0.76, z: -2.21 }, 0.015)
    })
    k.lamp(k.head, 0.2, 0.44, 2.27, 0.12) // a pair of fog lamps
    k.soft(k.trim, BLACK, 0.58, 0.18, 0.05, { y: 0.62, z: 2.235 }, 0.02); for (let i = 0; i < 4; i++) k.soft(k.shine, 0x6d717a, 0.56, 0.014, 0.03, { y: 0.56 + i * 0.045, z: 2.255 }, 0.004)
    k.soft(k.trim, BLACK, 1.68, 0.24, 0.16, { y: 0.38, z: 2.18 }, 0.03).soft(k.trim, BLACK, 1.72, 0.045, 0.4, { y: 0.24, z: 2.18 }, 0.015).soft(k.trim, BLACK, 1.64, 0.26, 0.14, { y: 0.42, z: -2.16 }, 0.03)
    k.onSide([[-0.8, 0.4], [0.8, 0.4]], 0.07, k.shine, 0x26272d).onSide([[-0.8, 0.5], [0.8, 0.5]], 0.025, k.shine, 0xd8352c)
    k.plates([0, 0.36, 2.27], [0, 0.6, -2.225]).pipes(0.42, 0.32, -2.2, 0.065).number([-0.55, 0.3, 'roof'], [0.02, 0.69, 0.22])
  },
  /** A buggy: a seat, an engine, and some tubes to keep them apart. */
  ferret(k) {
    k.body({
      z: [-1.2, 1.9], square: 3, lean: 0.06, bare: true, pit: [-0.72, 0.5],
      waist: [[-1.2, 0.5], [-0.6, 0.6], [0.3, 0.58], [1, 0.42], [1.6, 0.32], [1.9, 0.26]], low: [[-1.2, 0.32], [-0.4, 0.26], [1, 0.27], [1.9, 0.4]],
      shoulder: [[-1.2, 0.66], [-0.4, 0.7], [0.5, 0.74], [1.2, 0.68], [1.9, 0.54]], deck: [[-1.2, 0.74], [-0.4, 0.8], [0.5, 0.9], [1.2, 0.78], [1.9, 0.6]],
    })
    const T: Colour = 0x2b2c33, tube = (a: V, b: V, r = 0.036) => k.rod(a, b, r, k.trim, T)
    k.soft(k.trim, 0x2f3038, 0.52, 0.14, 0.5, { y: 0.5, z: -0.24 }).soft(k.trim, 0x2f3038, 0.52, 0.66, 0.14, { y: 0.8, z: -0.52, rx: -0.16 }) // one seat, in the middle
    k.soft(k.trim, 0x3f7f6e, 0.4, 0.46, 0.24, { y: 0.8, z: -0.34, rx: -0.1 }).ball(k.shine, YELLOW, 0.19, { y: 1.13, z: -0.32 }); k.trim.add(new SphereGeometry(0.195, 14, 6, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.38, Math.PI * 0.22), BLACK, { y: 1.13, z: -0.32 })
    k.ring(k.trim, BLACK, 0.16, 0.024, { y: 0.93, z: 0.18, rx: 0.4 }); pair(s => k.rod([s * 0.21, 0.94, -0.3], [s * 0.15, 0.93, 0.17], 0.05, k.trim, 0x3f7f6e))
    pair(s => { // the frame, and the arms that hold the wheels on
      tube([s * 0.5, 0.7, -0.76], [s * 0.42, 1.52, -0.66]); tube([s * 0.42, 1.52, -0.66], [s * 0.42, 1.5, 0.12]); tube([s * 0.42, 1.5, 0.12], [s * 0.54, 0.82, 0.74]); tube([s * 0.42, 1.52, -0.66], [s * 0.44, 0.66, -1.62])
      tube([s * 0.44, 0.66, -1.62], [s * 0.5, 0.36, -1.1]); tube([s * 0.54, 0.82, 0.74], [s * 0.62, 0.72, -0.72], 0.03); tube([s * 0.62, 0.72, -0.72], [s * 0.46, 1.1, -0.72], 0.026)
      for (const [z, inner] of [[AXLES[0], 0.4], [AXLES[1], 0.3]]) { for (const e of [-0.24, 0.24]) tube([s * inner, 0.4, z + e], [s * 0.76, 0.36, z], 0.026); tube([s * inner, 0.58, z], [s * 0.76, 0.46, z], 0.022); k.rod([s * 0.62, 0.42, z + 0.1], [s * (inner + 0.04), 0.94, z - 0.06], 0.05, k.shine, YELLOW).rod([s * 0.66, 0.38, z + 0.11], [s * 0.6, 0.5, z + 0.09], 0.034) }
      k.soft(k.paint, BODY, 0.34, 0.05, 0.66, { x: s * 0.85, y: 0.9, z: AXLES[1] - 0.06, rx: 0.1 }, 0.022).soft(k.paint, BODY, 0.36, 0.05, 0.74, { x: s * 0.85, y: 0.9, z: AXLES[0] - 0.04, rx: -0.06 }, 0.022) // little mudguards
      tube([s * 0.4, 0.62, AXLES[1] - 0.1], [s * 0.84, 0.88, AXLES[1] - 0.06], 0.018); tube([s * 0.44, 0.7, AXLES[0]], [s * 0.84, 0.88, AXLES[0]], 0.018)
      k.soft(k.paint, BODY, 0.07, 0.44, 0.9, { x: s * 0.62, y: 0.55, z: -0.12 }, 0.03) // side panels
      for (const z of AXLES) k.soft(k.trim, 0xd8352c, 0.28, 0.3, 0.03, { x: s * 0.86, y: 0.5, z: z - 0.5, rx: 0.16 }, 0.012)
      tube([s * 0.3, 0.42, 1.92], [s * 0.3, 0.66, 2.04], 0.03); k.rod([s * 0.14, 1.5, -0.2], [s * 0.14, 1.62, -0.2], 0.02)
    })
    tube([-0.42, 1.52, -0.66], [0.42, 1.52, -0.66]); tube([-0.42, 1.5, 0.12], [0.42, 1.5, 0.12]); tube([-0.44, 0.66, -1.62], [0.44, 0.66, -1.62]); tube([-0.5, 0.74, -0.76], [0.42, 1.5, -0.68], 0.028); tube([-0.3, 0.42, 1.92], [0.3, 0.42, 1.92], 0.03); tube([-0.3, 0.66, 2.04], [0.3, 0.66, 2.04], 0.03)
    k.soft(k.paint, BODY, 0.92, 0.045, 0.86, { y: 1.56, z: -0.28 }, 0.02) // the roof
    k.soft(k.trim, STEEL, 0.5, 0.36, 0.5, { y: 0.66, z: -1.24 }, 0.05).soft(k.shine, 0xd8352c, 0.4, 0.1, 0.44, { y: 0.88, z: -1.24 }, 0.03) // the engine
    for (let i = 0; i < 4; i++) k.soft(k.trim, DARK, 0.54, 0.02, 0.46, { y: 0.54 + i * 0.07, z: -1.24 }, 0.006)
    pair(s => k.rod([s * 0.26, 0.74, -1.3], [s * 0.42, 0.42, -1.6], 0.045).rod([s * 0.42, 0.42, -1.6], [s * 0.42, 0.36, -2.0], 0.05)); k.pipes(0.42, 0.355, -2.04, 0.07)
    k.soft(k.trim, BLACK, 0.34, 0.24, 0.3, { y: 1.16, z: -1.0 }, 0.05).soft(k.shine, CHROME, 0.28, 0.16, 0.03, { y: 1.17, z: -0.84 }, 0.02) // an intake
    k.lamp(k.head, 0.17, 0.72, 1.98, 0.12).lamp(k.head, 0.22, 1.67, 0.1, 0.085).lamp(k.tail, 0.36, 0.72, -1.68, 0.07, -1)
    wing(k, 1.5, 1.62, -1.36, 0.36, 0.7, 0.42)
    k.onTop([[0, 0.62], [0, 1.84]], 0.16, k.shine, CREAM, false)
    k.plates([0, 0.5, 2.06], [0, 0.52, -1.68])
    // Its own places for the numbers: flat on the roof, and on the side panels.
    k.flat([0, 1.586, -0.28], 0.3, 'up'); pair(s => k.flat([s * 0.66, 0.56, -0.12], 0.2, s))
  },
}

/** A different wheel for each car: how many spokes, how wide each is, and its colour. */
const WHEELS: Record<Model, [spokes: number, wide: number, colour: number]> = { nettle: [10, 0.04, 0xf3ead6], truffle: [8, 0.075, 0xe9e4d6], badger: [5, 0.12, 0xd8a13a], ferret: [6, 0.06, 0xb9bec5] }
function wheel([spokes, wide, colour]: typeof WHEELS[Model]) {
  const b = new Batch(), lay = { rz: Math.PI / 2 }, spin = (c: number, p: [r: number, x: number][]) => b.add(new LatheGeometry(p.map(([r, x]) => new Vector2(r, x)), 32), c, lay)
  for (let i = 0; i < 26; i++) for (const s of [-1, 1]) b.box(0x24252b, 0.12, 0.022, 0.055, { x: s * 0.075, y: Math.cos((i + (s > 0 ? 0.5 : 0)) / 26 * Math.PI * 2) * (WHEEL - 0.008), z: Math.sin((i + (s > 0 ? 0.5 : 0)) / 26 * Math.PI * 2) * (WHEEL - 0.008), rx: (i + (s > 0 ? 0.5 : 0)) / 26 * Math.PI * 2 }) // knobbly tread
  spin(0x1d1e23, [[0.265, -0.14], [0.33, -0.158], [0.37, -0.145], [WHEEL, -0.105], [WHEEL, 0.105], [0.37, 0.145], [0.33, 0.158], [0.265, 0.14]])
  pair(s => { spin(colour, s < 0 ? [[0.235, 0.09], [0.24, 0.13], [0.262, 0.15], [0.275, 0.14]] : [[0.275, -0.14], [0.262, -0.15], [0.24, -0.13], [0.235, -0.09]]); b.cylinder(CHROME, 0.045, 0.16, { rz: s * -Math.PI / 2 }, 12) })
  b.cylinder(0x2b2c33, 0.24, 0.04, { x: 0.02, rz: Math.PI / 2 }, 28).cylinder(STEEL, 0.17, 0.09, { x: 0.045, rz: Math.PI / 2 }, 24).cylinder(colour, 0.075, 0.25, { x: 0.125, rz: Math.PI / 2 }, 16)
  for (let i = 0; i < spokes; i++) pair(s => { const a = i / spokes * Math.PI * 2; b.box(colour, 0.03, 0.245, wide, { x: s * 0.108, rx: a, rz: 0 }) })
  return toCreasedNormals(b.geometry(), 0.7)
}

interface Built { paint: BufferGeometry; trim: BufferGeometry; shine: BufferGeometry; glass: BufferGeometry; head: BufferGeometry; tail: BufferGeometry; badges: BufferGeometry; wheel: BufferGeometry }
const built = new Map<Model, Built>() // each car is only made once; its colour and number are added when it's drawn
function build(id: Model) {
  let c = built.get(id)
  if (!c) {
    const k = new Kit(), smooth = (b: Batch) => toCreasedNormals(b.geometry(), 0.62)
    BODIES[id](k)
    const badges = solid(k.badges.p); badges.setAttribute('uv', new BufferAttribute(new Float32Array(k.badges.uv), 2)); badges.computeVertexNormals()
    built.set(id, c = { paint: smooth(k.paint), trim: smooth(k.trim), shine: smooth(k.shine), glass: smooth(k.glass), head: k.head.geometry(), tail: k.tail.geometry(), badges, wheel: wheel(WHEELS[id]) })
  }
  return c
}
const flames = (() => { let g: BufferGeometry | undefined; return () => {
  if (!g) { const b = new Batch(); pair(s => b.cone(0xffd27a, 0.15, 1.3, { x: s * 0.42, y: 0.32, z: -2.2, rx: -Math.PI / 2 }, 9).cone(0xff7a3d, 0.21, 0.8, { x: s * 0.42, y: 0.32, z: -2.2, rx: -Math.PI / 2 }, 9)); g = b.geometry() }
  return g
} })()

const MUD = new Color(0x5a3a1e)
/** Paint that gets muddy, from the bottom up and in splodges. `level` is shared by every part of one car. */
function muddy<T extends MeshPhongMaterial | MeshLambertMaterial>(m: T, level: { value: number }) {
  m.onBeforeCompile = shader => {
    shader.uniforms.uMud = level; shader.uniforms.uEarth = { value: MUD }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vSpot; uniform float uMud; uniform vec3 uEarth;
      float lump(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 e = vec2(0., 1.);
        #define H(o) fract(sin(dot(i + o, vec3(12.99, 78.23, 37.72))) * 43758.55)
        return mix(mix(mix(H(e.xxx), H(e.yxx), f.x), mix(H(e.xyx), H(e.yyx), f.x), f.y), mix(mix(H(e.xxy), H(e.yxy), f.x), mix(H(e.xyy), H(e.yyy), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float splat = lump(vSpot * 5.) * .6 + lump(vSpot * 13.) * .4, reach = uMud * 1.55 - (vSpot.y - .2) * .62;
      diffuseColor.rgb = mix(diffuseColor.rgb, uEarth * (.8 + .4 * splat), smoothstep(-.05, .05, reach - splat) * step(.001, uMud) * .94);`)
  }
  return m
}
const trim = flat(), shine = new MeshPhongMaterial({ vertexColors: true, specular: 0x9a9a9a, shininess: 70 }), glass = new MeshPhongMaterial({ vertexColors: true, specular: 0xffffff, shininess: 110, transparent: true, opacity: 0.66, depthWrite: false })
const lamps = new MeshBasicMaterial({ color: 0xfff2cf }), fire = new MeshBasicMaterial({ vertexColors: true }), lift = new Color(0xffffff)
/** Cars are lifted and warmed at night, so that they still stand out. Goes for every car made after it. */
export const vehicleMood = (glow: number) => { lift.setRGB(1 + glow * 2, 1 + glow * 1.5, 1 + glow * 0.8); for (const m of [trim, shine, glass]) m.color.copy(lift) }

/** A rallycross car: it gets muddy, leans in corners, dips under braking, and spits flame on the boost. */
export class CarModel {
  readonly root = new Group()
  private body = new Group()
  private wheels: Group[]
  private mud = { value: 0 }
  private own: [MeshPhongMaterial, MeshLambertMaterial, MeshBasicMaterial]
  private tail: MeshBasicMaterial
  private flames: Mesh
  private spin = 0; private roll = 0; private dip = 0; private last = 0
  constructor(def: CarDef, colour: number, number: number) {
    const c = build(def.id), coat = muddy(new MeshPhongMaterial({ vertexColors: true, color: new Color(colour).multiply(lift), specular: 0x6a6a6a, shininess: 55 }), this.mud), badge = muddy(new MeshLambertMaterial({ map: roundel(number), alphaTest: 0.5, color: lift }), this.mud)
    this.tail = new MeshBasicMaterial({ color: 0x7a1d1a }); this.own = [coat, badge, this.tail]
    const add = (g: BufferGeometry, m: Mesh['material'], cast = true) => { const o = new Mesh(g, m); o.castShadow = cast; o.receiveShadow = cast; this.body.add(o); return o }
    add(c.paint, coat); add(c.trim, trim); add(c.shine, shine); add(c.badges, badge, false).receiveShadow = true; add(c.head, lamps, false); add(c.tail, this.tail, false); add(c.glass, glass, false)
    this.flames = add(flames(), fire, false); this.flames.visible = false
    this.wheels = AXLES.flatMap(z => [-1, 1].map(s => {
      const pivot = new Group(), m = new Mesh(c.wheel, trim)
      m.castShadow = m.receiveShadow = true; pivot.add(m); pivot.position.set(s * 0.84, WHEEL, z); return pivot
    }))
    this.root.add(this.body, ...this.wheels)
  }
  update(c: Car, dt: number, time: number) {
    this.root.position.set(c.x, 0, c.z); this.root.rotation.y = c.yaw
    const push = dt ? Math.max(-32, Math.min(32, (c.v - this.last) / dt)) : 0, ease = 1 - Math.exp(-9 * dt)
    this.last = c.v
    const turn = Math.sin(c.way - c.yaw) * 1.6 + c.steer * Math.min(1, Math.abs(c.v) / 14) * 0.55
    this.roll += (turn * 0.13 + c.kerb * 0.06 - this.roll) * ease; this.dip += (-push * 0.0022 - this.dip) * ease
    const rough = c.on === 'tarmac' ? 0 : Math.min(1, Math.abs(c.v) / 20), bounce = rough * (Math.sin(time * 23) + Math.sin(time * 37 + 1)) * 0.022
    const rattle = c.kerb && c.v > 3 ? Math.sin(time * 90) * 0.035 : 0
    this.body.rotation.set(-this.dip * 1.2 + rough * Math.sin(time * 29) * 0.012, 0, this.roll * 1.25); this.body.position.y = 0.1 + rattle + bounce + (c.kerb || c.off ? 0.06 : 0); this.mud.value = c.mud
    this.spin += c.v * dt / WHEEL
    this.wheels.forEach((w, i) => { w.rotation.y = i > 1 ? -c.steer * 0.32 : 0; w.children[0].rotation.x = this.spin })
    this.tail.color.set(c.v < -0.2 ? 0xffffff : c.braking ? 0xff4a3a : 0x7a1d1a)
    this.flames.visible = c.boosting; if (c.boosting) { this.flames.scale.set(1, 1, 1 + 0.06 * Math.sin(time * 70)) }
  }
  dispose() { for (const m of this.own) m.dispose() } // the shapes are shared, and stay
}
