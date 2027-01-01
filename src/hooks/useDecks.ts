import { useCallback, useEffect, useState } from 'react'
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { parseManaBoxDeck } from '../lib/deckMatcher'
import { lookupCardsByName, lookupCardsByPrinting } from '../lib/scryfallClient'
import type { SavedDeck } from '../types/savedDeck'

const DECKS_CACHE_KEY = 'mtg-hub-decks'
const DECKS_CACHE_META_KEY = 'mtg-hub-decks-meta'
const LEGACY_CACHE_KEY = 'mtg-hub-moxfield-decks'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

function cacheIsFresh() {
  try {
    const raw = localStorage.getItem(DECKS_CACHE_META_KEY)
    if (!raw) return false
    const data = JSON.parse(raw) as { savedAt?: number }
    return typeof data.savedAt === 'number' && Date.now() - data.savedAt < CACHE_TTL_MS
  } catch {
    return false
  }
}

function readCachedDecks(): SavedDeck[] {
  try {
    const decksCache = localStorage.getItem(DECKS_CACHE_KEY)
    if (decksCache) return JSON.parse(decksCache) as SavedDeck[]
    const legacyCache = localStorage.getItem(LEGACY_CACHE_KEY)
    if (!legacyCache) return []
    return (JSON.parse(legacyCache) as SavedDeck[]).map((deck) => ({
      ...deck,
      moxfieldUrl: deck.moxfieldUrl ?? deck.publicUrl,
      legacyMoxfield: true,
    }))
  } catch {
    return []
  }
}

function saveCachedDecks(decks: SavedDeck[]) {
  try {
    localStorage.setItem(DECKS_CACHE_KEY, JSON.stringify(decks))
    localStorage.setItem(DECKS_CACHE_META_KEY, JSON.stringify({ savedAt: Date.now(), count: decks.length }))
  } catch {
    // Storage is an optimization; Firestore remains the source of truth.
  }
}

function mergeDecks(primary: SavedDeck[], legacy: SavedDeck[]) {
  const byId = new Map<string, SavedDeck>()
  for (const deck of legacy) byId.set(deck.id, deck)
  for (const deck of primary) byId.set(deck.id, deck)
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

function stripUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [
        key,
        Array.isArray(value)
          ? value.map((item) => typeof item === 'object' && item !== null ? stripUndefined(item) : item)
          : typeof value === 'object' && value !== null
          ? stripUndefined(value as Record<string, unknown>)
          : value,
      ])
  ) as T
}

async function buildDeck({
  id,
  name,
  deckText,
  format,
  moxfieldUrl,
}: {
  id: string
  name?: string
  deckText: string
  format?: string
  moxfieldUrl?: string
}): Promise<SavedDeck> {
  const parsedCards = parseManaBoxDeck(deckText)
  if (format?.toLowerCase() === 'commander' && !parsedCards.some((card) => card.board === 'commander') && parsedCards[0]) {
    parsedCards[0].board = 'commander'
  }
  if (parsedCards.length === 0) {
    throw new Error('Could not find any cards. Paste a ManaBox deck export with lines like “1 Sol Ring (CMM) 396”.')
  }

  const [exactPrintings, namedCards] = await Promise.all([
    lookupCardsByPrinting(parsedCards.flatMap((card) =>
      card.setCode && card.collectorNumber
        ? [{ setCode: card.setCode, collectorNumber: card.collectorNumber }]
        : []
    )),
    lookupCardsByName(parsedCards.map((card) => card.name)),
  ])

  const cards = parsedCards.map((card) => {
    const exact = card.setCode && card.collectorNumber
      ? exactPrintings.get(`${card.setCode.toLowerCase()}/${card.collectorNumber.toLowerCase()}`)
      : undefined
    const scryfall = exact ?? namedCards.get(card.name.toLowerCase())
    return {
      ...card,
      setCode: card.setCode ?? scryfall?.set,
      collectorNumber: card.collectorNumber ?? scryfall?.collector_number,
      scryfallId: scryfall?.id,
      imageUriNormal: scryfall?.image_uris?.normal ?? scryfall?.card_faces?.[0]?.image_uris?.normal,
    }
  })
  const commander = cards.find((card) => card.board === 'commander')
  const cleanName = name?.trim() || commander?.name || `Deck ${new Date().toLocaleDateString()}`
  let cleanMoxfieldUrl: string | undefined
  if (moxfieldUrl?.trim()) {
    try {
      const parsedUrl = new URL(moxfieldUrl.trim())
      if (parsedUrl.protocol !== 'https:' || !['moxfield.com', 'www.moxfield.com'].includes(parsedUrl.hostname) || !parsedUrl.pathname.startsWith('/decks/')) {
        throw new Error()
      }
      cleanMoxfieldUrl = parsedUrl.toString()
    } catch {
      throw new Error('Enter a valid Moxfield deck URL, such as https://www.moxfield.com/decks/…')
    }
  }

  return {
    id,
    name: cleanName,
    format: format?.trim() || undefined,
    deckText: deckText.trim(),
    cards,
    syncedAt: new Date().toISOString(),
    moxfieldUrl: cleanMoxfieldUrl,
  }
}

export function useDecks(uid: string | null) {
  const [decks, setDecks] = useState<SavedDeck[]>([])
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (force = false) => {
    const cached = readCachedDecks()
    if (cached.length > 0) setDecks(cached)
    if (!uid) return
    if (!force && cached.length > 0 && cacheIsFresh()) return

    setLoading(true)
    setError('')
    try {
      const [current, legacy] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'decks')),
        getDocs(collection(db, 'users', uid, 'moxfieldDecks')),
      ])
      const currentDecks = current.docs.map((snapshot) => ({
        ...(snapshot.data() as SavedDeck),
        id: snapshot.id,
      }))
      const legacyDecks = legacy.docs.map((snapshot) => {
        const data = snapshot.data() as SavedDeck
        return { ...data, id: snapshot.id, moxfieldUrl: data.moxfieldUrl ?? data.publicUrl, legacyMoxfield: true }
      })
      const loaded = mergeDecks(currentDecks, legacyDecks)
      setDecks(loaded)
      saveCachedDecks(loaded)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load decks.')
    } finally {
      setLoading(false)
    }
  }, [uid])

  useEffect(() => { void load() }, [load])

  const importFromText = useCallback(async ({
    name,
    deckText,
    format,
    moxfieldUrl,
  }: {
    name?: string
    deckText: string
    format?: string
    moxfieldUrl?: string
  }) => {
    if (!uid) return null
    setSyncing(true)
    setError('')
    try {
      const id = `deck-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const deck = await buildDeck({ id, name, deckText, format, moxfieldUrl })
      await setDoc(doc(db, 'users', uid, 'decks', deck.id), stripUndefined(deck))
      setDecks((previous) => {
        const updated = mergeDecks([deck, ...previous.filter((item) => item.id !== deck.id)], [])
        saveCachedDecks(updated)
        return updated
      })
      return deck
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Could not import deck.')
      return null
    } finally {
      setSyncing(false)
    }
  }, [uid])

  const updateDeck = useCallback(async (deckId: string, data: {
    name: string
    deckText: string
    format?: string
    moxfieldUrl?: string
  }) => {
    if (!uid || !deckId || !data.name.trim() || !data.deckText.trim()) return false
    setSyncing(true)
    setError('')
    try {
      const updated = await buildDeck({ id: deckId, ...data })
      await setDoc(doc(db, 'users', uid, 'decks', deckId), stripUndefined(updated))
      setDecks((previous) => {
        const next = previous.map((deck) => deck.id === deckId ? updated : deck)
        saveCachedDecks(next)
        return next
      })
      return true
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update deck.')
      return false
    } finally {
      setSyncing(false)
    }
  }, [uid])

  const removeDeck = useCallback(async (deckId: string) => {
    if (!uid || !deckId) return false
    setSyncing(true)
    setError('')
    try {
      await Promise.all([
        deleteDoc(doc(db, 'users', uid, 'decks', deckId)),
        deleteDoc(doc(db, 'users', uid, 'moxfieldDecks', deckId)),
      ])
      setDecks((previous) => {
        const next = previous.filter((deck) => deck.id !== deckId)
        saveCachedDecks(next)
        return next
      })
      return true
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete deck.')
      return false
    } finally {
      setSyncing(false)
    }
  }, [uid])

  return { decks, loading, syncing, error, importFromText, updateDeck, removeDeck, refresh: () => load(true) }
}
