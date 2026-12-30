import { PerspectiveCamera, Vector3 } from 'three'
import type { Car } from './Car'
import { CAR } from './Car'
import { wrap } from './Track'

const TILT = 35 * Math.PI / 180, FOV = 40, LOW = 33, HIGH = 43
const VIEW = 2 * Math.tan(FOV / 2 * Math.PI / 180) // metres seen from top to bottom, per metre away
const NARROWEST = 25 // always show at least this many metres across, so portrait pulls back

/** Behind and above the car, turning as the car turns. */
export class Chase {
  readonly camera = new PerspectiveCamera(FOV, 1, 6, 320)
  readonly focus = new Vector3()
  /** How far away the edge of the picture is (m), for fitting shadows. */
  reach = 40
  /** Share of the picture's width and height to move the car right and down by, for the title screen. */
  aside = 0; lower = 0
  private yaw = 0
  private away = LOW
  private lead = 0
  private jolt = 0
  /** 1 on the grid, falling to 0 as the car leaves it, once a race. */
  private grid = 0
  private aspect = 1
  resize(width: number, height: number) { this.aspect = width / height; this.camera.aspect = this.aspect; this.camera.updateProjectionMatrix() }
  shake(amount: number) { this.jolt = Math.min(1, Math.max(this.jolt, amount)) }
  update(c: Car, dt: number, snap = false) {
    const pace = Math.min(1.15, Math.max(0, c.v) / CAR.top), ease = (rate: number) => snap ? 1 : 1 - Math.exp(-rate * dt)
    this.yaw = wrap(this.yaw + wrap(c.way + wrap(c.yaw - c.way) * 0.4 - this.yaw) * ease(4.2)) // mostly where it's going, so a skid doesn't swing the picture
    this.away += (Math.max(LOW + (HIGH - LOW) * pace, NARROWEST / (VIEW * this.aspect)) - this.away) * ease(1.6)
    this.lead += (4 + Math.max(0, c.v) * 0.16 - this.lead) * ease(2.2)
    const deep = this.away * VIEW, wide = deep * this.aspect, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw)
    this.reach = Math.hypot(deep * 1.25, wide) / 2 + 8
    const lead = this.lead - deep * this.lower, side = wide * this.aside
    // A tall picture starts on the middle of the road, to fit all six cars in, and moves over to its own once they're off.
    const gone = c.track.gap(-8, c.s)
    this.grid = Math.min(snap ? 1 : this.grid, gone < 0 ? 0 : Math.max(0, 1 - Math.max(0, gone - 8) / 60))
    const over = this.aspect < 1 && !this.lower ? -c.d * 0.85 * this.grid : 0
    this.focus.set(c.x + sin * lead + cos * (side - over), 0, c.z + cos * lead - sin * (side - over))
    this.jolt *= Math.exp(-5 * dt)
    const t = performance.now() / 1000, sx = Math.sin(t * 61) * this.jolt * 0.5, sz = Math.cos(t * 47) * this.jolt * 0.5
    const back = Math.sin(TILT) * this.away
    this.camera.position.set(this.focus.x - sin * back + sx, Math.cos(TILT) * this.away, this.focus.z - cos * back + sz)
    this.camera.lookAt(this.focus.x + sx, 0, this.focus.z + sz)
  }
}
