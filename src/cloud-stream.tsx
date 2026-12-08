import { useEffect, useReducer, type CSSProperties } from 'react'
import type { Card } from './content'
import { AiBadge, Category, CloudShape } from './ui'

const trajectories = [
  { from: [-.24, .07], to: [1.24, .125] },
  { from: [1.24, .39], to: [-.24, .56] },
  { from: [.17, 1.24], to: [.33, -.24] },
  { from: [.46, -.24], to: [1.24, .82] },
  { from: [-.24, .44], to: [.67, 1.24] },
  { from: [1.24, .28], to: [.42, 1.24] },
  { from: [-.24, .77], to: [1.24, .48] },
  { from: [1.24, .89], to: [-.24, .53] },
  { from: [.38, -.24], to: [-.24, .67] },
  { from: [.81, 1.24], to: [1.24, .13] },
]

const openingProgress = [.31, .32, .51, .37, .49, .56]
const bendProfile = [0, .85, .64, -.28, -.57, 0]

interface Flight {
  card: Card
  sequence: number
  variant: number
  path: number
  elapsed: number
  gap: boolean
}

interface Stream {
  flights: (Flight | null)[]
  seen: Set<string>
  sequence: number
  seed: number
}

type Event =
  | { type: 'sync'; cards: Card[] }
  | { type: 'depart'; cards: Card[]; lane: number; sequence: number }

function initial(): Stream {
  return { flights: openingProgress.map(() => null), seen: new Set(), sequence: 0, seed: Math.random() * 2 ** 32 }
}

function variation(seed: number, sequence: number) {
  return ((seed + Math.imul(sequence + 1, 0x9e3779b9)) >>> 0) / 2 ** 32
}

function flightStyle(flight: Flight, seed: number): CSSProperties {
  const spread = variation(seed, flight.sequence)
  const { from: [startX, startY], to: [endX, endY] } = trajectories[flight.path]
  const dx = endX - startX
  const dy = endY - startY
  const length = Math.hypot(dx, dy)
  // The bend only moves across the route, so forward progress never reverses.
  const sway = (spread - .5) * .17
  const points = bendProfile.flatMap((bend, index) => {
    const progress = index / (bendProfile.length - 1)
    const x = startX + dx * progress - dy / length * sway * bend
    const y = startY + dy * progress + dx / length * sway * bend
    return [[`--x${index}`, `${x * 100}%`], [`--y${index}`, `${y * 100}%`]]
  })
  return {
    ...Object.fromEntries(points),
    '--elapsed': flight.elapsed,
    '--gap': flight.gap ? '3s' : '0s',
    '--duration': `${(27 + spread * 24).toFixed(2)}s`,
  } as CSSProperties
}

function stream(state: Stream, event: Event): Stream {
  const cards = new Map(event.cards.map(card => [card.id, card]))
  const flights = state.flights.map(flight => flight && cards.has(flight.card.id) ? flight : null)
  const active = new Set(flights.flatMap(flight => flight ? [flight.card.id] : []))
  let seen = new Set([...state.seen].filter(id => cards.has(id)))
  let departed: string | undefined
  let sequence = state.sequence

  if (event.type === 'depart') {
    const flight = flights[event.lane]
    if (flight?.sequence !== event.sequence) return state
    departed = flight.card.id
    active.delete(departed)
    flights[event.lane] = null
  }

  for (let lane = 0; lane < flights.length; lane++) {
    if (flights[lane]) continue
    const waiting = event.cards.filter(card => !active.has(card.id))
    const fresh = waiting.find(card => !seen.has(card.id))
    const card = fresh ?? waiting.find(card => card.id !== departed) ?? waiting[0]
    if (!card) break
    if (!fresh) seen = new Set(active)
    const occupied = new Set(flights.flatMap(flight => flight ? [flight.variant] : []))
    let variant = sequence % 8
    while (occupied.has(variant)) variant = (variant + 1) % 8
    const inUse = new Set(flights.flatMap(flight => flight ? [flight.path] : []))
    let path = state.sequence === 0 ? lane : Math.floor(variation(state.seed, sequence) * trajectories.length)
    while (inUse.has(path)) path = (path + 1) % trajectories.length
    flights[lane] = { card, sequence: sequence++, variant, path, elapsed: state.sequence === 0 ? openingProgress[lane] : 0, gap: card.id === departed }
    active.add(card.id)
    seen.add(card.id)
  }
  return { flights, seen, sequence, seed: state.seed }
}

export function CloudStream({ cards, nextPage, onPick }: {
  cards: Card[]
  nextPage?: () => void
  onPick: (id: string) => void
}) {
  const [state, dispatch] = useReducer(stream, undefined, initial)

  useEffect(() => { dispatch({ type: 'sync', cards }) }, [cards])

  const remaining = cards.filter(card => !state.seen.has(card.id)).length
  useEffect(() => {
    if (remaining <= 2) nextPage?.()
  }, [remaining, nextPage])

  return <div className="clouds">
    {state.flights.map((flight, lane) => flight && <div className={`cloud-flight lane-${lane}`} key={flight.sequence}
      style={flightStyle(flight, state.seed)}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget) dispatch({ type: 'depart', cards, lane, sequence: flight.sequence })
      }}>
      <button className={`trivia-cloud cloud-color-${lane % 3}`}
        aria-label={`${flight.card.category}${flight.card.kind === 'ai' ? '、AI生成' : ''}、${flight.card.title}を覗く`}
        onClick={() => onPick(flight.card.id)}>
        <CloudShape variant={flight.variant} />
        <span className="cloud-copy">
          <span className="cloud-category"><Category name={flight.card.category} />{flight.card.kind === 'ai' && <AiBadge />}</span>
          <span className="cloud-title">{flight.card.title}</span>
        </span>
      </button>
    </div>)}
  </div>
}
