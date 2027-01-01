const CACHE_TTL_MS = 24 * 60 * 60 * 1000

export function readAccountList<T>(namespace: string, uid: string) {
  try {
    const raw = localStorage.getItem(`${namespace}:${uid}`)
    if (!raw) return null
    const { savedAt, value } = JSON.parse(raw) as { savedAt?: number; value?: T[] }
    if (typeof savedAt !== 'number' || !Array.isArray(value)) return null
    return { value, savedAt, fresh: Date.now() - savedAt < CACHE_TTL_MS }
  } catch {
    return null
  }
}

export function writeAccountList<T>(namespace: string, uid: string, value: T[], savedAt = Date.now()) {
  try {
    localStorage.setItem(`${namespace}:${uid}`, JSON.stringify({ savedAt, value }))
  } catch {
    // Firestore stays usable when browser storage is full or unavailable.
  }
}

export function updateAccountList<T>(namespace: string, uid: string, update: (value: T[]) => T[]) {
  const cached = readAccountList<T>(namespace, uid)
  // A single-item write doesn't refresh the rest of the list.
  if (cached) writeAccountList(namespace, uid, update(cached.value), cached.savedAt)
}
