import type { Multiview } from '@/api/sargo/interfaces/user'
import { CONFIG } from '@/constants/config'

const { maxMultiviews, maxCams, nameMaxLength } = CONFIG.multiviews

/**
 * One change to the user's multiviews. Sent to the server as an intent rather
 * than a finished list, so it's applied to the stored multiviews and can't
 * overwrite a change the client hadn't seen yet.
 */
export type MultiviewMutation =
  | { type: 'create'; id: string; name: string }
  | { type: 'rename'; id: string; name: string }
  | { type: 'delete'; id: string }
  | { type: 'add-spot'; id: string; spotId: number }
  | { type: 'remove-spot'; id: string; spotId: number }

function isSpotId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, nameMaxLength) : ''
}

/** Drop anything malformed from stored multiviews and hold them to the limits. */
export function normalizeMultiviews(value: unknown): Multiview[] {
  if (!Array.isArray(value)) return []
  const multiviews: Multiview[] = []
  for (const raw of value as Array<Partial<Multiview> | null>) {
    const name = cleanName(raw?.name)
    if (!raw || typeof raw.id !== 'string' || !raw.id || !name) continue
    const spotIds = Array.isArray(raw.spotIds)
      ? raw.spotIds.filter(isSpotId)
      : []
    multiviews.push({
      id: raw.id,
      name,
      spotIds: Array.from(new Set(spotIds)).slice(0, maxCams),
    })
  }
  return multiviews.slice(0, maxMultiviews)
}

/** Apply a mutation; throws with a user-facing message when it can't be. */
export function applyMultiviewMutation(
  multiviews: Multiview[],
  mutation: MultiviewMutation
): Multiview[] {
  if (mutation.type === 'create') {
    const name = cleanName(mutation.name)
    if (!name) throw new Error('Give the multiview a name')
    if (multiviews.length >= maxMultiviews) {
      throw new Error(`You can have up to ${maxMultiviews} multiviews`)
    }
    // The id is the client's; keep it short, it travels in the session cookie.
    if (!/^[a-z0-9]{1,16}$/.test(mutation.id))
      throw new Error('Invalid multiview')
    if (multiviews.some((multiview) => multiview.id === mutation.id))
      return multiviews
    return [...multiviews, { id: mutation.id, name, spotIds: [] }]
  }

  const target = multiviews.find((multiview) => multiview.id === mutation.id)
  if (mutation.type === 'delete') {
    return multiviews.filter((multiview) => multiview !== target)
  }
  if (!target) throw new Error('This multiview no longer exists')

  const replace = (patch: Partial<Multiview>): Multiview[] =>
    multiviews.map((multiview) =>
      multiview === target ? { ...multiview, ...patch } : multiview
    )

  switch (mutation.type) {
    case 'rename': {
      const name = cleanName(mutation.name)
      if (!name) throw new Error('Give the multiview a name')
      return replace({ name })
    }
    case 'add-spot': {
      if (!isSpotId(mutation.spotId)) throw new Error('Invalid spot')
      if (target.spotIds.includes(mutation.spotId)) return multiviews
      if (target.spotIds.length >= maxCams) {
        throw new Error(`A multiview holds up to ${maxCams} webcams`)
      }
      return replace({ spotIds: [...target.spotIds, mutation.spotId] })
    }
    case 'remove-spot':
      return replace({
        spotIds: target.spotIds.filter((id) => id !== mutation.spotId),
      })
    default:
      throw new Error('Unknown multiview change')
  }
}
