/** A track is a closed loop of corners: [x, z, radius of the middle of the road], in metres, east and south. */
export type Corner = [x: number, z: number, radius: number]
export type Light = 'morning' | 'noon' | 'sunset' | 'grey' | 'rain' | 'night'
export type Place = 'farm' | 'quarry' | 'forest' | 'airfield' | 'marsh' | 'stadium'
/** What the tyres are on. */
export type Ground = 'tarmac' | 'dirt' | 'mud' | 'water'
/** From and to, as a share of the lap (or of the joker, for the joker's). The rest is tarmac. */
export type Stretch = [from: number, to: number]
/** A patch of mud or water: how far round, as a share of the lap; metres right of the middle; and its length and width (m). */
export type Patch = [kind: 'mud' | 'water', at: number, right: number, length: number, width: number]
export interface TrackDef {
  id: string; name: string
  place: Place
  light: Light
  laps: number
  /** From the middle of the road to its edge (m). The start is wider, so that everybody fits on the front row. */
  half: number
  /** Tyre grip, 1 = dry. */
  grip: number
  /** The start line, from the first corner along the first straight (m). */
  start: number
  corners: Corner[]
  dirt: Stretch[]
  patches: Patch[]
  /** The long way round: it leaves after corner `after` of the list above, and is back by corner `until`. Its first and last corners are on the main road. */
  joker: { after: number; until: number; corners: Corner[]; dirt: Stretch[]; patches: Patch[] }
}

export const TRACKS: TrackDef[] = [
  {
    id: 'bottom-field', name: 'Bottom Field', place: 'farm', light: 'morning', laps: 4, half: 7, grip: 1, start: 88,
    corners: [[-100, 56, 22], [84, 56, 22], [84, -12, 20], [34, -56, 24], [-100, -56, 24]],
    dirt: [[0.27, 0.62], [0.8, 0.9]], patches: [['mud', 0.335, 3, 16, 5], ['mud', 0.5, -3.4, 18, 5], ['mud', 0.85, 3.2, 15, 5]],
    joker: { after: 3, until: 4, corners: [[8, -56, 15], [-8, -88, 14], [-44, -88, 14], [-58, -56, 13]], dirt: [[0, 1]], patches: [['mud', 0.5, 0, 22, 7]] },
  },
  {
    id: 'spoil-heap', name: 'Spoil Heap', place: 'quarry', light: 'noon', laps: 4, half: 6.8, grip: 1, start: 88,
    corners: [[110, -62, 20], [-70, -62, 18], [-70, -18, 16], [-120, 10, 16], [-120, 64, 18], [-30, 64, 18], [-2, 20, 16], [48, 20, 16], [72, 64, 16], [110, 64, 16]],
    dirt: [[0.18, 0.44], [0.55, 0.8]], patches: [['mud', 0.27, -3, 14, 5], ['mud', 0.4, 3, 16, 5], ['mud', 0.62, 3, 16, 5], ['water', 0.73, -2.8, 9, 5]],
    joker: { after: 9, until: 10, corners: [[110, 34, 14], [142, 22, 14], [142, -14, 14], [110, -26, 13]], dirt: [[0, 1]], patches: [['mud', 0.5, 0, 24, 7]] },
  },
  {
    id: 'pine-end', name: 'Pine End', place: 'forest', light: 'sunset', laps: 4, half: 6.6, grip: 1, start: 78,
    corners: [[-108, 60, 18], [40, 60, 20], [66, 22, 18], [140, 22, 18], [140, -54, 20], [30, -66, 60], [-140, -66, 20], [-140, -14, 16], [-108, 8, 16]],
    dirt: [[0.14, 0.42], [0.62, 0.88]], patches: [['mud', 0.23, 3, 15, 5], ['mud', 0.38, -3, 15, 5], ['mud', 0.66, 3, 18, 5], ['mud', 0.83, -3, 12, 4.6]],
    joker: { after: 4, until: 6, corners: [[90, -59.5, 15], [68, -18, 14], [-20, -18, 14], [-46, -66, 14]], dirt: [[0, 1]], patches: [['mud', 0.42, -1, 22, 6], ['mud', 0.68, 1, 18, 6]] },
  },
  {
    id: 'old-airfield', name: 'Old Airfield', place: 'airfield', light: 'grey', laps: 3, half: 7, grip: 0.95, start: 100,
    corners: [[150, 70, 22], [-56, 70, 18], [-56, 26, 18], [-150, 26, 20], [-150, -70, 22], [-14, -70, 18], [18, -28, 18], [70, -28, 18], [96, -70, 18], [150, -70, 20]],
    dirt: [[0.18, 0.36], [0.6, 0.78]], patches: [['mud', 0.25, 3, 18, 5], ['water', 0.33, -3, 10, 6], ['mud', 0.63, 3, 14, 5], ['mud', 0.71, -3, 18, 5]],
    joker: { after: 4, until: 5, corners: [[-118, -70, 14], [-104, -30, 14], [-66, -30, 14], [-52, -70, 14]], dirt: [[0, 0.3], [0.62, 1]], patches: [['mud', 0.18, 0, 14, 7], ['mud', 0.8, 0, 16, 7]] },
  },
  {
    id: 'boggy-bottom', name: 'Boggy Bottom', place: 'marsh', light: 'rain', laps: 3, half: 6.6, grip: 0.9, start: 98,
    corners: [[-92, 84, 20], [104, 84, 20], [136, 40, 18], [88, 4, 16], [116, -44, 16], [84, -84, 18], [-52, -84, 20], [-62, -24, 18], [-128, -8, 18], [-128, 48, 18]],
    dirt: [[0.13, 0.5], [0.6, 0.9]], patches: [['mud', 0.21, -3, 16, 5], ['water', 0.29, 0, 10, 14], ['mud', 0.36, 3, 16, 5], ['mud', 0.65, -3, 18, 5], ['water', 0.73, 2.6, 11, 6], ['mud', 0.8, 3, 18, 5]],
    joker: { after: 5, until: 6, corners: [[54, -84, 14], [38, -118, 14], [2, -118, 14], [-14, -84, 14]], dirt: [[0, 1]], patches: [['mud', 0.3, 0, 16, 8], ['water', 0.5, 0, 9, 13], ['mud', 0.7, 0, 16, 8]] },
  },
  {
    id: 'saturday-night', name: 'Saturday Night', place: 'stadium', light: 'night', laps: 3, half: 6.6, grip: 0.98, start: 100,
    corners: [[-112, 70, 22], [110, 70, 20], [110, 16, 17], [2, 16, 15], [2, -28, 15], [110, -28, 15], [110, -74, 16], [-112, -74, 22]],
    dirt: [[0.23, 0.45], [0.58, 0.74]], patches: [['mud', 0.27, 3, 16, 5], ['mud', 0.345, -3, 14, 5], ['mud', 0.41, 3, 14, 5], ['mud', 0.64, -3, 18, 5], ['mud', 0.71, 3, 18, 5]],
    joker: { after: 7, until: 8, corners: [[-112, -36, 14], [-66, -20, 14], [-66, 20, 14], [-112, 34, 13]], dirt: [[0, 1]], patches: [['mud', 0.34, 0, 16, 7], ['mud', 0.64, 0, 16, 7]] },
  },
]
