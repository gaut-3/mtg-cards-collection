import type { ManaBoxCard } from '../types/manabox'

// This is a physical inventory entry, not a Scryfall printing. Include the
// stored lot metadata so different conditions, prices and acquisition dates
// are not silently overwritten either. Encoding makes it safe as a document ID.
type Lot = Pick<ManaBoxCard, 'scryfallId' | 'binderName' | 'foil' | 'language' |
  'condition' | 'purchasePrice' | 'purchaseCurrency' | 'addedAt' | 'manaboxId'>

export function inventoryKey(card: Lot): string {
  return 'inv:' + encodeURIComponent(JSON.stringify([
    card.scryfallId, card.binderName, card.foil, card.language,
    card.condition, card.purchasePrice, card.purchaseCurrency, card.addedAt, card.manaboxId,
  ]))
}

export function mergeInventoryLots<T extends ManaBoxCard>(cards: T[]): T[] {
  const lots = new Map<string, T>()
  for (const card of cards) {
    const key = inventoryKey(card)
    const existing = lots.get(key)
    if (existing) existing.quantity += card.quantity
    else lots.set(key, { ...card })
  }
  return [...lots.values()]
}

// Full exports are authoritative snapshots, not additive imports.
export function obsoleteInventoryIds(existingIds: string[], nextCards: Lot[]): string[] {
  const nextIds = new Set(nextCards.map(inventoryKey))
  return existingIds.filter((id) => !nextIds.has(id))
}
