// Attack shapes on the floor plane (x, z), shared by the client self-check and the server.

export function insideLine(
  px: number,
  pz: number,
  ox: number,
  oz: number,
  dirX: number,
  dirZ: number,
  length: number,
  width: number
): boolean {
  const dx = px - ox
  const dz = pz - oz
  const along = dx * dirX + dz * dirZ
  const across = Math.abs(dx * -dirZ + dz * dirX)
  return along >= -width / 2 && along <= length && across <= width / 2
}

export function insideCircle(px: number, pz: number, cx: number, cz: number, radius: number): boolean {
  const dx = px - cx
  const dz = pz - cz
  return dx * dx + dz * dz <= radius * radius
}

export function insideSquare(px: number, pz: number, cx: number, cz: number, size: number): boolean {
  return Math.abs(px - cx) <= size / 2 && Math.abs(pz - cz) <= size / 2
}

export function distance2d(ax: number, az: number, bx: number, bz: number): number {
  return Math.sqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz))
}
