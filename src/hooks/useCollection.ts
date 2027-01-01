import { useState, useEffect, useCallback, useRef } from 'react'
import {
  collection,
  doc,
  setDoc,
  getDocs,
  deleteDoc,
  writeBatch,
  query,
  orderBy,
} from 'firebase/firestore'
import { db } from '../lib/firestore'
import { readAccountList, updateAccountList, writeAccountList } from '../lib/accountCache'
import { inventoryKey, obsoleteInventoryIds } from '../lib/inventory'
import { clearCollectionCache, readCollectionCache, removeLegacyCollectionCache, writeCollectionCache } from '../lib/collectionCache'
import type { EnrichedCard } from '../types/scryfall'
import type { PriceSnapshot } from '../types/deck'

const WISHLISTS_CACHE_KEY = 'mtg-hub-wishlists'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
type Wishlist = { id: string; name: string; deckText: string; createdAt: string }

// Firestore rejects undefined values — strip them recursively before writing
function stripUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as T
}

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

export function useCollection(uid: string | null) {
  const [cards, setCards] = useState<EnrichedCard[]>([])
  const [loading, setLoading] = useState(false)

  // Load from Firestore (or localStorage fallback)
  const loadCollection = useCallback(async (force = false) => {
    if (!uid) {
      return
    }

    removeLegacyCollectionCache()
    let cached = null
    try {
      cached = await readCollectionCache(uid)
      if (cached) setCards(cached.cards)
    } catch (e) {
      console.warn('Could not read local collection cache; falling back to Firestore.', e)
    }

    if (!force && cached && Date.now() - cached.savedAt < CACHE_TTL_MS) return

    setLoading(true)
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'cards'))
      const loaded = snap.docs.map((d) => d.data() as EnrichedCard)
      setCards(loaded)
      try {
        await writeCollectionCache(uid, loaded)
      } catch (cacheError) {
        console.warn('Could not update local collection cache.', cacheError)
      }
    } catch (e) {
      console.error('Failed to load collection', e)
    } finally {
      setLoading(false)
    }
  }, [uid])

  useEffect(() => {
    loadCollection()
  }, [loadCollection])

  // Save enriched cards to Firestore in batches of 500 + write price snapshot
  const saveCollection = useCallback(
    async (enriched: EnrichedCard[]) => {
      if (!uid) throw new Error('Sign in before importing a collection.')
      if (!enriched.length) throw new Error('Cannot replace the collection with an empty import.')

      // Validate the complete snapshot before changing Firestore. Old printing-only
      // document IDs must be removed, otherwise a re-import doubles the inventory.
      const existing = await getDocs(collection(db, 'users', uid, 'cards'))
      const obsolete = obsoleteInventoryIds(existing.docs.map((d) => d.id), enriched)
      const BATCH_LIMIT = 490
      const ids = enriched.map(inventoryKey)
      if (new Set(ids).size !== ids.length || ids.some((id) => new TextEncoder().encode(id).length > 1500)) {
        throw new Error('Invalid or duplicate inventory keys. No collection changes were saved.')
      }
      try {
        await clearCollectionCache(uid)
      } catch (cacheError) {
        console.warn('Could not invalidate local collection cache.', cacheError)
      }
      // Write all replacement records before deleting old records. A failed
      // multi-batch import can safely be retried with the same complete CSV.
      for (let i = 0; i < enriched.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db)
        const slice = enriched.slice(i, i + BATCH_LIMIT)
        for (const card of slice) {
          const ref = doc(db, 'users', uid, 'cards', inventoryKey(card))
          batch.set(ref, stripUndefined(card))
        }
        await batch.commit()
      }

      for (let i = 0; i < obsolete.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db)
        for (const id of obsolete.slice(i, i + BATCH_LIMIT)) {
          batch.delete(doc(db, 'users', uid, 'cards', id))
        }
        await batch.commit()
      }

      setCards(enriched)

      // Write daily price snapshot
      const totalUsd = enriched.reduce((sum, c) => {
        const price = c.foil !== 'normal'
          ? parseFloat(c.prices.usd_foil ?? c.prices.usd ?? '0')
          : parseFloat(c.prices.usd ?? '0')
        return sum + price * c.quantity
      }, 0)
      const totalEur = enriched.reduce((sum, c) => {
        const price = c.foil !== 'normal'
          ? parseFloat(c.prices.eur_foil ?? c.prices.eur ?? '0')
          : parseFloat(c.prices.eur ?? '0')
        return sum + price * c.quantity
      }, 0)
      const snapshot: PriceSnapshot = {
        date: todayStr(),
        totalUsd: Math.round(totalUsd * 100) / 100,
        totalEur: Math.round(totalEur * 100) / 100,
        cardCount: enriched.reduce((s, c) => s + c.quantity, 0),
      }
      await setDoc(
        doc(db, 'users', uid, 'snapshots', todayStr()),
        snapshot
      )

      try {
        await writeCollectionCache(uid, enriched)
      } catch (cacheError) {
        console.warn('Collection saved to Firestore, but local cache could not be updated.', cacheError)
      }
    },
    [uid]
  )

  const clearCollection = useCallback(async () => {
    setCards([])
    removeLegacyCollectionCache()
    if (!uid) return
    const snap = await getDocs(collection(db, 'users', uid, 'cards'))
    for (let i = 0; i < snap.docs.length; i += 490) {
      const batch = writeBatch(db)
      snap.docs.slice(i, i + 490).forEach((d) => batch.delete(d.ref))
      await batch.commit()
    }
    try {
      await clearCollectionCache(uid)
    } catch (cacheError) {
      console.warn('Collection cleared from Firestore, but local cache could not be cleared.', cacheError)
    }
  }, [uid])

  return { cards, loading, loadCollection, saveCollection, clearCollection }
}

export function usePriceHistory(uid: string | null) {
  const [snapshots, setSnapshots] = useState<PriceSnapshot[]>([])
  const [loading, setLoading] = useState(Boolean(uid))

  useEffect(() => {
    if (!uid) {
      setSnapshots([])
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)
    const load = async () => {
      try {
        const q = query(
          collection(db, 'users', uid, 'snapshots'),
          orderBy('date', 'asc')
        )
        const snap = await getDocs(q)
        if (!cancelled) setSnapshots(snap.docs.map((d) => d.data() as PriceSnapshot))
      } catch (error) {
        console.warn('Could not load price history.', error)
        if (!cancelled) setSnapshots([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [uid])

  return { snapshots, loading }
}

export function useWishlists(uid: string | null) {
  const [wishlists, setWishlists] = useState<Wishlist[]>([])
  const [loading, setLoading] = useState(true)
  const loadVersion = useRef(0)

  const load = useCallback(async (force = false) => {
    const version = ++loadVersion.current
    if (!uid) {
      setWishlists([])
      setLoading(false)
      return
    }
    const cached = readAccountList<Wishlist>(WISHLISTS_CACHE_KEY, uid)
    if (cached) setWishlists(cached.value)
    if (!force && cached?.fresh) {
      setLoading(false)
      return
    }

    setLoading(true)
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'wishlists'))
      if (version !== loadVersion.current) return
      const loaded = snap.docs.map((d) => ({ ...(d.data() as Omit<Wishlist, 'id'>), id: d.id }))
      setWishlists(loaded)
      writeAccountList(WISHLISTS_CACHE_KEY, uid, loaded)
    } catch (error) {
      if (version === loadVersion.current) console.warn('Could not load wishlists.', error)
    } finally {
      if (version === loadVersion.current) setLoading(false)
    }
  }, [uid])

  useEffect(() => {
    void load()
    return () => { loadVersion.current += 1 }
  }, [load])

  const save = useCallback(
    async (name: string, deckText: string) => {
      if (!uid) return
      const id = Date.now().toString()
      const data = { name, deckText, createdAt: new Date().toISOString() }
      await setDoc(doc(db, 'users', uid, 'wishlists', id), data)
      const append = (previous: Wishlist[]) => [...previous, { id, ...data }]
      setWishlists(append)
      updateAccountList(WISHLISTS_CACHE_KEY, uid, append)
    },
    [uid]
  )

  const update = useCallback(
    async (id: string, name: string, deckText: string) => {
      if (!uid) return
      await setDoc(
        doc(db, 'users', uid, 'wishlists', id),
        { name, deckText },
        { merge: true }
      )
      const replace = (previous: Wishlist[]) =>
        previous.map((wishlist) => wishlist.id === id ? { ...wishlist, name, deckText } : wishlist)
      setWishlists(replace)
      updateAccountList(WISHLISTS_CACHE_KEY, uid, replace)
    },
    [uid]
  )

  const remove = useCallback(
    async (id: string) => {
      if (!uid) return
      await deleteDoc(doc(db, 'users', uid, 'wishlists', id))
      const removeItem = (previous: Wishlist[]) => previous.filter((wishlist) => wishlist.id !== id)
      setWishlists(removeItem)
      updateAccountList(WISHLISTS_CACHE_KEY, uid, removeItem)
    },
    [uid]
  )

  return { wishlists, loading, save, update, remove, refresh: () => load(true) }
}
