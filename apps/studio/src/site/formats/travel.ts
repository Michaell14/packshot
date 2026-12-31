/** How large a frame is in the room it has. The page is built with this, and moved with it. */

/** The room, as wide over high: in a wide window, an upright one and on a phone. `formats.css` has the same three. */
export const ROOMS = { wide: 1.3, upright: 1.05, phone: 0.56 }

/**
 * The widest frame is as wide as the room and the tallest as high. The ones between lie on a curve that has only one
 * power in it: `w = c * ratio ** p` and `h = w / ratio`.
 */
export function sizeIn(room: { w: number; h: number }, ends: { widest: number; tallest: number }, ratio: number) {
  const { widest, tallest } = ends
  const p = (Math.log(room.w / room.h) - Math.log(tallest)) / Math.log(widest / tallest)
  const w = room.w * (ratio / widest) ** p
  return { w, h: w / ratio }
}
