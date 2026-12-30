import { CanvasTexture, Color, ConeGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from 'three'
import type { Material } from 'three'
import { grid } from '../game/Race'
import { glow } from '../game/Effects'
import { plot, racingLine, VERGE } from '../game/Track'
import type { Track } from '../game/Track'
import type { Place } from '../game/Tracks'
import { Batch, flat, Grid, seeded, shade } from '../Shapes'
import { redTruck } from '../models'
import { LAND, scatter } from './scenery'
import type { Kit, Pick, Plot } from './scenery'

const YELLOW = 0xffbe3d, INK = 0x24262c, LIME = 0xa8dc5a, GREEN = 0x1f5a48, RED = 0xd8352c, WHITE = 0xf3ead6
const TARMAC = 0x4b4c57, PAINT = 0xe4dfd2, MUD = 0x4d3119, WATER = 0x5f8fa0
const FLAGS = [LIME, YELLOW, 0x7fd8f5, WHITE, 0xff8f7a]
/** Heights of the flat things on the ground (m): the verge, then the road, then what's on it, then the kerbs. The joker is just under the main road. */
const Y = { verge: 0.03, road: 0.06, on: 0.075, mark: 0.085, kerb: 0.12, under: 0.012 }
const CELL = 12, OUT = 6 // size of a plot of land (m), and how many of them are drawn outside the track
type XZ = [number, number]

/** Everything that stands still: the road, whatever is keeping people off it, and the countryside round it. */
export class Venue {
  readonly root = new Group()
  private leafMaterial = flat()
  private glassMaterial = new MeshLambertMaterial({ vertexColors: true })
  private pools?: InstancedMesh
  private crowd!: Crowd
  readonly track: Track
  /** Where the red truck from the delivery games is parked: beside the road, on every track. */
  truck?: { x: number; z: number; yaw: number }
  /** Beside the start, looking at it. */
  private stand?: { x: number; z: number; yaw: number }
  private lamps: { x: number; z: number }[] = []

  private constructor(track: Track) { this.track = track }
  /** Builds a venue in slices of a few milliseconds at most, so that it can go up while something else is on the screen. */
  static *build(track: Track): Generator<void, Venue> {
    yield* plot(track); yield* plot(track.other)
    const c = new Venue(track), rand = seeded(track.def.id.length * 977 + 13), pick: Pick = list => list[Math.floor(rand() * list.length)]
    const kit: Kit = { ground: new Grid(50), solid: new Grid(50), leaves: new Grid(50), glass: new Grid(50), rand, pick }
    c.stand = c.grandstand(kit); c.truck = c.space()
    if (c.truck) redTruck(kit.solid.put(c.truck, c.truck.yaw + 0.04))
    yield* c.road(kit, track.other); yield* c.road(kit, track)
    yield* c.barriers(kit, track); yield* c.barriers(kit, track.other)
    c.fork(kit)
    yield* c.roadside(kit)
    yield* c.land(kit)
    c.crowd = new Crowd(c.stands(rand), rand); yield
    for (const [grid, material, cast] of [[kit.ground, flat(), false], [kit.solid, flat(), true], [kit.leaves, c.leafMaterial, true], [kit.glass, c.glassMaterial, false]] as const) for (const m of grid.meshes(material, cast)) { c.root.add(m); yield }
    c.root.add(c.crowd.root); c.lettering()
    return c
  }
  /** leaves: tint for every tree. glow: how brightly the windows and lamps are lit, 0 to 1. */
  mood(leaves: number, light: number) {
    this.leafMaterial.color.set(leaves).multiplyScalar(1 + light * 0.5)
    this.glassMaterial.color.set(light > 0.4 ? 0x6b5a48 : 0xffffff)
    this.glassMaterial.emissive.set(0xffc877).multiplyScalar(light)
    if (light < 0.4 || this.pools) return
    const m = new Matrix4()
    this.pools = new InstancedMesh(new PlaneGeometry(30, 30).rotateX(-Math.PI / 2), glow(128, 128, 0xffd9a0, (u, v) => 0.05 * light * Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) * 2) ** 1.5), this.lamps.length)
    this.lamps.forEach((l, i) => this.pools!.setMatrixAt(i, m.makeTranslation(l.x, 0.14, l.z)))
    this.pools.frustumCulled = false; this.root.add(this.pools)
  }
  update(time: number) { this.crowd.update(time) }

  /** How far a place is outside the barriers of both roads (m). */
  private outside(x: number, z: number) { return Math.min(this.track.outside(x, z), this.track.other.outside(x, z)) }
  /** Points along a road, `d` to the right of its middle. */
  private side(t: Track, from: number, to: number, d: number | ((i: number) => number)): XZ[] {
    const { points } = t, n = points.length, out: XZ[] = []
    for (let i = from; i <= to; i++) { const p = points[(i + n) % n], o = typeof d === 'number' ? d : d((i + n) % n); out.push([p.x - Math.cos(p.yaw) * o, p.z + Math.sin(p.yaw) * o]) }
    return out
  }
  /** Which points of a road to draw: all of the main one, and only the joker's own part of the other. */
  private span(t: Track): [number, number] { return t.joker ? [Math.floor(t.fork.split / t.step), Math.ceil(t.fork.merge / t.step)] : [0, t.points.length] }

  private *road({ ground, solid, rand }: Kit, t: Track) {
    const { def, points, step, other } = t, n = points.length, line = racingLine(t), land = LAND[def.place], low = t.joker ? -Y.under : 0, [first, last] = this.span(t)
    const half = (i: number) => points[i].half, dirt = (i: number) => t.ground(i * step) === 'dirt', earth = land.earth
    /** Whether a place on this road is on the other one as well, where one road's edge would cross the other. */
    const shared = (i: number, d: number) => { const s = (i % n) * step; if (!t.joined(s)) return false; const [[x, z]] = this.side(t, i, i, d); return other.outside(x, z) < -VERGE + 0.1 }
    for (let i = first; i < last;) {
      yield
      let j = i + 1
      while (j < last && j - i < 14 && dirt(j % n) === dirt(i % n)) j++
      const b = ground.at(points[i % n].x, points[i % n].z), loose = dirt(i % n), base = loose ? earth : TARMAC, wide = 2 * half(i % n); b.offset = undefined
      b.band(land.verge, this.side(t, i, j, k => -half(k) - VERGE - 3), this.side(t, i, j, k => half(k) + VERGE + 3), Y.verge + low)
      b.band(shade(base, 1), this.side(t, i, j, k => -half(k) - 0.1), this.side(t, i, j, k => half(k) + 0.1), Y.road + low)
      const fit = (k: number) => Math.min(k, j)
      for (let k = 0; k < (loose ? 7 : 3); k++) { // repairs to the tarmac, and scrapes along the dirt
        const w = loose ? 0.4 + rand() * 1.6 : 1 + rand() * 3, o = (rand() - 0.5) * (wide - w - 0.6), a = i + Math.floor(rand() * Math.max(1, j - i - 2)), l = 2 + Math.floor(rand() * 7)
        b.band(shade(base, 0.86 + rand() * 0.26), this.side(t, a, fit(a + l), o - w / 2), this.side(t, a, fit(a + l), o + w / 2), Y.road + low + 0.002 + k * 0.001)
      }
      const strip = (colour: Color, o: number, w: number, y: number) => b.band(colour, this.side(t, i, j, k => line.offset[k] + o - w), this.side(t, i, j, k => line.offset[k] + o + w), y + low)
      if (loose) { // ruts where everybody drives, and a ridge of loose stuff along the edges
        for (const o of [-0.95, 0.95]) { strip(shade(earth, 0.74), o, 0.42, Y.road + 0.01); strip(shade(earth, 0.62), o, 0.16, Y.road + 0.012) }
        for (let k = i; k < j; k += 2) for (const s of [-1, 1]) {
          if (rand() < 0.4 || shared(k, s * half(k % n))) continue
          const [[x, z]] = this.side(t, k, k, s * (half(k % n) + 0.15 + rand() * 0.5))
          solid.at(x, z).blob(shade(earth, 0.8 + rand() * 0.3), 0.2 + rand() * 0.5, { y: 0.02, sy: 0.4, ry: rand() * 6 }, 0)
        }
        for (let k = 0; k < 5; k++) { const [[x, z]] = this.side(t, i, i, (rand() - 0.5) * wide); ground.at(x + rand() * 6 - 3, z + rand() * 6 - 3).disc(shade(earth, rand() < 0.5 ? 1.25 : 0.7), 0.1 + rand() * 0.16, 0, 0, Y.road + low + 0.013, 5) }
        b.offset = undefined
      } else {
        for (const o of [-0.85, 0.85]) strip(shade(TARMAC, 0.7), o, 0.26, Y.road + 0.009)
        for (const s of [-1, 1]) for (let k = i; k < j; k++) if (!shared(k, s * half(k % n)) && !shared(k + 1, s * half((k + 1) % n))) b.band(PAINT, this.side(t, k, k + 1, p => s * (half(p) - 0.42)), this.side(t, k, k + 1, p => s * (half(p) - 0.26)), Y.mark + low)
      }
      i = j
    }
    // Where the two surfaces meet: a ragged edge, and mud carried a long way up the clean road.
    for (let i = first; i < last; i++) {
      const k = i % n, m = (i + 1) % n
      if (dirt(k) === dirt(m)) continue
      const way = dirt(k) ? 1 : -1, b = ground.at(points[k].x, points[k].z); b.offset = undefined
      for (let e = 0; e < 46; e++) {
        const near = rand() < 0.62, w = near ? 0.5 + rand() * 1.2 : 0.12 + rand() * 0.4, o = near ? (rand() - 0.5) * 2 * (half(k) - w) : line.offset[k] + (rand() < 0.5 ? -0.95 : 0.95) + (rand() - 0.5) * 0.5, l = near ? 1 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * (way > 0 ? 13 : 4)), a = way > 0 ? i : i + 1 - l
        b.band(shade(earth, 0.8 + rand() * 0.25), this.side(t, a, a + l, o - w / 2), this.side(t, a, a + l, o + w / 2), Y.road + low + 0.0105 + e * 0.0002)
      }
      yield
    }
    // Mud and water, in layers with a wobbly edge.
    for (const p of t.puddles) {
      if (t.joker !== t.apart(p.s) && t.joker) continue // the shared ones belong to the main road
      const f = t.beside(p.s, p.d), b = ground.put(f, f.yaw), wave = [rand() * 6, rand() * 6]
      const splash = (colour: Color, size: number, y: number, x = 0, z = 0) => b.poly(colour, Array.from({ length: 30 }, (_, i) => { const a = i / 30 * Math.PI * 2, r = size * (1 + 0.07 * Math.sin(a * 3 + wave[0]) + 0.05 * Math.sin(a * 7 + wave[1])); return [Math.cos(a) * r * p.width / 2 + x, Math.sin(a) * r * p.length / 2 + z] as XZ }), { y: y + low })
      const wet = p.kind === 'water', on = Y.on + 0.004
      splash(shade(wet ? MUD : earth, wet ? 1.25 : 0.62), 1.1, on); splash(new Color(wet ? WATER : MUD), 1, on + 0.002)
      splash(shade(wet ? WATER : MUD, wet ? 1.14 : 0.8), 0.62, on + 0.003, p.width * 0.05, -p.length * 0.05)
      for (let k = 0; k < 7; k++) b.quad(shade(wet ? WATER : MUD, wet ? 1.6 : 1.7), 0.08 + rand() * 0.14, 0.6 + rand() * p.length * 0.16, (rand() - 0.5) * p.width * 0.6, (rand() - 0.5) * p.length * 0.6, on + 0.005)
      if (!wet) for (let k = 0; k < 18; k++) { const a = rand() * Math.PI * 2, r = 1 + rand() * 0.16; solid.put(f, f.yaw).blob(shade(MUD, 0.8 + rand() * 0.5), 0.14 + rand() * 0.24, { x: Math.cos(a) * r * p.width / 2, y: 0.05, z: Math.sin(a) * r * p.length / 2, sy: 0.4 }, 0) }
      yield
    }
    // Kerbs, where there's tarmac to put them beside: red and white by turns.
    const stripe = Math.max(1, Math.round(1.6 / step))
    for (const s of [-1, 1]) for (let i = first; i < last; i++) {
      if (i % 60 === 0) yield
      if (!t.kerb(i * step, s) || shared(i, s * (half(i % n) + 0.7))) continue
      const b = ground.at(points[i % n].x, points[i % n].z); b.offset = undefined
      b.band(Math.floor(i / stripe) % 2 ? RED : 0xffffff, this.side(t, i, i + 1, k => s * (half(k) - 0.2)), this.side(t, i, i + 1, k => s * (half(k) + 1.35)), Y.kerb + low)
    }
    if (t.joker) return
    // The start: a chequered line, and six boxes side by side.
    const f = t.at(0), b = ground.at(f.x, f.z); b.offset = undefined
    const box = (colour: number, s: number, d: number, l: number, w: number, y = Y.mark + 0.012) => { const p = t.beside(s, d); b.quad(colour, w, l, p.x, p.z, y, p.yaw) }
    const across = Math.floor((f.half * 2 - 0.6) / 0.9)
    for (let row = 0; row < 3; row++) for (let k = 0; k < across; k++) box((row + k) % 2 ? INK : 0xffffff, 0.45 + row * 0.9, (k - (across - 1) / 2) * 0.9, 0.9, 0.9)
    for (let k = 0; k < 6; k++) { const g = grid(k, 1); box(0xffffff, g.s + 2.6, g.d, 0.18, 2.5); for (const o of [-1.17, 1.17]) box(0xffffff, g.s + 1.3, g.d + o, 2.6, 0.14) }
  }

  private *barriers({ solid, rand }: Kit, t: Track) {
    const { step, points, def, other } = t, n = points.length, every = 2, [first, last] = this.span(t)
    const bend = (i: number) => t.bends.some(b => t.lap(i * step - b.from + 8) < b.to - b.from + 22), edge = (i: number) => points[i % n].half + VERGE + 0.22
    for (const s of [-1, 1]) for (let i = first; i < last; i += every) {
      if (i % 60 === 0) yield
      const a = this.side(t, i, i, s * edge(i))[0], c = this.side(t, i + every, i + every, s * edge(i + every))[0], l = Math.hypot(c[0] - a[0], c[1] - a[1]) + 0.06, yaw = Math.atan2(c[0] - a[0], c[1] - a[1]), x = (a[0] + c[0]) / 2, z = (a[1] + c[1]) / 2
      if (t.joined((i % n) * step) && other.outside(x, z) < 0.35) continue // that's the way onto the other road
      const b = solid.put({ x, z }, yaw), k = Math.floor(i / every)
      if (bend(i % n)) { // tyres, three high, bolted together and painted
        const count = Math.max(1, Math.round(l / 1.02))
        for (let q = 0; q < count; q++) { const v = (q + 0.5) * l / count - l / 2; b.cylinder(k % 3 ? 0x2b2c33 : RED, 0.54, 0.3, { z: v }, 9).cylinder(k % 3 ? 0x33343c : WHITE, 0.54, 0.3, { y: 0.31, z: v }, 9).cylinder(k % 3 ? 0x2b2c33 : RED, 0.54, 0.3, { y: 0.62, z: v }, 9).cylinder(0x17181c, 0.27, 0.02, { y: 0.92, z: v }, 8) }
      } else wall(b, def.place, k, l, rand)
    }
  }
  /** The split: tyres in the crook of it, and a big yellow board so that nobody can say they didn't see it. */
  private fork({ solid }: Kit) {
    const { track } = this, joker = track.other, { side } = joker.bends[track.def.joker.after]
    for (const [s, back] of [[track.fork.open, 1], [track.fork.close, -1]]) {
      const p = track.beside(s + back * 1.2, side * (track.at(s).half + VERGE + 0.5)), b = solid.put(p, p.yaw)
      for (let row = 0; row < 3; row++) for (let q = -row; q <= row; q++) for (let h = 0; h < 3; h++) if (this.outside(p.x + Math.sin(p.yaw) * row * back, p.z + Math.cos(p.yaw) * row * back) > -0.6) b.cylinder(h === 1 ? WHITE : YELLOW, 0.52, 0.32, { x: q * 0.55, y: h * 0.33, z: back * row * 1.0 }, 10)
      if (back > 0) {
        const y = p.yaw, at = { x: p.x + Math.sin(y) * 4.2, z: p.z + Math.cos(y) * 4.2 }, sign = solid.put(at, y)
        for (const o of [-1.7, 1.7]) sign.box(0x3b4048, 0.16, 2.4, 0.16, { x: o, z: 0.12 })
        sign.box(INK, 4.6, 1.75, 0.14, { y: 1.7, z: 0.1, rx: 0.5 })
        this.board('JOKER', side > 0 ? '→' : '←', at, y)
      }
    }
    // Bollards either side of the way in.
    for (let s = joker.fork.open - 2; s < joker.fork.open + 14; s += 3) { const p = joker.beside(s, side * (joker.at(s).half + 0.9)); solid.at(p.x, p.z).cylinder(YELLOW, 0.17, 0.95, {}, 8).cylinder(INK, 0.18, 0.2, { y: 0.45 }, 8) }
  }
  private board(text: string, arrow: string, at: { x: number; z: number }, yaw: number) {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, map = new CanvasTexture(canvas)
    canvas.width = 640; canvas.height = 236; map.colorSpace = SRGBColorSpace; map.anisotropy = 8
    void document.fonts.load('italic 900 150px Barlow').then(() => {
      ctx.fillStyle = '#ffbe3d'; ctx.fillRect(0, 0, 640, 236); ctx.fillStyle = '#26272d'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.font = 'italic 900 168px Barlow, sans-serif'; ctx.fillText(text, arrow === '→' ? 256 : 384, 128, 430)
      const x = arrow === '→' ? 556 : 84, d = arrow === '→' ? 1 : -1
      ctx.beginPath(); ctx.moveTo(x + d * 58, 118); ctx.lineTo(x - d * 6, 52); ctx.lineTo(x - d * 6, 94); ctx.lineTo(x - d * 54, 94); ctx.lineTo(x - d * 54, 142); ctx.lineTo(x - d * 6, 142); ctx.lineTo(x - d * 6, 184); ctx.fill()
      map.needsUpdate = true
    })
    const m = new Mesh(new PlaneGeometry(4.4, 1.62), new MeshBasicMaterial({ map, side: DoubleSide })), g = new Group()
    m.position.set(0, 2.5, 0.16); m.rotation.set(-0.5, Math.PI, 0, 'YXZ'); g.position.set(at.x, 0, at.z); g.rotation.y = yaw; g.add(m); this.root.add(g)
  }

  /** A stand full of people beside the start, on the outside of it. */
  private grandstand({ solid, rand }: Kit) {
    const { track } = this, side = -track.bends[0].side
    for (const s of [-12, 4, 20]) {
      const d = side * (track.at(0).half + VERGE + 8.6), p = track.beside(s, d)
      if ([-11, 0, 11].some(o => [-4, 4].some(q => { const e = track.beside(s + o, d + q); return this.outside(e.x, e.z) < 3 }))) continue
      const yaw = p.yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2), b = solid.put(p, yaw), seats = [RED, WHITE, LIME, 0x3f7fd0] // looks at the road, which is along its +z
      for (let row = 0; row < 5; row++) {
        b.box(row % 2 ? 0x8f959d : 0x9da3aa, 21, 0.55 * (row + 1), 1.25, { z: 2.4 - row * 1.25 })
        for (let k = 0; k < 25; k++) {
          const x = -9.6 + k * 0.8, y = 0.55 * (row + 1), z = 2.3 - row * 1.25
          b.box(seats[Math.floor(k / 7) % 4], 0.6, 0.12, 0.5, { x, y, z })
          if (rand() < 0.74) b.cylinder([0xff8f7a, 0x3f7fd0, YELLOW, 0x37b78c, WHITE, 0x8d5bd1, 0x5a6470][Math.floor(rand() * 7)], 0.27, 0.62, { x, y: y + 0.12, z }, 6, 0.2).blob([0xf0c9a4, 0xc98f62, 0x8a5a3c, 0x5b3b29][Math.floor(rand() * 4)], 0.2, { x, y: y + 0.92, z })
        }
      }
      for (const x of [-10.4, 10.4]) b.box(0x3b4048, 0.2, 5.8, 0.2, { x, z: -3.6 }).box(0x3b4048, 0.2, 5.2, 0.2, { x, z: -1.4 })
      for (let k = 0; k < 10; k++) b.box(k % 2 ? WHITE : GREEN, 2.14, 0.12, 4.2, { x: -9.63 + k * 2.14, y: 5.5, z: -2.9, rx: -0.12 })
      return { ...p, yaw }
    }
  }

  /** The first place with room for a truck beside a straight, a bit further round on each track. */
  private space() {
    const { track } = this, { def } = track, all = Math.floor((track.length - 22) / 11), from = Math.floor(all * (0.25 + def.id.length % 4 * 0.15))
    for (let i = 0; i < all; i++) for (const side of [1, -1]) {
      const s = 14 + ((from + i) % all + 0.5) * 11, edge = track.edge(s)
      if (s < 60 || s > track.length - 60 || [-6, 0, 6].some(o => track.at(s + o).curve) || track.apart(s)) continue
      if ([-4.2, 0, 4.2].flatMap(o => [1.6, 4.8].map(d => track.beside(s + o, side * (edge + d)))).every(({ x, z }) => this.outside(x, z) > 1 && !this.near(this.stand, x, z, 15))) return track.beside(s, side * (edge + 3.4))
    }
  }
  private near(p: { x: number; z: number } | undefined, x: number, z: number, room: number) { return !!p && Math.hypot(p.x - x, p.z - z) < room }
  private blocked(x: number, z: number, room: number) { return this.near(this.truck, x, z, room) || !!this.stand && this.near(this.stand, x, z, room + 7) }
  /** Lamps, trees, flags, bunting and the start arch. */
  private *roadside(kit: Kit) {
    const { track } = this, { def } = track, { solid, rand } = kit, dark = def.light === 'night' || def.light === 'rain', land = LAND[def.place]
    let k = 0
    for (const t of [track, track.other]) for (let s = 12; s < t.length - 8; s += 9, k++) for (const side of [-1, 1]) {
      if (side < 0) yield
      if (t.joker && !t.apart(s)) continue
      const edge = t.edge(s), lamp = (k + (side > 0 ? 1 : 0)) % (dark ? 2 : 4) === 0, p = t.beside(s, side * (edge + (lamp ? 1.6 : 2.4))), yaw = p.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.PI // facing the road
      if (this.outside(p.x, p.z) < 1.2 || this.blocked(p.x, p.z, 7)) continue
      if (lamp) { // a floodlight on a mast
        const b = solid.put(p, yaw), g = kit.glass.put(p, yaw)
        b.box(0x9d9384, 0.8, 0.35, 0.8).cylinder(0x59606b, 0.12, 6.8, { y: 0.3 }, 7, 0.08).box(0x3b4048, 2.2, 0.12, 0.12, { y: 7, z: 0.1 })
        for (const x of [-0.75, 0, 0.75]) { b.box(0x3b4048, 0.62, 0.5, 0.26, { x, y: 6.8, z: 0.18, rx: 0.7 }); g.box(0xfff3d6, 0.5, 0.38, 0.05, { x, y: 6.86, z: 0.33, rx: 0.7 }) }
        this.lamps.push(t.beside(s, side * (edge - 4)))
      } else if (rand() < 0.3) feather(solid.put(p, p.yaw + (rand() - 0.5) * 0.5), FLAGS[Math.floor(rand() * FLAGS.length)])
      else if (rand() < land.trees) land.tree(kit, p.x, p.z, 0.8 + rand() * 0.35)
    }
    // Bunting over the straights.
    for (let s = 50; s < track.length - 40; s += 58) {
      if ([-6, 0, 6].some(o => track.at(s + o).curve) || track.apart(s)) continue
      const { yaw } = track.at(s), span = track.edge(s) + 0.8
      if ([-span, span].some(o => { const p = track.beside(s, o); return this.outside(p.x, p.z) < 0.5 })) continue
      for (const o of [-span, span]) { const p = track.beside(s, o); solid.at(p.x, p.z).cylinder(0xe9e2d2, 0.09, 6.4, {}, 6).blob(YELLOW, 0.2, { y: 6.5 }) }
      const count = Math.round(span * 2 / 0.95)
      for (let i = 0; i < count; i++) {
        const u = (i + 0.5) / count, p = track.beside(s, -span + 2 * span * u), y = 6.3 - Math.sin(Math.PI * u) * 1.1
        solid.at(p.x, p.z).add(FLAG, FLAGS[i % FLAGS.length], { x: 0, y: y - 0.35, z: 0, ry: yaw, rx: 0.9, sx: 0.36, sy: 0.75, sz: 0.05 })
        solid.at(p.x, p.z).box(0xe9e2d2, 1, 0.04, 0.04, { y, ry: yaw })
      }
    }
    // An inflatable arch over the start, just past the line so that it doesn't hide the grid.
    const s = 7, g = track.beside(s, 0), b = solid.put(g, g.yaw), w = track.edge(s) + 1.1, parts = 15
    for (let i = 0; i < parts; i++) {
      const a = i / parts * Math.PI, c = (i + 1) / parts * Math.PI, X = (v: number) => -Math.cos(v) * w, H = (v: number) => Math.sin(v) ** 0.55 * 5.6, l = Math.hypot(X(c) - X(a), H(c) - H(a))
      b.cylinder(i % 2 ? 0x2b2c33 : LIME, 0.62, l + 0.3, { x: X(a), y: H(a), rz: -Math.atan2(X(c) - X(a), H(c) - H(a)) }, 12)
    }
    for (const o of [-w, w]) b.box(0x6d717a, 1.7, 0.5, 1.7, { x: o })
  }

  /** Fills the map with whatever this place has, wherever the road isn't. */
  private *land(kit: Kit) {
    const { track } = this, all = [...track.points, ...track.other.points], xs = all.map(p => p.x), zs = all.map(p => p.z)
    const c0 = Math.floor(Math.min(...xs) / CELL) - OUT, c1 = Math.ceil(Math.max(...xs) / CELL) + OUT, r0 = Math.floor(Math.min(...zs) / CELL) - OUT, r1 = Math.ceil(Math.max(...zs) / CELL) + OUT
    const plots: Plot[] = [], kept = [this.truck && { ...this.truck, room: 7 }, this.stand && { ...this.stand, room: 13 }]
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      let gap = Infinity // from the barriers to the nearest edge of the plot (m)
      for (const p of all) { const dx = Math.max(Math.abs(p.x - c * CELL) - CELL / 2, 0), dz = Math.max(Math.abs(p.z - r * CELL) - CELL / 2, 0); gap = Math.min(gap, Math.hypot(dx, dz) - p.half - VERGE) }
      plots.push({ c, r, x: c * CELL, z: r * CELL, gap, used: gap < 3.6 || kept.some(k => k && Math.max(Math.abs(k.x - c * CELL), Math.abs(k.z - r * CELL)) < k.room + CELL / 2) })
      if (plots.length % 40 === 0) yield
    }
    yield* scatter(kit, track.def.place, plots, CELL, (x, z) => this.outside(x, z) > 3 && !this.blocked(x, z, 6))
  }

  /** Where people stand: all along the start, round the outside of the corners, and at the joker. */
  private stands(rand: () => number) {
    const { track } = this, spots: { x: number; z: number; yaw: number }[] = []
    const row = (t: Track, from: number, to: number, side: number, each: number) => { for (let s = from; s < to; s += each) for (const back of [0, 1.1]) {
      if (rand() < 0.25) continue
      const p = t.beside(s + rand() * 0.5, side * (t.edge(s) + 1.3 + back + rand() * 0.3))
      if (!this.near(this.truck, p.x, p.z, 6) && this.outside(p.x, p.z) > 1) spots.push({ x: p.x, z: p.z, yaw: p.yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2) })
    } }
    row(track, -34, 26, -1, 1.15); row(track, -34, 26, 1, 1.15)
    for (const b of track.bends) { const mid = (b.from + b.to) / 2; row(track, mid - 14, b.to - 6, -b.side, 1.3); row(track, mid - 4, mid + 4, b.side, 1.5) }
    const { open, close } = track.other.fork; for (const side of [-1, 1]) row(track.other, (open + close) / 2 - 12, (open + close) / 2 + 12, side, 1.3)
    return spots
  }
  /** Lettering on the tarmac, once the font has loaded. */
  private lettering() {
    const { track } = this, texts = ['MUD SCRAMBLE', 'WIPE YOUR FEET', 'SLOW', 'MIND THE SHEEP', 'NO WELLIES']
    void document.fonts.load('italic 900 100px Barlow').then(() => {
      let k = 0
      for (let s = 30; s < track.length - 50; s += 9) {
        if ([-12, 0, 12].some(o => track.at(s + o).curve || track.ground(s + o) === 'dirt' || track.apart(s + o))) continue
        const p = track.beside(s, 0), t = texts[k++ % texts.length]
        this.root.add(words(t, '#e4dfd2', Math.min(track.at(s).half * 1.7, t.length * 1.6), p.x, p.z, p.yaw + Math.PI, Y.mark + 0.008)); s += 60
      }
      const s = track.fork.split - 15, p = track.beside(s, track.other.bends[track.def.joker.after].side * 2.6)
      this.root.add(words('JOKER', '#ffbe3d', 5.6, p.x, p.z, p.yaw + Math.PI, Y.mark + 0.012))
    })
  }
  dispose() { dispose(this.root) }
}
/** One flag of the bunting, hanging point down. */
const FLAG = new ConeGeometry(1, 1, 3).rotateX(Math.PI)
/** A tall flag shaped like a feather, for somebody's sponsor. */
function feather(b: Batch, colour: number) {
  b.cylinder(0x3b4048, 0.05, 4.6, {}, 5).box(0x6d717a, 0.9, 0.08, 0.9)
  for (let i = 0; i < 6; i++) b.box(i % 5 === 3 ? WHITE : colour, 0.05, 0.62, [0.5, 0.95, 1.05, 1.05, 1, 0.7][i], { y: 0.9 + i * 0.6, z: [0.5, 0.95, 1.05, 1.05, 1, 0.7][i] / 2 })
}
/** What lines the straights, which depends on what the place had lying about. */
function wall(b: Batch, place: Place, k: number, l: number, rand: () => number) {
  switch (place) {
    case 'farm': b.box(shade(0xd9b45f, 0.92 + rand() * 0.16), 0.8, 0.72, l - 0.04); for (const v of [-0.25, 0.25]) b.box(0x8a5f3a, 0.82, 0.74, 0.05, { z: v * l }); if (k % 5 === 0) b.box(shade(0xd9b45f, 1.06), 0.76, 0.6, l * 0.8, { y: 0.72, ry: 0.1 }); break
    case 'quarry': b.taper(k % 4 === 0 ? RED : shade(0xb9b2a5, 0.94 + rand() * 0.12), 0.75, 0.3, l, 0.44, l).box(k % 4 === 0 ? RED : shade(0xb9b2a5, 1.05), 0.3, 0.62, l - 0.04, { y: 0.28 }); break
    case 'forest': for (const [x, y, r] of [[-0.26, 0.26, 0.27], [0.26, 0.26, 0.25], [0, 0.68, 0.26]]) b.cylinder(shade(0x7a5a40, 0.86 + rand() * 0.3), r, l + 0.02, { x, y, z: -l / 2, rx: Math.PI / 2 }, 8); break
    case 'airfield': b.taper(k % 2 ? RED : 0xffffff, 0.7, 0.7, l - 0.06, 0.4, l - 0.06).box(k % 2 ? shade(RED, 0.8) : 0xd8d8d8, 0.24, 0.12, l * 0.5, { y: 0.7 }); break
    case 'marsh': b.box(0x7b6048, 0.14, 1.05, 0.14, { z: -l / 2 }); for (const y of [0.25, 0.68]) b.box(shade(0x9a7b5c, 0.9 + rand() * 0.2), 0.09, 0.26, l, { y }); break
    case 'stadium': { const ad = [LIME, INK, YELLOW, 0x3f7fd0][Math.floor(k / 4) % 4]; b.box(ad, 0.18, 0.95, l).box(0xe9e2d2, 0.26, 0.1, l, { y: 0.93 }).box(0x8f959d, 0.5, 0.14, l) }
  }
}

/** Everyone who came to watch. They bounce. */
class Crowd {
  readonly root = new Group()
  private bodies: InstancedMesh
  private heads: InstancedMesh
  private people: { x: number; z: number; yaw: number; size: number; beat: number; jump: number }[]
  constructor(spots: { x: number; z: number; yaw: number }[], rand: () => number) {
    const b = new Batch(), h = new Batch(), tint = new Color()
    b.cylinder(0xffffff, 0.32, 0.95, {}, 7, 0.24).box(0xffffff, 0.86, 0.2, 0.22, { y: 0.66, z: 0.12, rx: -0.3 })
    h.blob(0xffffff, 0.25, { y: 1.16 })
    this.bodies = new InstancedMesh(b.geometry(), flat(), spots.length); this.heads = new InstancedMesh(h.geometry(), flat(), spots.length)
    this.people = spots.map(s => ({ ...s, size: 0.9 + rand() * 0.3, beat: rand() * 6, jump: rand() < 0.5 ? 0.12 + rand() * 0.3 : 0 }))
    spots.forEach((_, i) => {
      this.bodies.setColorAt(i, tint.set([0xff8f7a, 0x3f7fd0, YELLOW, 0x37b78c, WHITE, 0x8d5bd1, 0x5a6470, 0xf27fb2][Math.floor(rand() * 8)]))
      this.heads.setColorAt(i, tint.set([0xf0c9a4, 0xc98f62, 0x8a5a3c, 0x5b3b29, 0xe3b48c][Math.floor(rand() * 5)]))
    })
    this.bodies.castShadow = true
    for (const m of [this.bodies, this.heads]) m.frustumCulled = false
    this.root.add(this.bodies, this.heads); this.update(0)
  }
  private m = new Matrix4(); private q = new Quaternion(); private p = new Vector3(); private s = new Vector3()
  update(time: number) {
    const { m, q, p, s } = this
    this.people.forEach((o, i) => {
      m.compose(p.set(o.x, o.jump * Math.abs(Math.sin(time * 5 + o.beat)), o.z), q.setFromAxisAngle(UP, o.yaw), s.setScalar(o.size))
      this.bodies.setMatrixAt(i, m); this.heads.setMatrixAt(i, m)
    })
    this.bodies.instanceMatrix.needsUpdate = this.heads.instanceMatrix.needsUpdate = true
  }
}
const UP = new Vector3(0, 1, 0)

/** Worn painted lettering that lies on the ground. */
export function words(text: string, colour: string, width: number, x: number, z: number, ry: number, y = 0.02) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!, font = 'italic 900 150px Barlow, sans-serif'
  ctx.font = font
  canvas.width = Math.ceil(ctx.measureText(text).width) + 30; canvas.height = 150
  ctx.font = font; ctx.fillStyle = colour; ctx.textBaseline = 'middle'; ctx.fillText(text, 15, 80)
  ctx.globalCompositeOperation = 'destination-out'
  const rand = seeded(text.length * 97 + 5)
  for (let i = 0; i < canvas.width / 5; i++) ctx.fillRect(rand() * canvas.width, rand() * 150, 3 + rand() * 16, 2 + rand() * 4)
  const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 4
  const m = new Mesh(new PlaneGeometry(width, width * canvas.height / canvas.width).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map, transparent: true, depthWrite: false, opacity: 0.85 }))
  m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true
  return m
}

export const dispose = (root: Group) => root.traverse(o => {
  const m = o as Mesh
  if (!m.isMesh) return
  m.geometry.dispose()
  for (const x of [m.material].flat() as Material[]) { (x as MeshBasicMaterial).map?.dispose(); x.dispose() }
})
