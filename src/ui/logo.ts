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
/** The app icon: a sports car with two wheels on the kerb, about 260 × 200 from the origin. */
const BODY = 'M6 158q-6-26 8-36 22-12 50-14 28-30 66-30 34 0 60 32 40 4 58 18 10 10 6 30z'
export const ICON = `
  <g fill="#fff" stroke="#fff" stroke-width="26" stroke-linejoin="round"><path d="M-6 184h272v26H-6z"/><path d="${BODY}"/><circle cx="62" cy="158" r="27"/><circle cx="198" cy="158" r="27"/><path transform="translate(128 -6) scale(1.02)" d="${cloth(0, 1, 0, 1)}"/><path d="M95 40l20 80"/></g>
  <g transform="translate(128 -6) scale(1.02)">${FLAG}</g>
  <g stroke="#1d1e23" stroke-width="8" stroke-linejoin="round">
    <path fill="#fff" d="M-6 184h272v26H-6z"/><path fill="#d8352c" stroke="none" d="M2 188h42v18H2zM88 188h42v18H88zM174 188h42v18h-42z"/><path fill="none" d="M-6 184h272v26H-6z"/>
    <path fill="#ff8f7a" d="${BODY}"/>
    <path fill="#9fd0d8" d="M80 108q20-16 44-17v19zM138 91q18 2 32 19l-32 1z"/>
    <path fill="#fff6e4" stroke-width="6" d="M232 128l18 6q4 6 2 12h-18z"/>
    <circle cx="62" cy="158" r="27" fill="#2f3138"/><circle cx="198" cy="158" r="27" fill="#2f3138"/><circle cx="62" cy="158" r="10" fill="#f3ead6"/><circle cx="198" cy="158" r="10" fill="#f3ead6"/>
  </g>`
/** The title lockup: Tiny Tarmac's road-sign slabs with the Flat Out flag, and a plate for the game's name. */
export const LOGO = `<svg class="logo-art" viewBox="0 -4 1000 604" role="img" aria-label="Tiny Tarmac: Kerb Appeal">
  <g transform="rotate(-3 500 300)">
    <g fill="#fff" stroke="#fff" stroke-width="34" stroke-linejoin="round"><path d="M78 66h432l-22 146H56zM52 200h922l-34 224H18z"/><g transform="translate(562 26)"><path d="${cloth(0, 1, 0, 1)}"/><path d="${POLE}" stroke-width="50" stroke-linecap="round"/></g><path d="M196 414h610l-14 102H182z"/></g>
    <path fill="#26272d" d="M78 66h432l-22 146H56zM52 200h922l-34 224H18z"/>
    <path fill="#34353d" d="M66 372h880l-8 52H18l4-24z"/>
    <g fill="#f3ead6"><path d="M66 387h70l-2 12H64zM186 387h70l-2 12h-70zM306 387h70l-2 12h-70zM426 387h70l-2 12h-70zM546 387h70l-2 12h-70zM666 387h70l-2 12h-70zM786 387h70l-2 12h-70z"/></g>
    <g ${FONT}>
      <text x="92" y="190" font-size="156" fill="#ffbe3d" textLength="372" lengthAdjust="spacingAndGlyphs">TINY</text>
      <text x="58" y="364" font-size="216" fill="#fff" textLength="872" lengthAdjust="spacingAndGlyphs">TARMAC</text>
    </g>
    <g transform="translate(562 26)">${FLAG}</g>
    <path fill="#ff8f7a" stroke="#26272d" stroke-width="10" stroke-linejoin="round" d="M196 416h610l-14 100H182z"/>
    <text x="494" y="497" text-anchor="middle" ${FONT} font-size="90" fill="#26272d" textLength="520" lengthAdjust="spacingAndGlyphs">KERB APPEAL</text>
    <text x="494" y="578" text-anchor="middle" ${FONT} font-size="44" fill="#fff6e4" stroke="#26272d" stroke-width="14" stroke-linejoin="round" paint-order="stroke">Park the manners.</text>
  </g></svg>`
