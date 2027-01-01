import Papa from 'papaparse'
import type { ManaBoxRow, ManaBoxCard } from '../types/manabox'

export function parseManaBoxCSV(csvText: string): ManaBoxCard[] {
  const result = Papa.parse<ManaBoxRow>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  })

  if (result.errors.length) throw new Error('Invalid CSV: ' + result.errors[0].message)
  const required = ['Scryfall ID', 'Name', 'Quantity', 'Binder Name', 'Foil', 'Language']
  if (required.some((field) => !result.meta.fields?.includes(field))) {
    throw new Error('Upload a full ManaBox CSV export with card, binder, quantity, foil and language columns.')
  }
  if (result.data.some((row) => !row['Scryfall ID']?.trim() || !row['Name']?.trim() ||
    !Number.isSafeInteger(Number(row['Quantity'])) || Number(row['Quantity']) <= 0)) {
    throw new Error('The CSV contains an invalid card or quantity. No collection changes were saved.')
  }
  return result.data
    .map((row): ManaBoxCard => ({
      binderName: row['Binder Name'] ?? '',
      name: row['Name'] ?? '',
      setCode: row['Set code'] ?? '',
      setName: row['Set name'] ?? '',
      collectorNumber: row['Collector number'] ?? '',
      foil: row['Foil'] || 'normal',
      rarity: (row['Rarity'] as ManaBoxCard['rarity']) ?? 'common',
      quantity: Number(row['Quantity']),
      manaboxId: row['ManaBox ID'] ?? '',
      scryfallId: row['Scryfall ID'] ?? '',
      purchasePrice: parseFloat(row['Purchase price'] ?? '0') || 0,
      purchaseCurrency: row['Purchase price currency'] ?? 'USD',
      condition: row['Condition'] ?? '',
      language: row['Language'] || 'en',
      addedAt: row['Added'] ?? '',
    }))
}
