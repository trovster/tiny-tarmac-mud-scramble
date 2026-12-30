import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { modules } from './harness.mjs'
const { server, result: [{ TRACKS }, { Track, VERGE, START }, { Car, CARS, CAR, GROUND }, { Race, MANNERS, RIVALS, starsFor, ordinal }, Storage] } = await modules(['game/Tracks', 'game/Track', 'game/Car', 'game/Race', 'game/Storage'])
after(() => server.close())
const DT = 1 / 120, tracks = TRACKS.map(def => new Track(def)), roads = tracks.flatMap(t => [t, t.other]), GO = { steer: 0, throttle: 1, brake: 0, boost: 0, handbrake: 0 }
const store = new Map()
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
beforeEach(() => store.clear())

const label = t => t.def.name + (t.joker ? ' joker' : '')
test('both ways round join up, with room for the barrier inside every corner', () => {
  for (const t of roads) {
    t.points.forEach((p, i) => {
      const q = t.points[(i + 1) % t.points.length], gap = Math.hypot(q.x - p.x, q.z - p.z)
      assert.ok(Math.abs(gap - t.step) < 0.02, `${label(t)}: ${gap} m between points at ${(i * t.step).toFixed(0)} m`)
    })
    for (const b of t.bends) assert.ok(b.radius > t.edge((b.from + b.to) / 2) + 1, `${label(t)}: corner at ${b.from.toFixed(0)} m is too tight`)
    assert.equal(t.at(0).curve, 0); assert.equal(t.at(-32).curve, 0, `${label(t)}: the grid is on a corner`)
  }
})
test('no two parts of a track overlap, and the joker only touches the main road where it leaves and joins', () => {
  for (const t of roads) for (let i = 0; i < t.points.length; i += 3) for (let j = 0; j < i; j += 3) {
    const a = i * t.step, b = j * t.step
    if (Math.abs(t.gap(a, b)) < 60) continue
    const gap = Math.hypot(t.points[i].x - t.points[j].x, t.points[i].z - t.points[j].z)
    assert.ok(gap > t.edge(a) + t.edge(b) + 4, `${label(t)}: ${a.toFixed(0)} m and ${b.toFixed(0)} m are ${gap.toFixed(0)} m apart`)
  }
  for (const { other: t } of tracks) for (let s = t.fork.open; s <= t.fork.close; s += 2) {
    const p = t.at(s)
    assert.ok(t.other.distance(p.x, p.z) > p.half + t.def.half + VERGE * 2 - 0.01, `${label(t)}: no room for a barrier at ${s.toFixed(0)} m`)
  }
})
test('a place on the road is found again', () => {
  for (const t of roads) for (let s = 0; s < t.length; s += 13) for (const d of [-t.def.half, 0, t.def.half]) {
    const p = t.beside(s, d), at = t.locate(p.x, p.z, s + 4)
    assert.ok(Math.abs(t.gap(at.s, s)) < 0.4 && Math.abs(at.d - d) < 0.1, `${label(t)} ${s} ${d}: ${at.s} ${at.d}`)
  }
})
test('the joker is a longer way round, and counts as the same lap', () => {
  for (const { other: t, length, def } of tracks) {
    assert.ok(t.length > length + 25 && t.length < length + 80, `${def.name}: ${(t.length - length).toFixed(0)} m longer`)
    let last = -1
    for (let s = 0; s < t.length; s += 1) { const p = t.progress(s); assert.ok(p > last && p <= length, `${def.name} ${s}: ${p} after ${last}`); last = p }
    assert.equal(t.other.progress(50), 50)
  }
})
test('every track mixes tarmac, dirt and mud', () => {
  for (const t of tracks) {
    const kinds = new Set(t.points.map((_, i) => t.ground(i * t.step)))
    assert.ok(kinds.has('tarmac') && kinds.has('dirt') && t.puddles.some(p => p.kind === 'mud'), t.def.name)
    for (const p of [...t.puddles, ...t.other.puddles]) assert.ok(p.kind === 'water' || Math.abs(p.d) + p.width / 2 < t.def.half + VERGE, `${t.def.name}: mud through the barrier`)
  }
})
test('all six start side by side', () => {
  for (const t of tracks) {
    const { racers } = new Race(t, { manners: 0 }), places = racers.map(r => r.car.d).sort((a, b) => a - b)
    assert.equal(new Set(racers.map(r => r.car.s.toFixed(2))).size, 1)
    assert.ok(places.every((d, i) => Math.abs(d) + CAR.halfWidth <= START && (!i || d - places[i - 1] > CAR.halfWidth * 2 + 0.3)), places.join())
  }
})
test('steering right goes right', () => {
  const c = new Car(tracks[0], CARS[0]); c.reset(-30, 0)
  for (let i = 0; i < 90; i++) c.step(DT, { ...GO, steer: 1 })
  assert.ok(c.d > 0.5)
})
test('no car gets past the barriers, whatever it does', () => {
  let seed = 7
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (const t of tracks) for (const def of CARS) {
    const c = new Car(t, def); c.reset(0, 0); c.charge = 1
    let drive = GO
    for (let i = 0; i < 120 * 60; i++) {
      if (i % 40 === 0) drive = { steer: Math.round(rand() * 2 - 1), throttle: rand() > 0.1 ? 1 : 0, brake: rand() > 0.85 ? 1 : 0, boost: rand() > 0.6 ? 1 : 0, handbrake: rand() > 0.8 ? 1 : 0 }
      if (i % 900 === 0) c.charge = 1
      c.step(DT, drive)
      assert.ok(Number.isFinite(c.x + c.z + c.v + c.yaw) && c.track.distance(c.x, c.z) < c.half + VERGE + 0.05 && [t, t.other].includes(c.track), `${label(c.track)} ${def.name} at ${c.s}`)
      assert.ok(c.v < CAR.top * 1.3)
    }
  }
})
test('the handbrake swings the tail out, and it comes back', () => {
  const swing = handbrake => { const c = new Car(tracks[0], CARS[0]); c.reset(-60, 0); c.v = 26; for (let i = 0; i < 60; i++) c.step(DT, { ...GO, steer: 1, handbrake }); return c }
  const out = c => Math.abs(Math.atan2(Math.sin(c.yaw - c.way), Math.cos(c.yaw - c.way))), plain = swing(0), skid = swing(1)
  assert.ok(out(skid) > 0.4 && out(skid) > out(plain) * 2, `${out(skid)} against ${out(plain)}`)
  assert.ok(skid.slide > 0.4 && skid.v < plain.v && skid.v > 12)
  for (let i = 0; i < 45; i++) skid.step(DT, GO)
  assert.ok(out(skid) < 0.05)
})
test('no rival has your colour or your number', () => {
  for (const { colour, number } of RIVALS) {
    const [me, ...rest] = new Race(tracks[0], { manners: 0, colour, number }).racers
    assert.ok(me.colour === colour && me.number === number && rest.every(r => r.colour !== colour && r.number !== number))
  }
})
/** A car dropped somewhere at 25 m/s, one step later. */
const drop = (t, s, d, def = CARS[0]) => { const c = new Car(t, def); c.reset(s, d); c.v = 25; c.step(DT, GO); return c }
test('mud fills the boost, slows the car and sticks to it, and water washes it off', () => {
  const t = tracks[3], mud = t.puddles.find(p => p.kind === 'mud'), water = t.puddles.find(p => p.kind === 'water')
  const muddy = drop(t, mud.s, mud.d), road = drop(t, 20, 0)
  assert.ok(muddy.on === 'mud' && muddy.charge > 0 && muddy.mud > 0 && muddy.v < road.v)
  assert.ok(road.on === 'tarmac' && !road.charge && !road.mud)
  const wet = new Car(t, CARS[0]); wet.reset(water.s, water.d); wet.v = 25; wet.mud = 1; wet.step(DT, GO)
  assert.ok(wet.on === 'water' && wet.mud < 1 && !wet.charge)
})
test('kerbs only rattle, and the verge only slows you down', () => {
  const t = tracks[0], b = t.bends[0], kerb = drop(t, (b.from + b.to) / 2, b.side * t.def.half), verge = drop(t, 100, t.at(100).half)
  assert.ok(kerb.kerb === b.side && !kerb.charge && !kerb.off)
  assert.ok(verge.off || verge.kerb)
})
test('tarmac grips best, and each car has its own favourite', () => {
  for (const def of CARS) { const c = new Car(tracks[0], def); assert.ok(c.hold('tarmac') > c.hold('dirt') && c.hold('dirt') > c.hold('mud'), def.name) }
  const best = key => CARS.reduce((a, b) => b[key] > a[key] ? b : a).name
  assert.deepEqual(['top', 'accel', 'corner', 'loose'].map(best), ['Badger', 'Ferret', 'Ferret', 'Truffle'])
  assert.ok(GROUND.water.top < GROUND.mud.top && GROUND.mud.top < GROUND.dirt.top)
})
test('the joker has to be taken once, or you are last', () => {
  const race = new Race(tracks[0], { manners: 0, auto: true })
  while (!race.racers.every(r => r.finish)) race.step(DT)
  const { player } = race, last = race.order.at(-1)
  assert.ok(player.joker > 0 && player !== last)
  player.joker = 0; player.finish = 1
  assert.equal(race.place, 6)
})
test('driving the joker counts on that lap, and the reminder is only on the last', () => {
  const race = new Race(tracks[1], { manners: 0, auto: true }), seen = []
  while (!race.player.finish) { const { joker, laps } = race.player; assert.equal(race.due, !joker && laps.length === race.laps - 1); race.step(DT); if (race.player.joker && !joker) seen.push(race.lap) }
  assert.deepEqual(seen, [race.player.joker])
})
test('boost is faster, and runs out', () => {
  const t = tracks[3], run = charge => { const c = new Car(t, CARS[0]); c.reset(-40, 0); c.v = 30; c.charge = charge; for (let i = 0; i < 150; i++) c.step(DT, { ...GO, boost: 1 }); return c }
  assert.ok(run(1).v > run(0).v + 4)
  assert.ok(run(0.2).charge === 0)
})
test('driving backwards over the line is not a lap', () => {
  const race = new Race(tracks[0], { manners: 0 }); race.racers.length = 1; race.countdown = 0
  for (let i = 0; i < 120 * 20; i++) { const r = Math.floor(i / 300) % 2; race.step(DT, { steer: 0, throttle: r ? 0 : 0.6, brake: r ? 1 : 0, boost: 0, handbrake: 0 }) }
  assert.equal(race.player.laps.length, 0)
})
test('everyone finishes every race, and ruder is faster', () => {
  for (const t of tracks) {
    let last = Infinity
    for (const manners of MANNERS.keys()) {
      const race = new Race(t, { manners, auto: true })
      let stuck = 0
      const recover = race.recover.bind(race); race.recover = r => { stuck++; recover(r) }
      while (!race.racers.every(r => r.finish) && race.time < 300) race.step(DT)
      assert.ok(race.racers.every(r => r.finish && r.laps.length === t.def.laps && r.joker), `${t.def.name} ${manners}: jokers ${race.racers.map(r => r.joker)}`)
      assert.ok(stuck < 3, `${t.def.name} ${manners}: stuck ${stuck} times`)
      const best = Math.min(...race.racers.slice(1).map(r => r.finish))
      assert.ok(best < last, `${t.def.name}: ${manners} isn't faster`); last = best
    }
    for (const car of CARS) { // the same driver in the player's car, on an empty road, beats the fastest rude rival
      const race = new Race(t, { manners: 2, car, auto: true }); race.racers.length = 1
      while (!race.player.finish) race.step(DT)
      assert.ok(race.player.finish < last * 0.99, `${t.def.name} in ${car.name}: ${race.player.finish} against ${last}`)
    }
  }
})
test('the same race runs the same way every time', () => {
  const run = () => { const race = new Race(tracks[1], { manners: 1, auto: true }); for (let i = 0; i < 4000; i++) race.step(DT); return race.racers.map(r => r.distance) }
  assert.deepEqual(run(), run())
})
test('a harder win counts for the easier stars', () => {
  assert.deepEqual(starsFor(1, 0), [true, false, false]); assert.deepEqual(starsFor(1, 2), [true, true, true]); assert.deepEqual(starsFor(2, 2), [false, false, false])
  assert.deepEqual([1, 2, 3, 4, 6].map(ordinal), ['1st', '2nd', '3rd', '4th', '6th'])
})
test('a podium opens the next track, bests are kept, and bad data starts fresh', () => {
  const ids = TRACKS.map(t => t.id), { saveRace, unlocked, loadBest } = Storage
  assert.ok(unlocked(ids, 0) && !unlocked(ids, 1))
  saveRace(ids[0], [false, false, false], 4, 90, 28); assert.ok(!unlocked(ids, 1))
  saveRace(ids[0], [true, false, false], 1, 80, 25); assert.ok(unlocked(ids, 1) && !unlocked(ids, 2))
  assert.ok(saveRace(ids[0], [false, false, false], 5, 99, 24).record)
  assert.deepEqual(loadBest(ids[0]), { stars: [true, false, false], place: 1, time: 80, lap: 24 })
  for (const bad of ['{', '{"stars":3}', '[]', '7']) { store.set('tt-mud:track:' + ids[0], bad); assert.equal(loadBest(ids[0]), null) }
})
