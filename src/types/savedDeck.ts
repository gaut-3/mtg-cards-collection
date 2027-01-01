export type SavedDeckBoard = 'commander' | 'mainboard' | 'sideboard' | 'companion'

export interface SavedDeckCard {
  name: string
  quantity: number
  board: SavedDeckBoard
  setCode?: string
  collectorNumber?: string
  scryfallId?: string
  imageUriNormal?: string
}

export interface SavedDeck {
  id: string
  name: string
  format?: string
  deckText: string
  cards: SavedDeckCard[]
  syncedAt: string
  /** Present only on records loaded from the legacy Moxfield import collection. */
  publicUrl?: string
  /** Optional external reference for ManaBox-imported decks. */
  moxfieldUrl?: string
  legacyMoxfield?: boolean
}
