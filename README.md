![Tiny Tarmac: Mud Scramble. Six little rallycross cars sliding round a dirt corner in a cloud of dust, with a lime green one covered in mud.](public/assets/img/og-image.jpg)

# Tiny Tarmac: Mud Scramble

> **Six into one corner won’t go.**

[![Play Tiny Tarmac: Mud Scramble](play-the-game.svg)](https://tiny-tarmac-mud-scramble.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/tiny-tarmac/mud-scramble/)

Rallycross: short heats, half on tarmac and half on dirt, with all six cars side by side at the start and one corner between them. Mud slows you down and fills your boost, so the clean way round is not the quick one. Once a race, everybody has to take the long way home.

One of the Tiny Tarmac **Flat Out** games, after [Kerb Appeal](https://games.trovster.com/tiny-tarmac/kerb-appeal/): racing games, set in the same small world as [Tiny Tarmac](https://games.trovster.com/tiny-tarmac/), with no parcels.

## How to play

Finish in the top three to open the next track. **Mud fills the boost gauge**, and holding Boost empties it. Mud also sticks to the car, which leaves muddy tracks on its way out, and water washes it off. Dirt is slippery: turn in early, and let the tail come round.

**Take the joker lap once.** It's a longer way round, on the side with the yellow board, and any lap will do. Miss it, and you're last, wherever you finished.

Choose a track and your rivals, then a car. Each has its own colour and its own number, from 00 to 99. Drag the turntable to turn the car round yourself.

| Track | | Laps |
| --- | --- | --- |
| 1. Bottom Field | A wide loop round a farm, in the morning | 4 |
| 2. Spoil Heap | Up and round the quarry, at midday | 4 |
| 3. Pine End | Through the forest, at sunset | 4 |
| 4. Old Airfield | Long straights and big puddles, under grey skies | 3 |
| 5. Boggy Bottom | A marsh, in the rain | 3 |
| 6. Saturday Night | The stadium, under the lights | 3 |

Each track has three stars, for winning against three kinds of rival. A harder win earns the easier stars as well.

| Rivals | |
| --- | --- |
| **Polite** | Slower, and they wait for you if you fall behind |
| **Pushy** | Quicker, and they'll use a gap |
| **Rude** | Nearly as quick as you, and they'll make a gap |

| Car | |
| --- | --- |
| **Nettle** | A hatchback that's good at everything |
| **Truffle** | Small and round, with the most grip on dirt and mud |
| **Badger** | The fastest, and the worst in corners |
| **Ferret** | A buggy that gets away quickly, but has a lower top speed |

| | Keyboard | Touch |
| --- | --- | --- |
| Steer | ← → or A D | Left thumb |
| Drive | ↑ or W | Drive |
| Brake and reverse | ↓ or S | Brake |
| Handbrake | Space | Skid |
| Boost | B | Boost |
| Back to the middle of the road | R | ↻ |
| Pause / mute | P or Escape / M | Buttons |

It runs offline once it has loaded, and can be added to a phone's home screen.

## Development

```bash
npm install
npm run dev          # http://localhost:5173/
npm test             # the tracks, the driving, the rivals, the rules, and the brand files
npm run build
npm run artwork      # icons, logo, artwork, social card and launch images: see docs/artwork.md
node tests/play.mjs  # the computer races every track at every difficulty, and prints the times
```

`?track=5` starts a race straight away, with `&manners=3` to choose the rivals, and `?unlock` opens every track.

`src/game/Tracks.ts` has the tracks: a list of corners, each with a radius, then where the dirt, the mud and the joker are. `Track.ts` turns those into two roads, the main one and a second whole lap with the joker in it, and finds the quickest line round each. `Car.ts` is the driving, `Driver.ts` the rivals and `Race.ts` the rules, at a fixed 120 steps a second. None of those draw anything. `src/venue/Venue.ts` builds the place round whichever track it is given, a few milliseconds at a time so that the menus stay smooth, and `scenery.ts` fills in the farm, quarry, forest, airfield, marsh or stadium. `src/cars.ts` makes the cars and the mud on them, and `Showroom.ts` draws the garage. Three.js, TypeScript and Vite; every model and sound is made in code.
