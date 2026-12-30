import { CAR, GROUND } from './Car.ts'
import type { Car, Drive } from './Car.ts'
import { clamp, wrap } from './Track.ts'
import type { RacingLine, Track } from './Track.ts'

const WIDE = CAR.halfWidth * 2, LONG = CAR.halfLength * 2
/** How the rivals drive: how far ahead they aim (m, and s), how sharply they steer, and how much of the grip and brakes they plan on. */
const STYLE = { reach: 4.5, look: 0.2, gain: 3.4, grip: 0.9, brakes: 0.6 }

/** One way round, and the fastest a car should go at each point of it, so that there's always room to brake. */
interface Route { track: Track; line: RacingLine; limits: Float32Array }
function route(car: Car, line: RacingLine): Route {
  const { track } = line, n = line.curve.length, on = Array.from({ length: n }, (_, i) => track.surface(i * track.step, line.offset[i]))
  const limits = line.curve.map((k, i) => Math.min(90, Math.sqrt(car.hold(on[i]) * STYLE.grip / Math.max(k, 1e-4))))
  for (let i = 2 * n - 1; i >= 0; i--) limits[i % n] = Math.min(limits[i % n], Math.sqrt(limits[(i + 1) % n] ** 2 + 2 * CAR.braking * (0.35 + 0.65 * GROUND[on[i % n]].grip) * STYLE.brakes * track.step))
  return { track, line, limits }
}

/** Drives one car round the racing line: brakes for corners, pulls out to pass, dips into the mud for boost, and spends it on the straights. */
export class Driver {
  readonly car: Car
  private main: Route
  private long: Route
  private way: Route
  /** Whether to take the joker the next time it comes round. */
  joker = false
  /** 0 keeps out of the way, 1 doesn't move over for anyone. */
  nerve = 0.5
  /** Multiplies its speed in the corners. */
  pace = 1
  private aside = 0

  constructor(car: Car, main: RacingLine, joker: RacingLine) { this.car = car; this.main = route(car, main); this.long = route(car, joker); this.way = this.main }
  /** Makes its mind up before the roads part. After that it's stuck with the one it's on. */
  private choose() {
    const { car } = this, { track } = car
    if (!track.apart(car.s)) this.way = this.joker && car.s < track.fork.split ? this.long : this.main
    else if (!track.joined(car.s)) this.way = track.joker ? this.long : this.main
  }
  /** Where a car is on the road this one is following, or undefined if it's on the other. */
  private find(car: Car): { s: number; d: number } | undefined {
    const { track } = this.way
    if (car.track === track) return car
    const s = car.track.across(car.s)
    if (s === undefined) return undefined
    return car.track.apart(car.s) ? track.locate(car.x, car.z, s) : { s: track.lap(s), d: car.d }
  }

  drive(dt: number, others: readonly Car[]): Drive {
    this.choose()
    const { car } = this, me = this.find(car) ?? car, { track, line, limits } = this.way, aim = me.s + STYLE.reach + Math.max(0, car.v) * STYLE.look, half = track.at(aim).half, room = half - CAR.halfWidth
    let want = line.offset[track.index(aim)], limit = limits[track.index(me.s)] * this.pace, shift = 0
    // Worth getting dirty for, if it isn't far out of the way.
    if (car.charge < 0.7) for (const p of track.puddles) if (p.kind === 'mud' && Math.abs(track.gap(aim, p.s)) < p.length / 2 + 5 && Math.abs(p.d - want) < 1.5 + this.nerve * 2.5) want += clamp(p.d - want, -2.6, 2.6)
    want = clamp(want, -half, half)
    const near = others.flatMap(o => { const at = o === car ? undefined : this.find(o); return at ? [{ v: o.v, d: at.d, gap: track.gap(me.s, at.s) }] : [] })
    // Pull out to pass a slower car ahead, or sit behind it if there's no room.
    for (const o of near) {
      if (o.gap <= 0 || o.gap > 11 + Math.max(0, car.v - o.v) * 1.4 || o.v > car.v + 2) continue
      if (Math.abs(o.d - (want + shift)) < WIDE + 0.35) {
        const side = o.d > 1 ? -1 : o.d < -1 ? 1 : me.d >= o.d ? 1 : -1
        shift = clamp(o.d + side * (WIDE + 0.6), -room, room) - want
      }
      if (o.gap < LONG + 1.6 && Math.abs(o.d - me.d) < WIDE - 0.3) limit = Math.min(limit, Math.max(4, o.v * (0.96 + this.nerve * 0.05)))
    }
    this.aside += clamp(shift - this.aside, -8 * dt, 8 * dt)
    let target = clamp(want + this.aside, -half, half)
    // Leave room for a car alongside: a polite driver a lot, and a rude one a coat of paint.
    const space = WIDE + 0.55 - this.nerve * 0.5
    for (const o of near) if (Math.abs(o.gap) < LONG + 0.4) target = o.d > me.d ? Math.min(target, o.d - space) : Math.max(target, o.d + space)
    target = clamp(target, -half, half)

    const p = track.beside(aim, target), slip = wrap(car.yaw - car.way)
    const turn = wrap(Math.atan2(p.x - car.x, p.z - car.z) - car.yaw + slip * 0.5) // steer for where the car is going, as well as where it points
    const over = car.v - limit
    let slowest = 90
    for (let d = 0; d < 18 + car.v * 0.9; d += 4) slowest = Math.min(slowest, limits[track.index(me.s + d)])
    const boost = slowest > car.v + 4 && over < -2 && Math.abs(turn) < 0.12 && car.v > 14 && car.on !== 'mud' && (car.boosting ? car.charge > 0 : car.charge > 0.75 - this.nerve * 0.45) ? 1 : 0
    return { steer: clamp(-turn * STYLE.gain, -1, 1), throttle: over < 0 ? clamp(0.35 - over * 0.5, 0, 1) : 0, brake: over > 1.2 ? clamp(over * 0.22, 0.15, 1) : 0, boost, handbrake: 0 }
  }
}
