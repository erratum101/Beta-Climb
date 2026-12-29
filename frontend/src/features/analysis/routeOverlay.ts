import type { Attempt, RouteHold } from '../../shared/api'

const ROUTE_INK: Record<string, string> = {
  red: '#ff4d4d',
  orange: '#ff7a18',
  yellow: '#ffe14a',
  green: '#3dde6a',
  cyan: '#3ee0ef',
  blue: '#4d8dff',
  purple: '#b07cff',
  pink: '#ff5cab',
}

export function routeInk(color?: string | null) {
  return color ? ROUTE_INK[color] : undefined
}

function shaped(holds: RouteHold[]) {
  return holds.filter((hold) => hold.polygon && hold.polygon.length >= 3)
}

export function routeHolds(attempt: Attempt): { holds: RouteHold[]; color: string | null } {
  const route = attempt.route
  const color = route?.color ?? null
  if (color && route?.status !== 'confirmed') {
    const same = shaped(attempt.holds.filter((hold) => hold.color === color))
    if (same.length) return { holds: same, color }
  }
  const ids = new Set(route?.holdIds ?? [])
  if (!ids.size) return { holds: [], color }
  const named = shaped(attempt.holds.filter((hold) => ids.has(hold.id)))
  return { holds: named, color: color ?? named.find((hold) => hold.color && hold.color !== 'unknown')?.color ?? null }
}
