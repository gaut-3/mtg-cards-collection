import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseManaBoxCSV } from '../src/lib/manaboxParser.ts'
import { enrichCollection } from '../src/lib/scryfallClient.ts'
import { inventoryKey, mergeInventoryLots, obsoleteInventoryIds } from '../src/lib/inventory.ts'
import { buildDeckDiff } from '../src/lib/deckMatcher.ts'
import { findCommanders } from '../src/lib/deckBuilder.ts'

const base = {
  scryfallId: 'printing-1', manaboxId: '1', name: 'Test Card',
  binderName: 'Binder A', setCode: 'TST', setName: 'Test', collectorNumber: '1',
  foil: 'normal', rarity: 'common', quantity: 2, purchasePrice: 1,
  purchaseCurrency: 'CHF', condition: 'near_mint', language: 'en', addedAt: '',
}
const sample = [
  base, { ...base, binderName: 'Binder B/with slash', quantity: 3 },
  { ...base, foil: 'foil', quantity: 1 }, { ...base, language: 'de', quantity: 1 },
  { ...base, condition: 'played', quantity: 1 },
  { ...base, purchasePrice: 2, quantity: 1 }, { ...base, quantity: 1 },
]

function mockScryfall(cards, t, skipId) {
  const byId = new Map(cards.map((c) => [c.scryfallId, c]))
  let fetchCount = 0
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const ids = JSON.parse(options.body).identifiers
    if (!ids[0]?.id) return new Response(JSON.stringify({ data: [] }))
    fetchCount += ids.length
    return new Response(JSON.stringify({ data: ids.filter(({ id }) => id !== skipId).map(({ id }) => {
      const c = byId.get(id)
      return { id, name: c.name, set: c.setCode, set_name: c.setName, collector_number: c.collectorNumber,
        rarity: c.rarity, cmc: 0, type_line: 'Legendary Creature', color_identity: [],
        prices: {}, legalities: { commander: 'legal' }, scryfall_uri: '', released_at: '' }
    }) }))
  })
  return () => fetchCount
}

test('enrichment fetches once per printing and preserves physical lots', async (t) => {
  const count = mockScryfall(sample, t)
  const enriched = await enrichCollection(sample)
  assert.equal(count(), 1)
  assert.equal(enriched.length, 6)
  assert.equal(enriched.reduce((n, c) => n + c.quantity, 0), 10)
  assert.equal(enriched[0].quantity, 3)
  assert.equal(sample[0].quantity, 2)
  assert.equal(enriched.find((c) => c.foil === 'foil').quantity, 1)
  assert.equal(enriched.find((c) => c.binderName.startsWith('Binder B')).quantity, 3)
  assert.equal(new Set(enriched.map(inventoryKey)).size, 6)
  assert.ok(enriched.every((c) => !inventoryKey(c).includes('/')))
  assert.equal(findCommanders(enriched).length, 1)
  const diff = await buildDeckDiff([{ name: base.name, quantity: 10 }], enriched)
  assert.equal(diff.missing.length, 0)
  assert.equal(diff.owned[0].haveQuantity, 10)
})

test('snapshot replacement removes legacy and deleted inventory entries, is idempotent', () => {
  const lots = mergeInventoryLots(sample)
  const ids = lots.map(inventoryKey)
  assert.deepEqual(obsoleteInventoryIds([base.scryfallId, ...ids], lots), [base.scryfallId])
  assert.deepEqual(obsoleteInventoryIds(ids, lots), [])
  assert.deepEqual(obsoleteInventoryIds(ids, lots.slice(1)), [ids[0]])
})

test('missing Scryfall result aborts the import before saving', async (t) => {
  mockScryfall(sample, t, base.scryfallId)
  await assert.rejects(enrichCollection(sample), /No collection changes were saved/)
})

test('invalid or incomplete CSV fails instead of replacing the collection', () => {
  assert.throws(() => parseManaBoxCSV('Name,Quantity\nTest,2'), /full ManaBox/)
  assert.throws(() => parseManaBoxCSV('Scryfall ID,Name,Quantity,Binder Name,Foil,Language\na,Test,0,B,normal,en'), /invalid card or quantity/)
})

// Optional private export regression; the CSV is never checked into the repo.
if (process.env.MANABOX_TEST_CSV) {
  test('full export retains every inventory lot, binder, finish and quantity', async (t) => {
    const rows = parseManaBoxCSV(readFileSync(process.env.MANABOX_TEST_CSV, 'utf8'))
    const count = mockScryfall(rows, t)
    const enriched = await enrichCollection(rows)
    const quantities = (list) => {
      const result = new Map()
      for (const c of list) result.set(inventoryKey(c), (result.get(inventoryKey(c)) ?? 0) + c.quantity)
      return [...result.entries()].sort(([a], [b]) => a.localeCompare(b))
    }
    assert.deepEqual(quantities(enriched), quantities(rows))
    assert.equal(count(), new Set(rows.map((c) => c.scryfallId)).size)
    console.log({ csvRows: rows.length, inventoryEntries: enriched.length, copies: enriched.reduce((n, c) => n + c.quantity, 0), uniquePrintings: count(), binders: new Set(enriched.map((c) => c.binderName)).size })
  })
}
