import { useCallback, useEffect, useRef, useState } from 'react'
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore'
import { db } from '../lib/firestore'
import { readAccountList, updateAccountList, writeAccountList } from '../lib/accountCache'
import { parseManaBoxDeck } from '../lib/deckMatcher'
import { deckCardMetadataKey, lookupDeckCardMetadata } from '../lib/scryfallClient'
import type { SavedDeck } from '../types/savedDeck'

const DECKS_CACHE_KEY = 'mtg-hub-decks'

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

  const metadata = await lookupDeckCardMetadata(parsedCards)
  const cards = parsedCards.map((card) => {
    const scryfall = metadata.get(deckCardMetadataKey(card))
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
  const loadVersion = useRef(0)

  const load = useCallback(async (force = false) => {
    const version = ++loadVersion.current
    setError('')
    if (!uid) {
      setDecks([])
      setLoading(false)
      return
    }
    const cached = readAccountList<SavedDeck>(DECKS_CACHE_KEY, uid)
    if (cached) setDecks(cached.value)
    if (!force && cached?.fresh) {
      setLoading(false)
      return
    }

    setLoading(true)
    try {
      const [current, legacy] = await Promise.all([
        getDocs(collection(db, 'users', uid, 'decks')),
        getDocs(collection(db, 'users', uid, 'moxfieldDecks')),
      ])
      if (version !== loadVersion.current) return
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
      writeAccountList(DECKS_CACHE_KEY, uid, loaded)
    } catch (loadError) {
      if (version === loadVersion.current) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load decks.')
      }
    } finally {
      if (version === loadVersion.current) setLoading(false)
    }
  }, [uid])

  useEffect(() => {
    void load()
    return () => { loadVersion.current += 1 }
  }, [load])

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
      const insert = (previous: SavedDeck[]) => mergeDecks([deck, ...previous.filter((item) => item.id !== deck.id)], [])
      setDecks(insert)
      updateAccountList(DECKS_CACHE_KEY, uid, insert)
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
      const replace = (previous: SavedDeck[]) => previous.map((deck) => deck.id === deckId ? updated : deck)
      setDecks(replace)
      updateAccountList(DECKS_CACHE_KEY, uid, replace)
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
      const removeItem = (previous: SavedDeck[]) => previous.filter((deck) => deck.id !== deckId)
      setDecks(removeItem)
      updateAccountList(DECKS_CACHE_KEY, uid, removeItem)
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
