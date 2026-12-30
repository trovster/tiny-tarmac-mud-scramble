import { clamp, VERGE, wrap } from './Track.ts'
import type { Track } from './Track.ts'
import type { Ground } from './Tracks.ts'

export interface Drive { steer: number; throttle: number; brake: number; boost: number; handbrake: number }
export const COAST: Drive = { steer: 0, throttle: 0, brake: 0, boost: 0, handbrake: 0 }

/** What every car shares. Oversized for the road, like everything in Tiny Tarmac. */
export const CAR = {
  halfWidth: 1.05, halfLength: 2.25,
  top: 37, // m/s
  accel: 17, // m/s² from rest, falling to nothing at top speed
  braking: 32,
  reverse: 8,
  corner: 23, // the most the tyres turn the car (m/s²)
  steer: 2.9, // the most the nose turns (rad/s)
  /** Boost: more push and more speed. A full gauge lasts `lasts` seconds, and takes about three good patches of mud to fill. */
  boost: { push: 15, top: 1.22, lasts: 2, fill: 0.62 },
}
/** What each surface does: the grip and top speed it leaves, how far out the tail can hang (rad), how keenly the nose turns, and how quickly it covers the car in mud. */
export const GROUND: Record<Ground, { grip: number; top: number; drag: number; loose: number; turn: number; dirty: number }> = {
  tarmac: { grip: 1, top: 1, drag: 9, loose: 0.42, turn: 1.32, dirty: 0 },
  dirt: { grip: 0.8, top: 0.95, drag: 9, loose: 0.72, turn: 1.75, dirty: 0.02 },
  mud: { grip: 0.7, top: 0.74, drag: 13, loose: 0.8, turn: 1.8, dirty: 0.42 },
  water: { grip: 0.72, top: 0.62, drag: 20, loose: 0.6, turn: 1.5, dirty: -1.6 },
}
export type Model = 'nettle' | 'truffle' | 'badger' | 'ferret'
/** `corner` is grip on tarmac, and `loose` grip on everything else. */
export interface CarDef { id: Model; name: string; note: string; colour: number; number: number; top: number; accel: number; corner: number; loose: number }
/** A little better at one thing each, as a share of the standard car. */
export const CARS: CarDef[] = [
  { id: 'nettle', name: 'Nettle', note: 'A sensible hatchback, until it wasn’t', colour: 0x9fd13f, number: 24, top: 1, accel: 1, corner: 1, loose: 1 },
  { id: 'truffle', name: 'Truffle', note: 'Small, round, and happiest in mud', colour: 0xffc23d, number: 3, top: 0.97, accel: 1.03, corner: 0.99, loose: 1.09 },
  { id: 'badger', name: 'Badger', note: 'All corners, doesn’t like them', colour: 0xf3ead6, number: 80, top: 1.045, accel: 1, corner: 0.98, loose: 0.94 },
  { id: 'ferret', name: 'Ferret', note: 'Mostly engine. Bring a coat', colour: 0xf08a2c, number: 11, top: 0.965, accel: 1.13, corner: 1.05, loose: 0.99 },
]

/** What the garage has in stock. Each car comes in one of these. */
export const PAINTS: [name: string, colour: number][] = [
  ['Lime', 0x9fd13f], ['Post box', 0xd8352c], ['Marmalade', 0xf08a2c], ['Custard', 0xffc23d],
  ['Milk', 0xf3ead6], ['Duck egg', 0x7ccbd6], ['Council blue', 0x3f7fd0], ['Plum', 0x8d5bd1],
]

/**
 * An arcade car. It has a speed, a way it is going and a way it is pointing: the tyres pull the first of those round to the
 * second, but only so hard, so going in too fast runs wide. The handbrake lets the tail go, and so does anything that isn't tarmac.
 */
export class Car {
  /** The road it's on: the main one, or the joker. */
  track: Track
  readonly def: CarDef
  x = 0; z = 0
  /** Where the nose points, and which way the car is going. They differ in a slide. */
  yaw = 0; way = 0
  v = 0
  /** On the track: how far round (m) and how far right of the middle (m). */
  s = 0; d = 0
  /** Angle from the road's direction. */
  angle = 0
  curve = 0
  /** Half the width of the road here (m). */
  half = 0
  steer = 0; throttle = 0
  braking = false; boosting = false
  /** 0 to 1. */
  charge = 0
  /** How hard the tyres are sliding, 0 to 1. */
  slide = 0
  /** Which kerb two of the wheels are on: 1 right, -1 left, 0 neither. */
  kerb = 0
  /** Two wheels off the road, where there's no kerb. */
  off = false
  on: Ground = 'tarmac'
  /** How covered in mud it is, 0 to 1. */
  mud = 0
  /** Hardest knock since the game last read it (m/s). */
  hit = 0
  /** Share of the standard power: how rivals are made slower. */
  power = 1

  constructor(track: Track, def: CarDef) { this.track = track; this.def = def }

  reset(s: number, d: number) {
    const p = this.track.beside(s, d)
    Object.assign(this, { x: p.x, z: p.z, yaw: p.yaw, way: p.yaw, v: 0, steer: 0, throttle: 0, slide: 0, hit: 0, kerb: 0, off: false, braking: false, boosting: false, s: this.track.lap(s) })
    this.settle()
  }
  get top() { return CAR.top * this.def.top * this.power }
  /** The most it can turn (m/s²) on a surface. */
  hold(on: Ground) { return CAR.corner * (on === 'tarmac' ? this.def.corner : this.def.loose) * GROUND[on].grip * this.track.def.grip }
  /** How much of the car reaches out sideways across the road (m). */
  private get reach() { return Math.abs(Math.cos(this.angle)) * CAR.halfWidth + Math.abs(Math.sin(this.angle)) * CAR.halfLength }

  step(dt: number, { steer, throttle, brake, boost, handbrake }: Drive) {
    this.steer = steer; this.throttle = throttle
    this.boosting = boost > 0 && this.charge > 0 && this.v > 2
    if (this.boosting) this.charge = Math.max(0, this.charge - dt / CAR.boost.lasts)
    this.braking = brake > 0 && this.v > 0.5

    const ground = GROUND[this.on]
    // Pedals.
    const top = this.top * (this.boosting ? CAR.boost.top : 1) * ground.top * (this.off ? 0.74 : 1)
    if (brake > 0) this.v = this.v > 0.3 ? Math.max(0, this.v - CAR.braking * (0.35 + 0.65 * ground.grip) * brake * dt) : Math.max(-CAR.reverse, this.v - CAR.accel * 0.5 * dt)
    else if ((throttle > 0 || this.boosting) && !handbrake) {
      const push = CAR.accel * this.def.accel * (0.55 + 0.45 * this.power) * throttle * Math.max(0, 1 - (Math.max(0, this.v) / top) ** 2) * 1.3 + (this.boosting ? CAR.boost.push * Math.max(0, 1 - this.v / top) * 2 : 0)
      this.v += (this.v < 0 ? CAR.braking : push) * dt
    } else this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 5 * dt)
    if (handbrake > 0) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 13 * dt)
    if (this.v > top) this.v = Math.max(top, this.v - (this.off ? 22 : ground.drag) * dt)

    // Steering turns the nose. The tyres then turn the car, as hard as they can and no harder.
    const speed = Math.abs(this.v), loose = handbrake > 0 && speed > 6, grip = this.hold(this.on)
    const slip = wrap(this.yaw - this.way), most = loose ? 1 : ground.loose, turning = -steer * Math.sign(this.v || 1)
    let turn = turning * Math.min(CAR.steer * clamp(speed / 5, 0, 1), grip * (loose ? 2.3 : ground.turn) / Math.max(speed, 1))
    if (turn * slip > 0) turn *= Math.max(0, 1 - Math.abs(slip) / most) // the further out the tail, the less it turns
    this.yaw = wrap(this.yaw + turn * dt)
    const pull = Math.min(grip * (loose ? 0.75 : 1) / Math.max(speed, 1), 9)
    const off = wrap(this.yaw - this.way), fix = clamp(off, -pull * dt, pull * dt)
    this.way = wrap(this.way + fix)
    if (speed < 3) this.way = this.yaw
    this.v -= this.v * Math.sin(off - fix) ** 2 * (this.on === 'tarmac' ? 1.5 : 0.8) * dt // tyres going sideways slow it down
    this.slide = speed < 5 ? 0 : clamp((Math.abs(slip) - 0.16) * 3.4, 0, 1)
    if (loose) this.slide = Math.max(this.slide, 0.45)
    if (this.braking && speed > 20 && brake > 0.7) this.slide = Math.max(this.slide, 0.35)

    this.x += Math.sin(this.way) * this.v * dt; this.z += Math.cos(this.way) * this.v * dt
    this.settle()
    this.barrier(dt)

    // Mud slows the car down and fills the boost. A kerb does nothing but rattle, and the verge only slows it.
    const side = Math.sign(this.d) || 1, up = Math.abs(this.d) + this.reach - 0.25 > this.half
    this.kerb = up && this.track.kerb(this.s, side) ? side : 0
    this.off = up && !this.kerb
    if (this.on === 'mud' && this.v > 6) this.charge = Math.min(1, this.charge + CAR.boost.fill * dt)
    this.mud = clamp(this.mud + (GROUND[this.on].dirty * Math.min(1, speed / 12) + (this.off ? 0.03 * Math.min(1, speed / 12) : 0)) * dt, 0, 1)
  }

  /** Works out where on the track the car is. Where the two roads join, it's on whichever has its middle nearer. */
  settle() {
    let at = this.track.locate(this.x, this.z, this.s)
    const { other } = this.track
    if (this.track.joined(at.s)) {
      const o = other.locate(this.x, this.z, this.track.across(at.s)!)
      if (Math.abs(o.d) < Math.abs(at.d) - 0.15) { at = o; this.track = other }
    } else if (this.track.joker && !this.track.apart(at.s)) { at = { ...at, s: other.lap(this.track.across(at.s)!) }; this.track = other } // back on the road that everybody shares
    this.s = at.s; this.d = at.d; this.curve = at.frame.curve; this.half = at.frame.half; this.angle = wrap(this.yaw - at.frame.yaw)
    this.on = this.track.surface(this.s, this.d)
  }
  /** Keeps the whole car, not just its middle, inside the barriers. A graze costs little, and head-on costs nearly everything. */
  private barrier(dt: number) {
    const limit = this.half + VERGE - this.reach
    if (Math.abs(this.d) <= limit) return
    const side = Math.sign(this.d), road = wrap(this.yaw - this.angle), rx = -Math.cos(road), rz = Math.sin(road), over = Math.abs(this.d) - limit
    this.x -= rx * side * over; this.z -= rz * side * over; this.d = side * limit
    let vx = Math.sin(this.way) * this.v, vz = Math.cos(this.way) * this.v
    const into = (vx * rx + vz * rz) * side
    if (into > 0) {
      this.hit = Math.max(this.hit, into)
      vx -= rx * side * into * 1.25; vz -= rz * side * into * 1.25
      this.head(vx, vz)
      this.v *= 1 - Math.min(0.35, into * 0.018)
    }
    this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 14 * dt) // scraping along it
    // Swing the nose back towards the road.
    const along = Math.cos(this.angle) < 0 ? Math.PI : 0, turn = wrap(along - this.angle) * Math.min(1, 5 * dt)
    this.yaw = wrap(this.yaw + turn); this.angle = wrap(this.angle + turn)
  }
  /** Sets the speed and direction from a velocity, keeping reverse as reverse. */
  private head(vx: number, vz: number) {
    const back = vx * Math.sin(this.yaw) + vz * Math.cos(this.yaw) < 0 ? -1 : 1
    this.v = Math.hypot(vx, vz) * back
    if (Math.abs(this.v) > 0.5) this.way = Math.atan2(vx * back, vz * back)
  }
  get velocity(): [number, number] { return [Math.sin(this.way) * this.v, Math.cos(this.way) * this.v] }
  /** A bump from another car: moved apart by (px, pz), and its velocity changed by (dx, dz). */
  knock(px: number, pz: number, dx: number, dz: number) {
    const [vx, vz] = this.velocity
    this.x += px; this.z += pz
    this.hit = Math.max(this.hit, Math.hypot(dx, dz))
    this.head(vx + dx, vz + dz)
    this.settle(); this.barrier(0)
  }
}
