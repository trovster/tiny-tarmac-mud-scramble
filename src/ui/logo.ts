const FONT = 'font-family="Barlow, sans-serif" font-weight="900" font-style="italic"'
/** A waving chequered flag, 5 squares by 3: `at` is a point on the cloth, from 0 to 1 each way. */
const at = (u: number, v: number) => `${(-17 + 122 * u - 9 * v).toFixed(1)} ${(46 + 72 * v - 8 * Math.sin(2 * Math.PI * u)).toFixed(1)}`
const cloth = (u0: number, u1: number, v0: number, v1: number) => {
  const across = Array.from({ length: 9 }, (_, i) => u0 + (u1 - u0) * i / 8)
  return `M${[...across.map(u => at(u, v0)), ...across.reverse().map(u => at(u, v1))].join('L')}z`
}
const SQUARES = Array.from({ length: 15 }, (_, i) => [i % 5, Math.floor(i / 5)]).filter(([x, y]) => (x + y) % 2 === 0).map(([x, y]) => cloth(x / 5, (x + 1) / 5, y / 3, (y + 1) / 3)).join('')
const POLE = 'M-35 168L-16 42'
/** The Flat Out flag, the same on every game in the series. */
export const FLAG = `<path d="${POLE}" stroke="#1d1e23" stroke-width="18" stroke-linecap="round"/><path d="${POLE}" stroke="#7b8594" stroke-width="7" stroke-linecap="round"/>
    <path fill="#fff" d="${cloth(0, 1, 0, 1)}"/><path fill="#1d1e23" d="${SQUARES}"/><path fill="none" stroke="#1d1e23" stroke-width="7" stroke-linejoin="round" d="${cloth(0, 1, 0, 1)}"/>`
/** The app icon: a rallycross car with its nose up, in the mud, about 260 × 200 from the origin. */
const BODY = 'M8 154q-8-24 4-38 20-12 44-14 26-32 66-32 36 0 60 34 42 4 60 20 10 10 4 30z'
const CLODS: [x: number, y: number, r: number][] = [[-14, 150, 9], [-2, 126, 6], [-22, 128, 5], [12, 172, 10], [270, 176, 7]]
const MUD = 'M-14 214q-10-22 12-26 14-14 34-6 18-10 38 0 22-10 44 0 24-12 46-1 20-9 40 0 24-6 34 8 20 4 14 25z'
/** The car on its own, without the flag or the ground, and the white border that goes behind it: for the icon and the logo. */
const CAR = `<g stroke="#1d1e23" stroke-width="8" stroke-linejoin="round">
    <path fill="#2f3138" d="M22 84h16l6 24H26z"/><path fill="#2f3138" d="M-4 68h64v15H-4z"/>
    <path fill="#a8dc5a" d="${BODY}"/>
    <path fill="#6b4726" stroke="none" d="M13 150q-5-12-2-20 12 2 18 10 12-10 22 2 16-12 34 0 20-10 38 2 20-14 40 0 18-10 34 0 16-6 28 4 14-8 23-2 4 4 1 8z"/>
    <path fill="none" d="${BODY}"/>
    <path fill="#9fd0d8" d="M78 106q18-18 44-19v20zM136 87q20 2 34 20l-34 1z"/>
    <path fill="#fff6e4" stroke-width="6" d="M230 124l18 6q4 6 2 12h-18z"/>
    <circle cx="64" cy="158" r="31" fill="#2f3138"/><circle cx="200" cy="158" r="31" fill="#2f3138"/><circle cx="64" cy="158" r="12" fill="#f3ead6"/><circle cx="200" cy="158" r="12" fill="#f3ead6"/>
  </g>`
const OUTLINE = `<path d="${BODY}M-4 70h62v14H-4zM24 84h14v26H24z"/><circle cx="64" cy="158" r="31"/><circle cx="200" cy="158" r="31"/>`
export const ICON = `
  <g fill="#fff" stroke="#fff" stroke-width="26" stroke-linejoin="round"><path d="${MUD}"/>${OUTLINE}<path transform="translate(128 -6) scale(1.02)" d="${cloth(0, 1, 0, 1)}"/><path d="M128 40l0 80"/><path d="M64 150h136v40H64z"/></g>
  <g transform="translate(128 -6) scale(1.02)">${FLAG}</g>
  ${CAR}
  <g stroke="#1d1e23" stroke-width="8" stroke-linejoin="round">
    <path fill="#6b4726" d="${MUD}"/>
  </g>
  <g fill="#6b4726" stroke="#1d1e23" stroke-width="5">${CLODS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>`
/** Where they stand on the logo: the flag is in the same place on every Flat Out game, and stays inside the end of the slab under it. */
const CAR_AT = 'translate(546 0) scale(1.04)', FLAG_AT = 'translate(860 34) scale(.95)'
/** The tagline, and again with a narrower outline: the wide one alone leaves see-through specks inside letters like o. The words are a little closer together than usual, or there would be more between them. */
const outlined = (text: string) => text + text.replace('stroke-width="14"', 'stroke-width="7"')
/** The title lockup: Tiny Tarmac's road-sign slabs with the car and the Flat Out flag, and a plate for the game's name. */
export const LOGO = `<svg class="logo-art" viewBox="0 -4 1000 604" role="img" aria-label="Tiny Tarmac: Mud Scramble">
  <g transform="rotate(-3 500 300)">
    <g fill="#fff" stroke="#fff" stroke-width="34" stroke-linejoin="round"><path d="M78 66h432l-22 146H56zM52 200h922l-34 224H18z"/><g transform="${FLAG_AT}"><path d="${cloth(0, 1, 0, 1)}"/><path d="${POLE}" stroke-width="50" stroke-linecap="round"/></g><g transform="${CAR_AT}">${OUTLINE}<path d="M64 150h200v39H64z"/></g><path d="M196 414h610l-14 102H182z"/></g>
    <path fill="#26272d" d="M78 66h432l-22 146H56zM52 200h922l-34 224H18z"/>
    <path fill="#34353d" d="M66 372h880l-8 52H18l4-24z"/>
    <g fill="#f3ead6"><path d="M66 387h70l-2 12H64zM186 387h70l-2 12h-70zM306 387h70l-2 12h-70zM426 387h70l-2 12h-70zM546 387h70l-2 12h-70zM666 387h70l-2 12h-70zM786 387h70l-2 12h-70z"/></g>
    <g ${FONT}>
      <text x="92" y="190" font-size="156" fill="#ffbe3d" textLength="372" lengthAdjust="spacingAndGlyphs">TINY</text>
      <text x="58" y="364" font-size="216" fill="#fff" textLength="872" lengthAdjust="spacingAndGlyphs">TARMAC</text>
    </g>
    <g transform="${FLAG_AT}">${FLAG}</g>
    <g transform="${CAR_AT}">${CAR}</g>
    <path fill="#a8dc5a" stroke="#26272d" stroke-width="10" stroke-linejoin="round" d="M196 416h610l-14 100H182z"/>
    <text x="494" y="497" text-anchor="middle" ${FONT} font-size="90" fill="#26272d" textLength="540" lengthAdjust="spacingAndGlyphs">MUD SCRAMBLE</text>
    ${outlined(`<text x="494" y="578" text-anchor="middle" ${FONT} font-size="44" fill="#fff6e4" stroke="#26272d" stroke-width="14" word-spacing="-3" stroke-linejoin="round" paint-order="stroke">Six into one corner won’t go.</text>`)}
  </g></svg>`
