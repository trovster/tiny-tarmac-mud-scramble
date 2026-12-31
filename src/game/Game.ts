import { Color, MeshBasicMaterial, OrthographicCamera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'
import { Venue } from '../venue/Venue'
import { LAND } from '../venue/scenery'
import { Haptics } from '../Haptics'
import { CarModel, vehicleMood } from '../cars'
import { open, UI } from '../ui/UI'
import { Chase } from './Camera'
import { CARS } from './Car'
import { headlights, MudTracks, Puffs, Rain, SkidMarks } from './Effects'
import { Input } from './Input'
import { Light } from './Mood'
import { Race, starsFor } from './Race'
import { Sound } from './Sound'
import { Showroom } from './Showroom'
import { loadBest, loadMuted, PODIUM, saveMuted, saveRace } from './Storage'
import { finish, Track } from './Track'
import { TRACKS } from './Tracks'

const STEP = 1 / 120, WARM = new Color(0xf3e4c8)
const ROUTES = TRACKS.map(def => new Track(def))
/** Vibration, in milliseconds on, off, on… */
const FEEL = { kerb: [18, 34], boost: [30, 12], knock: [60], crash: [160, 40, 90], go: [70] }
type Mode = 'title' | 'garage' | 'playing' | 'paused' | 'results'

export class Game {
  readonly renderer: WebGLRenderer
  readonly input = new Input()
  readonly ui: UI
  readonly view = new Chase()
  race!: Race
  mode: Mode = 'title'
  private scene = new Scene()
  private light: Light
  private venue?: Venue
  /** The next venue, going up a few milliseconds at a time so that nothing stutters. */
  private site?: { track: Track; work: Generator<void, Venue>; venue?: Venue }
  private showroom?: Showroom
  private cars: CarModel[] = []
  private beams = headlights(6)
  private skids = new SkidMarks()
  /** Only yours, so you can see where you've been. */
  private tracks = new MudTracks()
  private puffs = new Puffs()
  private rain = new Rain()
  private haptics: Haptics
  private sound?: Sound
  private muted = loadMuted()
  private accumulator = 0
  private last = 0
  private time = 0
  private ending = 0
  private home = 0
  private lamps = -1
  private lap = 1
  private full = false
  private wrong = 0
  private jokered = false; private missed = false
  /** What each car was on last time: a splash is only a splash once. */
  private on: string[] = []
  private told = new Set<string>()
  private ratio = Math.min(devicePixelRatio, 2)
  private slow = 0
  private controller = new AbortController()
  private canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, parent: HTMLElement) {
    this.canvas = canvas
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.light = new Light(this.scene, this.renderer)
    this.scene.add(this.beams, this.tracks.mesh, this.skids.mesh, this.puffs.mesh, this.rain.mesh)
    this.ui = new UI(parent, this.input, {
      start: () => this.start(), next: () => { this.ui.advance(); this.start() }, resume: () => this.pause(), restart: () => this.start(), menu: () => this.title(),
      pause: () => this.pause(), mute: () => this.mute(), garage: () => this.garage(), turn: by => { this.showroom!.angle += by },
      choose: what => { this.sound?.play('tap'); if (what === 'track') this.plan(ROUTES[this.ui.choice.track]); else if (this.mode === 'garage') this.dress() },
    })
    this.ui.muted(this.muted)
    this.haptics = new Haptics(...this.ui.thumbs)
    const { signal } = this.controller, sizer = new ResizeObserver(() => this.resize())
    sizer.observe(canvas); signal.addEventListener('abort', () => sizer.disconnect())
    addEventListener('blur', () => { if (this.mode === 'playing') this.pause() }, { signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'playing') this.pause() }, { signal })
    // Sound needs a tap or key press first, which ?track= skips.
    const wake = () => { if (this.mode === 'playing') this.wake() }
    addEventListener('pointerdown', wake, { signal }); addEventListener('keydown', wake, { signal })
    this.title()
    this.resize()
    this.renderer.setAnimationLoop(() => this.frame())
  }
  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight
    if (!w || !h) return
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false)
    this.view.resize(w, h); this.frameUp()
    this.view.update(this.race.player.car, 0, true)
    if (this.mode === 'garage') this.show(0); else this.draw()
  }
  /** On the title screen the car goes where the menu isn't. */
  private frameUp() {
    const wide = this.canvas.clientWidth > this.canvas.clientHeight, title = this.mode === 'title'
    this.view.aside = title && wide ? 0.22 : 0; this.view.lower = title && !wide ? 0.02 : 0
  }
  private wake() { try { this.sound ??= new Sound(this.muted); this.sound.setActive(true) } catch { /* sound is optional */ } }

  /** Starts on a track's venue, unless it's the one that is already here. */
  private plan(track: Track) {
    if (this.site?.track === track) return
    this.site?.venue?.dispose()
    this.site = this.venue?.track === track ? undefined : { track, work: this.raise(track) }
  }
  /** Builds a venue, then sends it to the graphics card a piece at a time by drawing each on one unseen dot. */
  private *raise(track: Track): Generator<void, Venue> {
    const venue = yield* Venue.build(track), dot = new WebGLRenderTarget(1, 1), scene = new Scene(), all = new OrthographicCamera(-2e3, 2e3, 2e3, -2e3, -2e3, 2e3)
    scene.overrideMaterial = new MeshBasicMaterial()
    for (const piece of venue.root.children) {
      scene.children = [piece] // borrowed, not moved
      this.renderer.setRenderTarget(dot); this.renderer.render(scene, all); this.renderer.setRenderTarget(null)
      yield
    }
    dot.dispose(); scene.overrideMaterial.dispose()
    return venue
  }
  /** Carries on building for a few milliseconds. */
  private build(ms: number) {
    const { site } = this, end = performance.now() + ms
    while (site && !site.venue && performance.now() < end) { const r = site.work.next(); if (r.done) site.venue = r.value }
  }
  private load(race: Race) {
    this.race = race
    const { def } = race.track
    this.plan(race.track)
    if (this.site) {
      this.venue?.root.removeFromParent(); this.venue?.dispose()
      this.venue = this.site.venue ?? finish(this.site.work); this.site = undefined
      this.scene.add(this.venue.root)
      const m = this.light.set(def.light)
      this.venue.mood(def.place === 'forest' ? 0x86a05c : m.leaves, m.glow)
      this.beams.visible = m.glow > 0.4; this.beams.material.opacity = m.glow ** 2 * 0.3; this.rain.mesh.visible = def.light === 'rain'
    }
    vehicleMood(this.light.current.glow)
    this.cars.forEach(c => { c.root.removeFromParent(); c.dispose() })
    this.cars = race.racers.map(r => new CarModel(r.car.def, r.colour, r.number))
    this.scene.add(...this.cars.map(c => c.root))
    this.skids.clear(); this.tracks.clear(); this.ui.load(race)
    this.accumulator = 0; this.ending = 0; this.lamps = -1; this.lap = 1; this.full = false; this.wrong = 0; this.jokered = this.missed = false; this.on = []; this.last = performance.now()
    this.input.clear()
  }
  private get mine() { const { car } = this.ui.choice; return { car: CARS[car], colour: this.ui.colours[car], number: this.ui.numbers[car] } }
  /** The computer races itself behind the title. */
  private demo() {
    this.load(new Race(ROUTES[this.ui.choice.track], { ...this.mine, manners: 1, auto: true, laps: 999 }))
    for (let t = 0; t < 8; t += STEP) this.race.step(STEP) // start in the thick of it
    this.frameUp(); this.view.update(this.race.player.car, 0, true)
  }
  title() { this.mode = 'title'; this.haptics.stop(); this.sound?.setActive(false); this.ui.lights(-1); this.ui.title(); this.demo() }
  garage() { this.mode = 'garage'; this.wake(); this.sound?.setActive(false); this.sound?.play('tap'); this.showroom ??= new Showroom(); this.dress(); this.ui.garage(); this.last = performance.now() }
  /** Makes the garage while the title is up. */
  private prepare() { this.showroom = new Showroom(); this.dress(); vehicleMood(this.light.current.glow); void this.showroom.warm(this.renderer) }
  private dress() { this.showroom!.dress(this.ui.colours, this.ui.numbers) }
  private show(dt: number) { this.showroom!.render(this.renderer, this.canvas, this.ui.stage, this.ui.windows, this.ui.choice.car, this.ui.spinning ? dt : 0) }
  start() {
    const { track, manners } = this.ui.choice
    this.mode = 'playing'; this.wake(); this.sound?.play('tap')
    this.load(new Race(ROUTES[track], { ...this.mine, manners }))
    this.ui.toast(''); this.ui.play(); this.ui.update(this.race)
    this.frameUp(); this.view.update(this.race.player.car, 0, true)
  }
  pause() {
    if (this.mode === 'playing') { this.mode = 'paused'; this.ui.pause(); this.sound?.setActive(false); this.haptics.stop() }
    else if (this.mode === 'paused') { this.mode = 'playing'; this.ui.play(); this.sound?.setActive(true); this.last = performance.now() }
    this.input.clear()
  }
  private mute() { this.muted = !this.muted; saveMuted(this.muted); this.sound?.setMuted(this.muted); this.ui.muted(this.muted) }
  /** Says something once, the first time it matters. */
  private tip(id: string, text: string) { if (this.told.has(id)) return; this.told.add(id); this.ui.toast(text) }

  private finish() {
    const { race } = this, { place, player, manners } = race, id = race.track.def.id, before = (loadBest(id)?.place ?? 9) <= PODIUM || open(this.ui.choice.track + 1)
    const { best, record } = saveRace(id, starsFor(place, manners), place, player.finish, race.bestLap)
    this.mode = 'results'; this.haptics.stop(); this.sound?.setActive(false); this.input.clear()
    if (place <= PODIUM && ROUTES[this.ui.choice.track + 1]) this.plan(ROUTES[this.ui.choice.track + 1]) // most likely what's next
    this.ui.results(race, best.stars, record, !before && place <= PODIUM && this.ui.choice.track < TRACKS.length - 1, i => this.sound?.play('star', i))
  }

  private frame() {
    const now = performance.now(), raw = (now - this.last) / 1000, dt = Math.min(0.1, raw)
    this.last = now
    if (this.input.consume('mute')) this.mute()
    if (this.input.consume('pause')) { if (this.mode === 'garage') this.title(); else if (this.mode === 'playing' || this.mode === 'paused') this.pause() }
    if (this.mode === 'paused' || document.hidden) return
    if (this.mode !== 'playing') this.build(6)
    if (this.mode === 'garage') { this.show(dt); return }
    if (!this.showroom && this.mode === 'title' && this.time > 0.6) this.prepare()
    if (this.mode === 'title' && this.site?.venue) { this.demo(); if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.canvas.animate({ opacity: [0.3, 1] }, 260) }
    const { race } = this, { player } = race, { car } = player
    if (this.input.consume('reset') && this.mode === 'playing' && !race.countdown && !player.finish) { race.recover(); this.view.update(car, 0, true) }
    this.time += dt; this.accumulator += dt
    while (this.accumulator >= STEP) { this.input.update(STEP); race.step(STEP, this.input); this.accumulator -= STEP }

    race.racers.forEach((r, i) => {
      this.cars[i].update(r.car, dt, this.time); this.skids.update(r.car, i); if (!i) this.tracks.update(r.car, dt); this.knocks(r.car, !i && this.mode === 'playing'); this.smoke(r.car, i, dt)
    })
    if (this.beams.visible) this.beams.place(race.racers.map(r => r.car))
    this.puffs.update(dt)
    this.view.update(car, dt)
    this.venue!.update(this.time); this.rain.update(dt, this.view.focus.x, this.view.focus.z)
    if (this.mode === 'playing') {
      this.announce(dt)
      this.sound?.update(car); this.ui.update(race)
      this.haptics.loop(car.boosting ? FEEL.boost : car.kerb && car.v > 6 ? FEEL.kerb : undefined)
      if (player.finish && (this.ending += dt) > 2.2) this.finish()
    }
    if (this.mode === 'results' && this.home !== (this.home = race.racers.filter(r => r.finish).length)) this.ui.order(race)
    this.draw()
    this.adapt(raw)
  }
  /** The start lights, laps, the finish, and a word of advice. */
  private announce(dt: number) {
    const { race } = this, { player } = race, { car } = player
    const lamps = race.countdown > 0 ? Math.max(0, Math.min(3, Math.ceil(3 - race.countdown / 0.9))) : -1 // a light every 0.9 s, and go on the next beat
    if (lamps !== this.lamps) {
      if (lamps > 0) this.sound?.play('light')
      if (lamps < 0) { this.sound?.play('go'); this.haptics.play(FEEL.go); this.ui.toast('Go!') }
      this.lamps = lamps; this.ui.lights(lamps)
    }
    if (race.countdown) return
    if (player.laps.length + 1 > this.lap) {
      this.lap = player.laps.length + 1
      if (player.finish) { this.ui.toast(!player.joker ? 'No joker, no result' : ['Nobody saw that coming', 'You won!', 'Second. Hmm', 'Third! Podium!'][race.place] ?? 'Over the line'); this.sound?.play('finish'); this.puffs.burst(car.x, 2, car.z, [0xffbe3d, 0xfff6e4, 0xa8dc5a, 0x37b78c], 40, 0.3, 12) }
      else { this.sound?.play('lap'); this.ui.toast(race.due ? 'Last lap: take the joker!' : this.lap === race.laps ? 'Last lap!' : `Lap ${this.lap}`, race.due) }
    }
    // The joker: where it is, that it's done, or that it's gone.
    const { track } = car, away = track.fork.split - car.s
    if (!player.finish) {
      if (!player.joker && away > 0 && away < 75) this.tip('joker', `Joker on the ${race.track.other.bends[race.track.def.joker.after].side > 0 ? 'right' : 'left'}: take it once`)
      if (player.joker && !this.jokered) { this.jokered = true; this.sound?.play('lap'); this.ui.toast('Joker done!') }
      if (race.due && !this.missed && !track.joker && car.s > track.fork.open + 4 && car.s < track.fork.merge) { this.missed = true; this.ui.toast('You missed the joker!', true) }
    }
    if (race.time > 3.5) this.tip('mud', 'Get muddy: it fills the boost')
    if (car.charge >= 1 && !this.full) { this.sound?.play('full'); this.tip('boost', document.body.classList.contains('touch') ? 'Boost is full!' : 'Boost is full! Hold B') }
    this.full = car.charge >= 1
    // Facing the wrong way, and getting further.
    this.wrong = Math.abs(car.angle) > 2 && car.v > 3 ? this.wrong + dt : 0
    if (this.wrong > 0.8) { this.wrong = -3; this.ui.toast('Other way!', true) }
  }
  private knocks(c: { hit: number; x: number; z: number; yaw: number; d: number }, mine: boolean) {
    if (c.hit < 1.5) { c.hit = 0; return }
    const power = c.hit; c.hit = 0
    if (power > 3) this.puffs.burst(c.x, 0.6, c.z, [0xffe3a6, 0xffbe3d, 0xb9afa3], Math.min(12, power), 0.14, 6)
    if (!mine) return
    this.sound?.play('bump', power); this.haptics.play(power > 9 ? FEEL.crash : FEEL.knock); if (power > 3) this.view.shake(power * 0.055)
  }
  /** Whatever the wheels are throwing up. */
  private smoke(c: Race['player']['car'], n: number, dt: number) {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), pace = Math.min(1, Math.abs(c.v) / 26), { place, light } = this.race.track.def, { earth } = LAND[place], wet = light === 'rain'
    const near = Math.hypot(c.x - this.view.focus.x, c.z - this.view.focus.z) < this.view.reach
    if (this.on[n] !== c.on) { // into the wet stuff
      this.on[n] = c.on
      if (near && pace > 0.3 && (c.on === 'mud' || c.on === 'water')) {
        const water = c.on === 'water'
        this.puffs.burst(c.x + fx * 1.6, 0.3, c.z + fz * 1.6, water ? [0xd8ecf2, 0x9fc9d6, 0xffffff] : [0x4d3119, 0x6b4726, 0x3b2512], water ? 26 : 18, water ? 0.42 : 0.3, 7 * pace, 13)
        if (!n && this.mode === 'playing') this.sound?.play('splash', water ? 2 : 1)
      }
    }
    if (!near) return
    for (const side of [-0.9, 0.9]) {
      const x = c.x - fx * 1.5 - fz * side, z = c.z - fz * 1.5 + fx * side
      if (c.on === 'tarmac' && !c.off) { if (c.slide > 0.25 && Math.random() < dt * 30 * c.slide) this.puffs.add(x, 0.3, z, 0xf0ebe0, 0.3 + Math.random() * 0.45, 0.7, 0, 0.7, 0) }
      else if (c.on === 'mud' || c.on === 'water') { // clods, or spray, out of the back and the sides
        if (Math.random() < dt * 46 * pace) this.puffs.add(x, 0.3, z, c.on === 'mud' ? [0x4d3119, 0x6b4726][Math.floor(Math.random() * 2)] : 0xd8ecf2, 0.16 + Math.random() * 0.24, 0.6, -fx * 4 - fz * side * 4 + (Math.random() - 0.5) * 3, 3.5 + Math.random() * 3, -fz * 4 + fx * side * 4 + (Math.random() - 0.5) * 3, 13)
      } else if (Math.random() < dt * (wet ? 9 : 17) * (pace + c.slide)) { // dust hangs about; wet earth doesn't
        if (wet) this.puffs.add(x, 0.2, z, 0x6b4c30, 0.12 + Math.random() * 0.16, 0.5, -fx * 4, 3, -fz * 4, 12)
        else this.puffs.add(x, 0.3, z, new Color(earth).lerp(WARM, 0.08 + Math.random() * 0.22).getHex(), 0.35 + Math.random() * 0.6 * (0.5 + c.slide), 0.85, fx * c.v * 0.12, 0.8, fz * c.v * 0.12)
      }
    }
    if (c.boosting && Math.random() < dt * 40) this.puffs.add(c.x - fx * 3, 0.5, c.z - fz * 3, Math.random() < 0.5 ? 0xffb35a : 0xfff0d0, 0.28, 0.35, 0, 0.5, 0)
  }
  private draw() { this.light.follow(this.view.focus, this.view.reach); this.renderer.render(this.scene, this.view.camera) }
  /** Lowers the resolution, a step at a time, if the device can't keep up. */
  private adapt(raw: number) {
    this.slow = raw > 0.2 ? this.slow : this.slow * 0.98 + raw * 0.02
    if (this.slow > 1 / 45 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - 0.25); this.slow = 1 / 60; this.renderer.setPixelRatio(this.ratio); this.draw() }
  }
  /** For development and the artwork: draws this moment, and stops. */
  hold() { this.renderer.setAnimationLoop(null); this.last = performance.now() }
  dispose() { this.controller.abort(); this.renderer.setAnimationLoop(null); this.input.dispose(); this.sound?.dispose(); this.venue?.dispose(); this.renderer.dispose(); this.ui.root.remove() }
}
