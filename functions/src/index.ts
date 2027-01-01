import { createHash, randomBytes } from 'crypto'
import { initializeApp } from 'firebase-admin/app'
import { AggregateField, FieldPath, FieldValue, getFirestore } from 'firebase-admin/firestore'
import { onRequest } from 'firebase-functions/v2/https'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { createMtgMcpHandler, readMcpDecks, type Store } from './mtgMcp.js'

initializeApp()

const db = getFirestore()
const MAX_LIMIT = 2000
const DEFAULT_LIMIT = 500
const callableOptions = {
  region: 'europe-west6',
  cors: [
    'https://mtg-cards-56fbc.web.app',
    'https://mtg-cards-56fbc.firebaseapp.com',
    'http://localhost:5173',
  ],
}

type Include = 'all' | 'collection' | 'decks'

function setCors(res: Parameters<Parameters<typeof onRequest>[0]>[1]) {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  res.set('Access-Control-Allow-Methods', 'GET, OPTIONS')
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function newToken() {
  return `mtg_${randomBytes(32).toString('base64url')}`
}

function bearerToken(req: Parameters<Parameters<typeof onRequest>[0]>[0]) {
  const header = req.header('authorization') ?? ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() ?? ''
}

function includeParam(value: unknown): Include {
  return value === 'collection' || value === 'decks' ? value : 'all'
}

function limitParam(value: unknown) {
  const parsed = Number(value ?? DEFAULT_LIMIT)
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT
  return Math.min(Math.floor(parsed), MAX_LIMIT)
}

function matchesSearch(value: unknown, search: string) {
  return String(value ?? '').toLowerCase().includes(search)
}

function compactCollectionCard(data: any) {
  return {
    name: data.name,
    quantity: data.quantity,
    setCode: data.setCode,
    setName: data.setName,
    collectorNumber: data.collectorNumber,
    foil: data.foil,
    binderName: data.binderName,
    typeLine: data.typeLine,
    rarity: data.rarity,
    cmc: data.cmc,
    colors: data.colors ?? [],
    colorIdentity: data.colorIdentity ?? [],
  }
}

function compactDeck(data: any, id?: string) {
  return {
    id: data.id ?? id,
    name: data.name,
    moxfieldUrl: data.moxfieldUrl ?? data.publicUrl,
    cards: (data.cards ?? []).map((card: any) => ({
      name: card.name,
      quantity: card.quantity,
      board: card.board,
      setCode: card.setCode,
      collectorNumber: card.collectorNumber,
    })),
  }
}

async function uidForToken(token: string) {
  if (!token) return null
  const snap = await db.doc(`chatgptTokens/${sha256(token)}`).get()
  if (!snap.exists) return null

  const data = snap.data()
  if (!data?.enabled || typeof data.uid !== 'string') return null

  await snap.ref.set({ lastUsedAt: FieldValue.serverTimestamp() }, { merge: true })
  await db.doc(`users/${data.uid}/settings/chatgpt`).set(
    { lastUsedAt: FieldValue.serverTimestamp() },
    { merge: true }
  )
  return data.uid
}

export const chatgptContext = onRequest(
  { region: 'europe-west6', timeoutSeconds: 60, memory: '256MiB' },
  async (req, res) => {
    setCors(res)

    if (req.method === 'OPTIONS') {
      res.status(204).send('')
      return
    }

    if (req.method !== 'GET') {
      res.status(405).json({ error: 'Method not allowed' })
      return
    }

    const uid = await uidForToken(bearerToken(req))
    if (!uid) {
      res.status(401).json({ error: 'Invalid or missing token.' })
      return
    }

    const include = includeParam(req.query.include)
    const search = String(req.query.search ?? '').trim().toLowerCase()
    const deckId = String(req.query.deckId ?? '').trim()
    const limit = limitParam(req.query.limit)

    const response: { collection?: unknown[]; decks?: unknown[] } = {}

    if (include === 'all' || include === 'collection') {
      const snap = await db.collection(`users/${uid}/cards`).get()
      response.collection = snap.docs
        .map((doc) => compactCollectionCard(doc.data()))
        .filter((card: any) => !search ||
          matchesSearch(card.name, search) ||
          matchesSearch(card.typeLine, search) ||
          matchesSearch(card.binderName, search) ||
          matchesSearch(card.setName, search)
        )
        .slice(0, limit)
    }

    if (include === 'all' || include === 'decks') {
      const readDeckCollection = async (collectionName: string) => {
        if (!deckId) return (await db.collection(`users/${uid}/${collectionName}`).get()).docs
        const snapshot = await db.doc(`users/${uid}/${collectionName}/${deckId}`).get()
        return snapshot.exists ? [snapshot] : []
      }
      const [currentDocs, legacyDocs] = await Promise.all([
        readDeckCollection('decks'),
        readDeckCollection('moxfieldDecks'),
      ])
      const deckMap = new Map<string, any>()
      for (const doc of legacyDocs) deckMap.set(doc.id, compactDeck(doc.data(), doc.id))
      for (const doc of currentDocs) deckMap.set(doc.id, compactDeck(doc.data(), doc.id))

      response.decks = [...deckMap.values()]
        .filter((deck: any) => !search ||
          matchesSearch(deck.name, search) ||
          deck.cards.some((card: any) => matchesSearch(card.name, search))
        )
        .map((deck: any) => ({
          ...deck,
          cards: search
            ? deck.cards.filter((card: any) => matchesSearch(card.name, search))
            : deck.cards,
        }))
        .slice(0, limit)
    }

    res.json(response)
  }
)

export const generateChatgptToken = onCall(
  callableOptions,
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')

    const settingsRef = db.doc(`users/${uid}/settings/chatgpt`)
    const existing = await settingsRef.get()
    const existingHash = existing.data()?.tokenHash
    if (typeof existingHash === 'string') {
      await db.doc(`chatgptTokens/${existingHash}`).delete()
    }

    const token = newToken()
    const tokenHash = sha256(token)
    const data = {
      uid,
      enabled: true,
      createdAt: FieldValue.serverTimestamp(),
    }

    await db.doc(`chatgptTokens/${tokenHash}`).set(data)
    await settingsRef.set({
      enabled: true,
      tokenHash,
      createdAt: FieldValue.serverTimestamp(),
    })

    return { token, tokenHash }
  }
)

export const revokeChatgptToken = onCall(
  callableOptions,
  async (request) => {
    const uid = request.auth?.uid
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')

    const settingsRef = db.doc(`users/${uid}/settings/chatgpt`)
    const existing = await settingsRef.get()
    const tokenHash = existing.data()?.tokenHash
    if (typeof tokenHash === 'string') {
      await db.doc(`chatgptTokens/${tokenHash}`).delete()
    }
    await settingsRef.delete()

    return { ok: true }
  }
)



// The MCP connection adds read-only access without changing the original GPT Action.
// OAuth grants are hashed and tied to an enabled MTG Access Token record, so
// revoke/regenerate also immediately invalidates the MCP connection.
const mcpRecord = (kind: string, hash: string) => db.doc(`chatgptMcpRecords/${kind}_${hash}`)

const mcpStore: Store = {
  async get(kind, hash) {
    const snap = await mcpRecord(kind, hash).get()
    return snap.exists ? snap.data() ?? null : null
  },
  async put(kind, hash, data) {
    await mcpRecord(kind, hash).set({
      ...data,
      ...(typeof data.expires === 'number' ? { cleanupAt: new Date(data.expires) } : {}),
    })
  },
  async take(kind, hash, valid) {
    const ref = mcpRecord(kind, hash)
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const data = snap.data()
      if (!data || !valid(data)) return null
      tx.delete(ref)
      return data
    })
  },
  async parent(hash) {
    const snap = await db.doc(`chatgptTokens/${hash}`).get()
    const data = snap.data()
    if (!data || typeof data.uid !== 'string' || !data.uid || data.uid.includes('/')) return null
    return { uid: data.uid, enabled: data.enabled === true }
  },
  async cards(uid) {
    const snap = await db.collection(`users/${uid}/cards`).get()
    return snap.docs.map(doc => ({ id: doc.id, data: doc.data() }))
  },
  async cardPage(uid, { limit, offset, cursor }) {
    const cards = db.collection(`users/${uid}/cards`)
    const ordered = cards.orderBy(FieldPath.documentId())
    const page = cursor ? ordered.startAfter(cursor) : ordered.offset(Math.min(offset, 2_147_483_647))
    // Count separately so older rows without a quantity are still included.
    const [pageSnapshot, count, sum] = await Promise.all([
      page.limit(limit).get(),
      cards.count().get(),
      cards.aggregate({ totalCopies: AggregateField.sum('quantity') }).get(),
    ])
    return {
      documents: pageSnapshot.docs.map(doc => ({ id: doc.id, data: doc.data() })),
      totalRows: count.data().count,
      totalCopies: sum.data().totalCopies,
    }
  },
  async decks(uid) {
    return readMcpDecks(async collection => {
      const snap = await db.collection(`users/${uid}/${collection}`).get()
      return snap.docs.map(doc => ({ id: doc.id, data: doc.data() }))
    })
  },
  async deck(uid, id) {
    const docs = await readMcpDecks(async collection => {
      const data = (await db.doc(`users/${uid}/${collection}/${id}`).get()).data()
      return data ? [{ id, data }] : []
    })
    return docs[0] ?? null
  },
}

const mcpHandler = createMtgMcpHandler(mcpStore)
export const chatgptMcp = onRequest(
  { region: 'europe-west6', timeoutSeconds: 60, memory: '256MiB', maxInstances: 3 },
  async (req, res) => { await mcpHandler(req, res) }
)
