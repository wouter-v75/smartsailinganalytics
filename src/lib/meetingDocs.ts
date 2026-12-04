// Server-only: sign a meeting's attachment keys for an hour, the same recipe
// as the debrief card's documents. Kept out of the route file because a Next
// route module may only export its HTTP handlers.
import { signBunnyUrl } from './bunny-signed-url'

export function signMeetingDocs(documents: unknown): Array<Record<string, unknown>> {
  const list = Array.isArray(documents) ? documents : []
  return list.map((d) => {
    const doc = d as Record<string, unknown>
    const key = typeof doc.key === 'string' ? doc.key : null
    const tkey = typeof doc.thumb_key === 'string' ? doc.thumb_key : null
    return {
      ...doc,
      url: key ? signBunnyUrl({ path: key, ttlSec: 3600 })?.url || null : null,
      thumb_url: tkey ? signBunnyUrl({ path: tkey, ttlSec: 3600 })?.url || null : null,
    }
  })
}
