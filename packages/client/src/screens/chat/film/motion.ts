/**
 * How the film moves: the camera and the cursor are on springs, pulled to wherever they should be by then. Worked out
 * once for the whole film, 120 steps a second, so any moment can be looked up.
 *
 *   const path = springPath(film.camera.map(…), 2, length, CAMERA)
 *   path.at(1_250)   → [x, y, …] at 1.25 seconds
 *   path.still(1_250)   it has all but stopped
 */
const STEP = 1_000 / 120

export interface Spring {
  stiffness: number
  damping: number
  /** Where it should be moves there itself, in about this many ms: nothing ever starts with a jerk. */
  lean: number
}

/** Heavy and calm, without a bounce; it leans into a move before it's under way. */
export const CAMERA: Spring = { stiffness: 74, damping: 17.4, lean: 95 }
/** Lighter: it's there well before the camera, as an eye follows a hand. */
export const CURSOR: Spring = { stiffness: 135, damping: 21.5, lean: 45 }

export interface Path {
  at(time: number): number[]
  still(time: number): boolean
}

/**
 * `targets`: where to be from a moment on, in order; `pull`: how much harder than usual (1) it's pulled there. A new
 * one takes over from wherever it is, at whatever speed it has, so a change of mind is a bend and never a cut.
 */
export function springPath(
  targets: { at: number; to: number[]; pull?: number }[],
  length: number,
  spring: Spring,
): Path {
  const size = targets[0]?.to.length ?? 0
  const steps = Math.ceil(length / STEP) + 1
  const places = new Float32Array(steps * size)
  const speeds = new Float32Array(steps)
  const place = [...(targets[0]?.to ?? [])]
  const speed = place.map(() => 0)
  let next = 0
  let target = place
  const lead = [...place]
  const follow = 1 - Math.exp(-STEP / spring.lean)
  let pull = 1
  const seconds = STEP / 1_000
  for (let step = 0; step < steps; step++) {
    while (next < targets.length && (targets[next]?.at ?? 0) <= step * STEP) {
      target = targets[next]?.to ?? target
      pull = targets[next]?.pull ?? 1
      next++
    }
    let fastest = 0
    for (let part = 0; part < size; part++) {
      lead[part] = (lead[part] ?? 0) + ((target[part] ?? 0) - (lead[part] ?? 0)) * Math.min(1, follow * pull)
      const force =
        ((lead[part] ?? 0) - (place[part] ?? 0)) * spring.stiffness * pull -
        (speed[part] ?? 0) * spring.damping * Math.sqrt(pull)
      speed[part] = (speed[part] ?? 0) + force * seconds
      place[part] = (place[part] ?? 0) + (speed[part] ?? 0) * seconds
      places[step * size + part] = place[part] ?? 0
      fastest = Math.max(fastest, Math.abs(speed[part] ?? 0))
    }
    speeds[step] = fastest
  }
  return {
    at(time) {
      const exact = Math.max(0, Math.min(steps - 1, time / STEP))
      const low = Math.floor(exact)
      const high = Math.min(steps - 1, low + 1)
      return Array.from({ length: size }, (_, part) => {
        const from = places[low * size + part] ?? 0
        return from + ((places[high * size + part] ?? 0) - from) * (exact - low)
      })
    },
    still: (time) => (speeds[Math.max(0, Math.min(steps - 1, Math.round(time / STEP)))] ?? 0) < 0.02,
  }
}

export function clamp(value: number, low = 0, high = 1): number {
  return Math.min(high, Math.max(low, value))
}

/** Slow, quick, slow. */
export function ease(done: number): number {
  const part = clamp(done)
  return part * part * part * (part * (part * 6 - 15) + 10)
}

/** A spring let go: 0 at first, 1 once it's there, a touch past it in between. `ms`: about how long it takes. */
export function settle(time: number, ms: number): number {
  if (time <= 0) return 0
  const wave = (7.4 / ms) * time
  const calm = 0.84
  const round = wave * Math.sqrt(1 - calm * calm)
  return (
    1 - Math.exp(-calm * wave) * (Math.cos(round) + (calm / Math.sqrt(1 - calm * calm)) * Math.sin(round))
  )
}
