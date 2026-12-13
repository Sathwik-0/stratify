import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (value: string) => createHash('sha256').update(value).digest()

/** True only when DEBUG_SECRET is set and the request carries it as a bearer token. */
export function hasAdminSecret(req: Request): boolean {
  const secret = process.env.DEBUG_SECRET
  const header = req.headers.get('authorization') ?? ''
  return Boolean(secret) && timingSafeEqual(digest(header), digest(`Bearer ${secret}`))
}
