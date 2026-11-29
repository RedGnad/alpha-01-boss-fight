import { canWalkStraight, findPath, getWaypoints, hasLineOfSight, nearestWaypoint } from '../shared/ship-layout'

// Movement through the ship for the computer mimic and the computer-controlled heroes: straight when the
// destination is in sight, else along the authored waypoint network (docs/state.md, "Facts that hold").
// Measured on 18 Nov 2026 (docs/test-a-2026-11-18.md): the route is recomputed every 500 ms and skips the
// waypoints already in sight, so the mover does not go back and forth at a corner. A straight walk also keeps the
// mover's `clearance` from the walls when it is long (ship-layout.ts, canWalkStraight): along the round ship's curved
// ring, a chord in sight would otherwise graze the reactor's wall.

const REROUTE_MS = 500

export class Navigator {
  x: number
  z: number
  private route: number[] = []
  private rerouteAt = 0
  routeKey = ''
  // The point it last moved toward in a straight line (moveTo), for the allies' bodies to glide there (bots.ts);
  // `aiming` is false after a placement.
  aimX = 0
  aimZ = 0
  aiming = false
  private clearance: number

  constructor(x: number, z: number, clearance = 0.5) {
    this.x = x
    this.z = z
    this.clearance = clearance
  }

  place(x: number, z: number): void {
    this.x = x
    this.z = z
    this.route = []
    this.aiming = false
  }

  clearRoute(): void {
    this.route = []
  }

  // Moves toward a point in a straight line; returns true once there.
  moveTo(x: number, z: number, speed: number, dt: number): boolean {
    this.aimX = x
    this.aimZ = z
    this.aiming = true
    const dx = x - this.x
    const dz = z - this.z
    const length = Math.sqrt(dx * dx + dz * dz)
    const step = speed * dt
    if (length <= step) {
      this.x = x
      this.z = z
      return true
    }
    this.x += (dx / length) * step
    this.z += (dz / length) * step
    return false
  }

  // Follows the waypoints toward a destination; returns true once the destination is reached.
  follow(destX: number, destZ: number, speed: number, dt: number): boolean {
    if (canWalkStraight(this.x, this.z, destX, destZ, this.clearance)) {
      this.route = []
      return this.moveTo(destX, destZ, speed, dt)
    }
    const now = Date.now()
    if (this.route.length === 0 || now >= this.rerouteAt) {
      const fresh = findPath(nearestWaypoint(this.x, this.z), nearestWaypoint(destX, destZ))
      while (fresh.length > 1 && canWalkStraight(this.x, this.z, getWaypoints()[fresh[1]].x, getWaypoints()[fresh[1]].z, this.clearance)) fresh.shift()
      // Already partway along the route's first link (on it, within a metre): go on instead of turning back to its
      // start, the nearest waypoint.
      if (fresh.length > 1 && this.onLink(fresh[0], fresh[1])) fresh.shift()
      this.route = fresh
      this.routeKey = fresh.join(' > ')
      this.rerouteAt = now + REROUTE_MS
    }
    const next = getWaypoints()[this.route[0]]
    if (this.moveTo(next.x, next.z, speed, dt)) this.route.shift()
    return false
  }

  private onLink(from: number, to: number): boolean {
    const a = getWaypoints()[from]
    const b = getWaypoints()[to]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const length2 = dx * dx + dz * dz
    if (length2 === 0) return false
    const t = ((this.x - a.x) * dx + (this.z - a.z) * dz) / length2
    if (t <= 0 || t >= 1) return false
    return Math.hypot(this.x - (a.x + dx * t), this.z - (a.z + dz * t)) < 1
  }

  // Path length to a point, for picking the nearest target through the corridors.
  pathDistance(destX: number, destZ: number): number {
    if (hasLineOfSight(this.x, this.z, destX, destZ)) return Math.sqrt((destX - this.x) ** 2 + (destZ - this.z) ** 2)
    const from = nearestWaypoint(this.x, this.z)
    const to = nearestWaypoint(destX, destZ)
    const path = findPath(from, to)
    let total = Math.sqrt((getWaypoints()[from].x - this.x) ** 2 + (getWaypoints()[from].z - this.z) ** 2)
    for (let i = 1; i < path.length; i++) {
      const a = getWaypoints()[path[i - 1]]
      const b = getWaypoints()[path[i]]
      total += Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2)
    }
    total += Math.sqrt((getWaypoints()[to].x - destX) ** 2 + (getWaypoints()[to].z - destZ) ** 2)
    return total
  }
}
