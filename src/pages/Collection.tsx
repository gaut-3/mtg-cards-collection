import { useState, useMemo, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, Search, SlidersHorizontal, Upload, X } from 'lucide-react'
import { useAuthContext } from '../components/shared/AuthContext'
import { useCollection } from '../hooks/useCollection'
import { useDecks } from '../hooks/useDecks'
import { CardGridSkeleton, Skeleton } from '../components/shared/LoadingSkeleton'
import { lookupCardsByName, lookupCardsByPrinting } from '../lib/scryfallClient'
import type { EnrichedCard, ScryfallCard } from '../types/scryfall'
import type { SavedDeckCard } from '../types/savedDeck'

const RARITY_ORDER = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 5 }
const COLOR_MAP: Record<string, string> = {
  W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green',
}
const COLOR_FILTER_OPTIONS = [
  ...Object.entries(COLOR_MAP).map(([value, label]) => ({ value, label })),
  { value: 'C', label: 'Colorless' },
]

const RARITY_COLORS: Record<string, string> = {
  common: 'text-gray-400',
  uncommon: 'text-green-400',
  rare: 'text-amber-400',
  mythic: 'text-orange-400',
  special: 'text-pink-400',
  bonus: 'text-pink-400',
}
const CARD_TYPES = [
  'Creature', 'Instant', 'Sorcery', 'Enchantment',
  'Artifact', 'Planeswalker', 'Land', 'Battle',
]
const FORMATS: { label: string; key: string }[] = [
  { label: 'Standard', key: 'standard' },
  { label: 'Pioneer', key: 'pioneer' },
  { label: 'Modern', key: 'modern' },
  { label: 'Legacy', key: 'legacy' },
  { label: 'Vintage', key: 'vintage' },
  { label: 'Commander', key: 'commander' },
  { label: 'Pauper', key: 'pauper' },
]
const FOIL_OPTIONS = [
  { label: 'All', value: '' },
  { label: 'Non-foil', value: 'normal' },
  { label: 'Foil', value: 'foil' },
  { label: 'Etched', value: 'etched' },
]

type SortKey = 'name' | 'price' | 'rarity' | 'cmc' | 'quantity'
type GroupKey = 'none' | 'set' | 'color' | 'rarity' | 'type' | 'binder' | 'cmc'

function deckCardGroup(card: ScryfallCard | undefined, deckName: string, groupBy: GroupKey) {
  switch (groupBy) {
    case 'set': return card?.set_name ?? 'Unknown set'
    case 'color': {
      const identity = card?.color_identity ?? []
      if (identity.length === 0) return 'Colorless'
      if (identity.length > 1) return 'Multicolor'
      return COLOR_MAP[identity[0]] ?? identity[0]
    }
    case 'rarity': return card ? `${card.rarity.charAt(0).toUpperCase()}${card.rarity.slice(1)}` : 'Unknown rarity'
    case 'type': {
      const typeLine = card?.type_line ?? ''
      return CARD_TYPES.find((type) => typeLine.includes(type)) ?? 'Other'
    }
    case 'binder': return `Deck: ${deckName}`
    case 'cmc': return (card?.cmc ?? 0) >= 7 ? '7+' : String(Math.floor(card?.cmc ?? 0))
    default: return ''
  }
}

function matchesColorIdentity(identity: string[], selected: Set<string>, exact: boolean) {
  if (selected.size === 0) return true
  if (selected.has('C')) return selected.size === 1 && identity.length === 0

  const requiredColors = [...selected]
  if (exact) {
    return identity.length === requiredColors.length && requiredColors.every((color) => identity.includes(color))
  }
  return requiredColors.every((color) => identity.includes(color))
}

function excludesColorIdentity(identity: string[], excluded: Set<string>) {
  if (excluded.has('C') && identity.length === 0) return true
  return [...excluded].some((color) => color !== 'C' && identity.includes(color))
}

function deckCardMetadataKey(name: string, setCode?: string, collectorNumber?: string) {
  return setCode && collectorNumber
    ? `printing:${setCode.toLowerCase()}/${collectorNumber.toLowerCase()}`
    : `name:${name.toLowerCase()}`
}

function cardPrice(card: EnrichedCard): number {
  if (card.foil !== 'normal') {
    return parseFloat(card.prices.usd_foil ?? card.prices.usd ?? '0')
  }
  return parseFloat(card.prices.usd ?? '0')
}

function getCardGroup(card: EnrichedCard, groupBy: GroupKey): string {
  switch (groupBy) {
    case 'set': return card.setName
    case 'color': {
      const ci = card.colorIdentity
      if (ci.length === 0) return 'Colorless'
      if (ci.length > 1) return 'Multicolor'
      return COLOR_MAP[ci[0]] ?? ci[0]
    }
    case 'rarity': return card.rarity.charAt(0).toUpperCase() + card.rarity.slice(1)
    case 'type': {
      for (const t of CARD_TYPES) {
        if (card.typeLine.includes(t)) return t
      }
      return 'Other'
    }
    case 'binder': return card.binderName || 'Default'
    case 'cmc': return card.cmc >= 7 ? '7+' : String(Math.floor(card.cmc))
    default: return ''
  }
}

function sortGroups(groups: string[], groupBy: GroupKey): string[] {
  if (groupBy === 'color') {
    const order: string[] = Object.values(COLOR_MAP).concat(['Multicolor', 'Colorless'])
    return groups.sort((a, b) => {
      const ai = order.indexOf(a), bi = order.indexOf(b)
      if (ai === -1 && bi === -1) return a.localeCompare(b)
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    })
  }
  if (groupBy === 'rarity') {
    const order = ['Common', 'Uncommon', 'Rare', 'Mythic', 'Special', 'Bonus']
    return groups.sort((a, b) => order.indexOf(a) - order.indexOf(b))
  }
  if (groupBy === 'cmc') {
    return groups.sort((a, b) => {
      const an = a === '7+' ? 7 : parseInt(a)
      const bn = b === '7+' ? 7 : parseInt(b)
      return an - bn
    })
  }
  return groups.sort()
}

export default function Collection() {
  const { user } = useAuthContext()
  const { cards, loading, loadCollection } = useCollection(user?.uid ?? null)
  const { decks } = useDecks(user?.uid ?? null)
  const [deckCardMetadata, setDeckCardMetadata] = useState<Map<string, ScryfallCard>>(new Map())

  const [search, setSearch] = useState('')
  const [filterColors, setFilterColors] = useState<Set<string>>(new Set())
  const [filterExactColors, setFilterExactColors] = useState<Set<string>>(new Set())
  const [excludedColors, setExcludedColors] = useState<Set<string>>(new Set())
  const [filterRarity, setFilterRarity] = useState('')
  const [filterSets, setFilterSets] = useState<Set<string>>(new Set())
  const [filterType, setFilterType] = useState('')
  const [filterCmcMin, setFilterCmcMin] = useState('')
  const [filterCmcMax, setFilterCmcMax] = useState('')
  const [filterFoil, setFilterFoil] = useState('')
  const [filterFormat, setFilterFormat] = useState('')
  const [filterBinder, setFilterBinder] = useState('')
  const [filterDeck, setFilterDeck] = useState('')
  const [groupBy, setGroupBy] = useState<GroupKey>('none')
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [showFilters, setShowFilters] = useState(false)
  const [selectedCard, setSelectedCard] = useState<EnrichedCard | null>(null)

  useEffect(() => {
    const deckCards = decks.flatMap((deck) => deck.cards)
    if (deckCards.length === 0) {
      setDeckCardMetadata(new Map())
      return
    }

    let cancelled = false
    const names = [...new Set(deckCards.map((card) => card.name))]
    const printings = deckCards.flatMap((card) =>
      card.setCode && card.collectorNumber
        ? [{ setCode: card.setCode, collectorNumber: card.collectorNumber }]
        : []
    )
    Promise.all([lookupCardsByPrinting(printings), lookupCardsByName(names)])
      .then(([printingMetadata, nameMetadata]) => {
        if (cancelled) return
        const metadata = new Map<string, ScryfallCard>()
        for (const card of deckCards) {
          const exactKey = deckCardMetadataKey(card.name, card.setCode, card.collectorNumber)
          const exact = card.setCode && card.collectorNumber
            ? printingMetadata.get(`${card.setCode.toLowerCase()}/${card.collectorNumber.toLowerCase()}`)
            : undefined
          const named = nameMetadata.get(card.name.toLowerCase())
          if (exact ?? named) metadata.set(exactKey, exact ?? named!)
          if (named) metadata.set(deckCardMetadataKey(card.name), named)
        }
        setDeckCardMetadata(metadata)
      })
      .catch((error) => console.warn('Could not load metadata for deck cards.', error))

    return () => { cancelled = true }
  }, [decks])

  const sets = useMemo(
    () => [...new Set([
      ...cards.map((card) => card.setName),
      ...[...deckCardMetadata.values()].map((card) => card.set_name),
    ].filter(Boolean))].sort().map((name) => ({ name })),
    [cards, deckCardMetadata]
  )

  const binders = useMemo(
    () => [...new Set(cards.map((card) => card.binderName).filter(Boolean))].sort(),
    [cards]
  )

  const filtered = useMemo(() => {
    let result = filterDeck ? [] : cards

    if (search) {
      const q = search.toLowerCase()
      result = result.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.typeLine.toLowerCase().includes(q) ||
          c.oracleText.toLowerCase().includes(q)
      )
    }
    result = result.filter((card) =>
      matchesColorIdentity(card.colorIdentity, filterColors, false) &&
      matchesColorIdentity(card.colorIdentity, filterExactColors, true) &&
      !excludesColorIdentity(card.colorIdentity, excludedColors)
    )
    if (filterRarity) {
      result = result.filter((c) => c.rarity === filterRarity)
    }
    if (filterSets.size > 0) {
      result = result.filter((c) => filterSets.has(c.setName))
    }
    if (filterType) {
      result = result.filter((c) => c.typeLine.includes(filterType))
    }
    if (filterCmcMin !== '') {
      result = result.filter((c) => c.cmc >= parseFloat(filterCmcMin))
    }
    if (filterCmcMax !== '') {
      result = result.filter((c) => c.cmc <= parseFloat(filterCmcMax))
    }
    if (filterFoil) {
      result = result.filter((c) => c.foil === filterFoil)
    }
    if (filterFormat) {
      result = result.filter((c) => c.legalities[filterFormat] === 'legal')
    }
    if (filterBinder) {
      result = result.filter((c) => c.binderName === filterBinder)
    }

    result = [...result].sort((a, b) => {
      let cmp = 0
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name)
      else if (sortKey === 'price') cmp = cardPrice(a) - cardPrice(b)
      else if (sortKey === 'rarity')
        cmp = (RARITY_ORDER[a.rarity] ?? 0) - (RARITY_ORDER[b.rarity] ?? 0)
      else if (sortKey === 'cmc') cmp = a.cmc - b.cmc
      else if (sortKey === 'quantity') cmp = a.quantity - b.quantity
      return sortDir === 'asc' ? cmp : -cmp
    })

    return result
  }, [cards, search, filterDeck, filterColors, filterExactColors, excludedColors, filterRarity, filterSets, filterType,
      filterCmcMin, filterCmcMax, filterFoil, filterFormat, filterBinder,
      sortKey, sortDir])

  const filteredDecks = useMemo(() => decks
    .filter((deck) => !filterDeck || deck.id === filterDeck)
    .map((deck) => {
    const query = search.trim().toLowerCase()
    const deckNameMatches = Boolean(query) && deck.name.toLowerCase().includes(query)
    const deckCards = deck.cards
      .map((card, index) => ({
        card,
        index,
        metadata: deckCardMetadata.get(deckCardMetadataKey(card.name, card.setCode, card.collectorNumber))
          ?? deckCardMetadata.get(deckCardMetadataKey(card.name)),
      }))
      .filter(({ card, metadata }) => {
        const searchMatches = [
          card.name,
          metadata?.type_line ?? '',
          metadata?.oracle_text ?? metadata?.card_faces?.[0]?.oracle_text ?? '',
        ].some((value) => value.toLowerCase().includes(query))
        if (query && !deckNameMatches && !searchMatches) return false
        const colorIdentity = metadata?.color_identity ?? []
        if (!matchesColorIdentity(colorIdentity, filterColors, false)) return false
        if (!matchesColorIdentity(colorIdentity, filterExactColors, true)) return false
        if (excludesColorIdentity(colorIdentity, excludedColors)) return false
        if (filterRarity && metadata?.rarity !== filterRarity) return false
        if (filterSets.size > 0 && (!metadata || !filterSets.has(metadata.set_name))) return false
        if (filterType && !metadata?.type_line.includes(filterType)) return false
        if (filterCmcMin !== '' && (metadata?.cmc ?? -1) < parseFloat(filterCmcMin)) return false
        if (filterCmcMax !== '' && (metadata?.cmc ?? Number.POSITIVE_INFINITY) > parseFloat(filterCmcMax)) return false
        if (filterFoil && filterFoil !== 'normal') return false
        if (filterFormat && metadata?.legalities[filterFormat] !== 'legal') return false
        if (filterBinder && filterBinder !== `Deck: ${deck.name}`) return false
        return true
      })
      .sort((a, b) => {
        let cmp = 0
        if (sortKey === 'name') cmp = a.card.name.localeCompare(b.card.name)
        else if (sortKey === 'price') {
          cmp = parseFloat(a.metadata?.prices.usd ?? '0') - parseFloat(b.metadata?.prices.usd ?? '0')
        } else if (sortKey === 'rarity') {
          cmp = (RARITY_ORDER[a.metadata?.rarity ?? 'common'] ?? 0) - (RARITY_ORDER[b.metadata?.rarity ?? 'common'] ?? 0)
        } else if (sortKey === 'cmc') cmp = (a.metadata?.cmc ?? 0) - (b.metadata?.cmc ?? 0)
        else if (sortKey === 'quantity') cmp = a.card.quantity - b.card.quantity
        return sortDir === 'asc' ? cmp : -cmp
      })

    const groups = new Map<string, typeof deckCards>()
    for (const entry of deckCards) {
      const group = deckCardGroup(entry.metadata, deck.name, groupBy)
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group)!.push(entry)
    }
    const groupNames = groupBy === 'none' ? [''] : sortGroups([...groups.keys()], groupBy)
    const groupedCards = groupNames.map((label) => ({
      label,
      cards: groupBy === 'none' ? deckCards : groups.get(label) ?? [],
    }))

    return { ...deck, cards: deckCards, groupedCards }
  }), [
    decks, deckCardMetadata, search, filterDeck, filterColors, filterExactColors, excludedColors, filterRarity, filterSets,
    filterType, filterCmcMin, filterCmcMax, filterFoil, filterFormat,
    filterBinder, sortKey, sortDir, groupBy,
  ])

  const combinedGroups = useMemo(() => {
    type GridEntry =
      | { key: string; source: 'collection'; card: EnrichedCard }
      | { key: string; source: 'deck'; card: SavedDeckCard; metadata?: ScryfallCard; deckName: string }

    const entries: GridEntry[] = [
      ...filtered.map((card) => ({
        key: `collection:${card.scryfallId}`,
        source: 'collection' as const,
        card,
      })),
      ...filteredDecks.flatMap((deck) => deck.cards.map(({ card, index, metadata }) => ({
        key: `deck:${deck.id}:${card.scryfallId ?? card.name}:${index}`,
        source: 'deck' as const,
        card,
        metadata,
        deckName: deck.name,
      }))),
    ]

    const groupByEntry = (entry: GridEntry) => entry.source === 'collection'
      ? getCardGroup(entry.card, groupBy)
      : deckCardGroup(entry.metadata, entry.deckName, groupBy)
    const groups = new Map<string, GridEntry[]>()
    for (const entry of entries) {
      const label = groupByEntry(entry)
      if (!groups.has(label)) groups.set(label, [])
      groups.get(label)!.push(entry)
    }

    const labels = groupBy === 'none' ? [''] : sortGroups([...groups.keys()], groupBy)
    return labels.map((label) => ({
      label,
      cards: (groups.get(label) ?? []).sort((a, b) => {
        const cardName = (entry: GridEntry) => entry.card.name
        const price = (entry: GridEntry) => entry.source === 'collection'
          ? cardPrice(entry.card)
          : parseFloat(entry.metadata?.prices.usd ?? '0')
        const rarity = (entry: GridEntry) => entry.source === 'collection'
          ? entry.card.rarity
          : entry.metadata?.rarity ?? 'common'
        const cmc = (entry: GridEntry) => entry.source === 'collection'
          ? entry.card.cmc
          : entry.metadata?.cmc ?? 0
        const quantity = (entry: GridEntry) => entry.card.quantity

        let cmp = 0
        if (sortKey === 'name') cmp = cardName(a).localeCompare(cardName(b))
        else if (sortKey === 'price') cmp = price(a) - price(b)
        else if (sortKey === 'rarity') cmp = (RARITY_ORDER[rarity(a)] ?? 0) - (RARITY_ORDER[rarity(b)] ?? 0)
        else if (sortKey === 'cmc') cmp = cmc(a) - cmc(b)
        else if (sortKey === 'quantity') cmp = quantity(a) - quantity(b)
        if (cmp === 0 && a.source !== b.source) cmp = a.source === 'collection' ? -1 : 1
        return sortDir === 'asc' ? cmp : -cmp
      }),
    }))
  }, [filtered, filteredDecks, groupBy, sortKey, sortDir])

  const totalUsd = filtered.reduce((s, c) => s + cardPrice(c) * c.quantity, 0)
  const deckCardCount = filteredDecks.reduce((sum, deck) => sum + deck.cards.length, 0)
  const displayedCardCount = filtered.length + deckCardCount

  const activeFilterChips = [
    ...[...filterColors].map((value) => ({
      key: `contains-${value}`,
      label: `Contains ${COLOR_FILTER_OPTIONS.find((color) => color.value === value)?.label ?? value}`,
      onRemove: () => setFilterColors((previous) => new Set([...previous].filter((color) => color !== value))),
    })),
    ...[...filterExactColors].map((value) => ({
      key: `exact-${value}`,
      label: `Exact · ${COLOR_FILTER_OPTIONS.find((color) => color.value === value)?.label ?? value}`,
      onRemove: () => setFilterExactColors((previous) => new Set([...previous].filter((color) => color !== value))),
    })),
    ...[...excludedColors].map((value) => ({
      key: `exclude-${value}`,
      label: `Exclude ${COLOR_FILTER_OPTIONS.find((color) => color.value === value)?.label ?? value}`,
      onRemove: () => setExcludedColors((previous) => new Set([...previous].filter((color) => color !== value))),
    })),
    ...(filterRarity ? [{ key: 'rarity', label: `Rarity · ${filterRarity}`, onRemove: () => setFilterRarity('') }] : []),
    ...[...filterSets].map((set) => ({
      key: `set-${set}`,
      label: `Set · ${set}`,
      onRemove: () => setFilterSets((previous) => new Set([...previous].filter((name) => name !== set))),
    })),
    ...(filterType ? [{ key: 'type', label: `Type · ${filterType}`, onRemove: () => setFilterType('') }] : []),
    ...(filterCmcMin !== '' ? [{ key: 'cmc-min', label: `CMC ≥ ${filterCmcMin}`, onRemove: () => setFilterCmcMin('') }] : []),
    ...(filterCmcMax !== '' ? [{ key: 'cmc-max', label: `CMC ≤ ${filterCmcMax}`, onRemove: () => setFilterCmcMax('') }] : []),
    ...(filterFoil ? [{
      key: 'finish',
      label: `Finish · ${FOIL_OPTIONS.find((option) => option.value === filterFoil)?.label ?? filterFoil}`,
      onRemove: () => setFilterFoil(''),
    }] : []),
    ...(filterFormat ? [{
      key: 'format',
      label: `Format · ${FORMATS.find((format) => format.key === filterFormat)?.label ?? filterFormat}`,
      onRemove: () => setFilterFormat(''),
    }] : []),
    ...(filterBinder ? [{ key: 'binder', label: `Binder · ${filterBinder}`, onRemove: () => setFilterBinder('') }] : []),
    ...(filterDeck ? [{
      key: 'deck',
      label: `Deck · ${decks.find((deck) => deck.id === filterDeck)?.name ?? 'Selected deck'}`,
      onRemove: () => setFilterDeck(''),
    }] : []),
  ]
  const activeFilterCount = activeFilterChips.length

  const clearAll = () => {
    setSearch('')
    setFilterColors(new Set())
    setFilterExactColors(new Set())
    setExcludedColors(new Set())
    setFilterRarity('')
    setFilterSets(new Set())
    setFilterType('')
    setFilterCmcMin('')
    setFilterCmcMax('')
    setFilterFoil('')
    setFilterFormat('')
    setFilterBinder('')
    setFilterDeck('')
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="rounded-3xl border border-white/[.07] bg-white/[.025] p-6 sm:p-8">
          <Skeleton className="h-3 w-24 rounded-full" />
          <Skeleton className="mt-4 h-9 w-56 max-w-full rounded-lg" />
          <Skeleton className="mt-3 h-4 w-80 max-w-full rounded-full" />
        </div>
        <CardGridSkeleton count={12} />
      </div>
    )
  }

  if (cards.length === 0 && decks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-4">
        <p className="text-gray-400">No cards yet. Import your ManaBox collection to get started.</p>
        <Link
          to="/upload"
          className="flex items-center gap-2 bg-violet-600 hover:bg-violet-500 text-white px-5 py-2.5 rounded-lg text-sm font-medium transition"
        >
          <Upload className="w-4 h-4" />
          Upload CSV
        </Link>
      </div>
    )
  }

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('asc') }
  }

  const selectClass = "bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-violet-500"

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="relative isolate overflow-hidden rounded-3xl border border-white/[.07] bg-gradient-to-br from-[#151321] via-[#11121a] to-[#10141a] p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-28 -z-10 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[.2em] text-violet-200/70">Your library</p>
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Collection</h1>
            <p className="mt-2 text-sm text-slate-400">
              <span className="font-medium text-slate-200">{filtered.length}</span> owned
              <span className="mx-2 text-slate-600">/</span>
              <span className="font-medium text-amber-200">{deckCardCount}</span> deck cards
              <span className="mx-2 text-slate-600">/</span>
              <span className="font-medium text-emerald-300">${totalUsd.toFixed(2)}</span> owned value
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => loadCollection(true)}
              disabled={loading}
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.045] px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:border-white/20 hover:bg-white/[.08] disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link
              to="/upload"
              className="flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-950/30 transition hover:bg-violet-400"
            >
              <Upload className="w-4 h-4" />
              Import cards
            </Link>
          </div>
        </div>
      </div>

      {/* Search + filter bar */}
      <div className="flex gap-2 rounded-2xl border border-white/[.07] bg-white/[.025] p-2">
        <div className="flex-1 relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search names, types, or rules text…"
            className="w-full rounded-xl border border-transparent bg-transparent py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-600 transition focus:border-violet-300/15 focus:bg-white/[.035] focus:outline-none"
          />
        </div>
        <button
          onClick={() => setShowFilters((v) => !v)}
          className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm transition ${
            showFilters
              ? 'bg-violet-400/10 text-violet-200 ring-1 ring-inset ring-violet-300/20'
              : 'text-slate-400 hover:bg-white/[.06] hover:text-white'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          Filters
          {activeFilterCount > 0 && (
            <span className="ml-1 bg-violet-600 text-white text-xs rounded-full w-4 h-4 flex items-center justify-center font-bold">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {showFilters && (
        <div className="flex flex-wrap gap-5 rounded-2xl border border-white/[.07] bg-[#101118]/90 p-4 shadow-xl shadow-black/10 backdrop-blur-sm sm:p-5">

          {/* Contains all selected colors */}
          <div className="min-w-56">
            <label className="block text-xs text-gray-500 mb-1">Contains all colors</label>
            <div className="flex flex-wrap gap-1">
              {COLOR_FILTER_OPTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  onClick={() => setFilterColors((prev) => {
                    const next = new Set(prev)
                    if (next.has(value)) next.delete(value)
                    else next.add(value)
                    return next
                  })}
                  className={`px-2 py-1 rounded-md text-xs transition ${
                    filterColors.has(value)
                      ? 'bg-violet-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                  aria-pressed={filterColors.has(value)}
                >
                  {label}
                </button>
              ))}
              {filterColors.size > 0 && (
                <button onClick={() => setFilterColors(new Set())} className="px-2 py-1 text-xs text-gray-500 hover:text-white">
                  Clear
                </button>
              )}
            </div>
            <p className="text-gray-600 text-xs mt-1">Cards may also have other colors.</p>
          </div>

          {/* Exact color identity */}
          <div className="min-w-56">
            <label className="block text-xs text-gray-500 mb-1">Exact color identity</label>
            <div className="flex flex-wrap gap-1">
              {COLOR_FILTER_OPTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  onClick={() => setFilterExactColors((prev) => {
                    const next = new Set(prev)
                    if (next.has(value)) next.delete(value)
                    else next.add(value)
                    return next
                  })}
                  className={`px-2 py-1 rounded-md text-xs transition ${
                    filterExactColors.has(value)
                      ? 'bg-violet-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                  aria-pressed={filterExactColors.has(value)}
                >
                  {label}
                </button>
              ))}
              {filterExactColors.size > 0 && (
                <button onClick={() => setFilterExactColors(new Set())} className="px-2 py-1 text-xs text-gray-500 hover:text-white">
                  Clear
                </button>
              )}
            </div>
            <p className="text-gray-600 text-xs mt-1">Only the selected colors; White + Blue matches exactly WU.</p>
          </div>

          {/* Excluded colors */}
          <div className="min-w-56">
            <label className="block text-xs text-gray-500 mb-1">Exclude colors</label>
            <div className="flex flex-wrap gap-1">
              {COLOR_FILTER_OPTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  onClick={() => setExcludedColors((prev) => {
                    const next = new Set(prev)
                    if (next.has(value)) next.delete(value)
                    else next.add(value)
                    return next
                  })}
                  className={`px-2 py-1 rounded-md text-xs transition ${
                    excludedColors.has(value)
                      ? 'bg-red-700 text-white'
                      : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                  aria-pressed={excludedColors.has(value)}
                >
                  {label}
                </button>
              ))}
              {excludedColors.size > 0 && (
                <button onClick={() => setExcludedColors(new Set())} className="px-2 py-1 text-xs text-gray-500 hover:text-white">
                  Clear
                </button>
              )}
            </div>
            <p className="text-gray-600 text-xs mt-1">Hides cards containing any selected color.</p>
          </div>

          {/* Rarity */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Rarity</label>
            <select value={filterRarity} onChange={(e) => setFilterRarity(e.target.value)} className={selectClass}>
              <option value="">All</option>
              {['common', 'uncommon', 'rare', 'mythic'].map((r) => (
                <option key={r} value={r}>{r.charAt(0).toUpperCase() + r.slice(1)}</option>
              ))}
            </select>
          </div>

          {/* Type */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Card type</label>
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className={selectClass}>
              <option value="">All</option>
              {CARD_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          {/* CMC range */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">CMC</label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                value={filterCmcMin}
                onChange={(e) => setFilterCmcMin(e.target.value)}
                placeholder="Min"
                className={`${selectClass} w-16 text-center`}
              />
              <span className="text-gray-600 text-xs">to</span>
              <input
                type="number"
                min={0}
                value={filterCmcMax}
                onChange={(e) => setFilterCmcMax(e.target.value)}
                placeholder="Max"
                className={`${selectClass} w-16 text-center`}
              />
            </div>
          </div>

          {/* Foil */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Finish</label>
            <div className="flex gap-1">
              {FOIL_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  onClick={() => setFilterFoil(o.value)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    filterFoil === o.value
                      ? 'bg-violet-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Format legality */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Format legal in</label>
            <select value={filterFormat} onChange={(e) => setFilterFormat(e.target.value)} className={selectClass}>
              <option value="">All</option>
              {FORMATS.map((f) => (
                <option key={f.key} value={f.key}>{f.label}</option>
              ))}
            </select>
          </div>

          {/* Binder */}
          {binders.length > 1 && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Binder</label>
              <select value={filterBinder} onChange={(e) => {
                setFilterBinder(e.target.value)
                setFilterDeck('')
              }} className={selectClass}>
                <option value="">All</option>
                {binders.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
          )}

          {/* Saved deck */}
          {decks.length > 0 && (
            <div>
              <label className="block text-xs text-gray-500 mb-1">Deck</label>
              <select value={filterDeck} onChange={(e) => {
                setFilterDeck(e.target.value)
                setFilterBinder('')
              }} className={selectClass}>
                <option value="">All decks</option>
                {decks.map((deck) => (
                  <option key={deck.id} value={deck.id}>{deck.name}</option>
                ))}
              </select>
              <p className="mt-1 text-gray-600 text-xs">Show cards from one saved deck.</p>
            </div>
          )}

          {/* Sets */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-gray-500">
                Sets{filterSets.size > 0 && (
                  <span className="ml-1 text-violet-400">({filterSets.size} selected)</span>
                )}
              </label>
              {filterSets.size > 0 && (
                <button onClick={() => setFilterSets(new Set())} className="text-xs text-gray-600 hover:text-white transition">
                  Clear
                </button>
              )}
            </div>
            <select
              multiple
              size={5}
              value={[...filterSets]}
              onChange={(e) => {
                setFilterSets(new Set(Array.from(e.target.selectedOptions).map((o) => o.value)))
              }}
              className={`${selectClass} w-52`}
            >
              {sets.map((s) => (
                <option key={s.name} value={s.name}>{s.name}</option>
              ))}
            </select>
            <p className="text-gray-600 text-xs mt-1">Ctrl+click to select multiple</p>
          </div>

          {/* Sort */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Sort by</label>
            <div className="flex gap-1 flex-wrap">
              {(['name', 'price', 'rarity', 'cmc', 'quantity'] as SortKey[]).map((k) => (
                <button
                  key={k}
                  onClick={() => toggleSort(k)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    sortKey === k
                      ? 'bg-violet-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  {k}{sortKey === k ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                </button>
              ))}
            </div>
          </div>

          {/* Group by */}
          <div>
            <label className="block text-xs text-gray-500 mb-1">Group by</label>
            <div className="flex gap-1 flex-wrap">
              {(['none', 'set', 'rarity', 'color', 'type', 'binder', 'cmc'] as GroupKey[]).map((k) => (
                <button
                  key={k}
                  onClick={() => setGroupBy(k)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    groupBy === k
                      ? 'bg-violet-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  {k === 'none' ? 'None' : k.charAt(0).toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>
          </div>

        </div>
      )}

      {activeFilterChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-500">Active filters</span>
          {activeFilterChips.map((chip) => (
            <button
              key={chip.key}
              onClick={chip.onRemove}
              aria-label={`Remove filter: ${chip.label}`}
              title={`Remove ${chip.label}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-violet-300/15 bg-violet-300/[.07] px-2.5 py-1 text-xs text-violet-100 transition hover:border-violet-200/30 hover:bg-violet-300/[.13]"
            >
              <span className="truncate">{chip.label}</span>
              <X className="h-3 w-3 shrink-0 text-violet-300/70" />
            </button>
          ))}
          <button
            onClick={clearAll}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-slate-400 transition hover:bg-white/[.06] hover:text-white"
          >
            <X className="h-3 w-3" /> Clear all
          </button>
        </div>
      )}

      <div className="flex justify-end mb-3">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/10 bg-amber-200/[.04] px-2.5 py-1 text-[10px] font-medium uppercase tracking-wide text-amber-200">
          <span className="w-3 h-3 rounded border-2 border-amber-400" /> Deck card
        </span>
      </div>

      {/* Owned and deck cards share the same searchable, filterable grid. */}
      {combinedGroups.map(({ label, cards: groupCards }) => (
        <div key={label || '__all'} className="mb-6">
          {/* Group header */}
          {groupBy !== 'none' && (
            <div className="flex items-center gap-3 mb-3">
              <span className="text-white font-semibold text-sm">{label}</span>
              <div className="flex-1 h-px bg-gray-800" />
              <span className="text-gray-600 text-xs shrink-0">{groupCards.length} cards</span>
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            {groupCards.map((entry) => (
              entry.source === 'collection' ? (
                <CardTile key={entry.key} card={entry.card} onClick={() => setSelectedCard(entry.card)} />
              ) : (
                <DeckCardTile
                  key={entry.key}
                  card={entry.card}
                  metadata={entry.metadata}
                  deckName={entry.deckName}
                />
              )
            ))}
          </div>
        </div>
      ))}

      {displayedCardCount === 0 && (
        <div className="text-center py-16 text-gray-500">No cards match your filters.</div>
      )}

      {/* Card detail modal */}
      {selectedCard && (
        <CardModal card={selectedCard} onClose={() => setSelectedCard(null)} />
      )}
    </div>
  )
}

function CardTile({ card, onClick }: { card: EnrichedCard; onClick: () => void }) {
  const img = card.imageUris?.normal
  const price = cardPrice(card)

  return (
    <div
      onClick={onClick}
      className="group cursor-pointer overflow-hidden rounded-2xl border border-white/[.08] bg-[#11121a] shadow-lg shadow-black/10 transition duration-300 hover:-translate-y-1 hover:border-violet-300/30 hover:shadow-xl hover:shadow-violet-950/25"
    >
      {img ? (
        <img
          src={img}
          alt={card.name}
          loading="lazy"
          className="w-full object-cover aspect-[5/7] group-hover:scale-105 transition duration-300"
        />
      ) : (
          <div className="flex aspect-[5/7] w-full items-center justify-center bg-white/[.035] p-2 text-center text-xs text-slate-600">
          {card.name}
        </div>
      )}
      <div className="p-2.5">
        <p className={`mb-1 text-[9px] font-bold uppercase tracking-[.14em] truncate ${RARITY_COLORS[card.rarity] ?? 'text-gray-300'}`}>
          {card.rarity}
        </p>
        <p className="truncate text-xs font-semibold text-slate-100">{card.name}</p>
        <div className="mt-2 flex items-center justify-between border-t border-white/[.06] pt-2">
          <span className="text-xs text-slate-500">Owned ×{card.quantity}</span>
          <span className="text-xs font-semibold text-emerald-300">${price.toFixed(2)}</span>
        </div>
      </div>
    </div>
  )
}

function DeckCardTile({ card, metadata, deckName }: {
  card: SavedDeckCard
  metadata?: ScryfallCard
  deckName: string
}) {
  const imageUri = card.imageUriNormal ?? metadata?.image_uris?.normal ?? metadata?.card_faces?.[0]?.image_uris?.normal
  const scryfallId = card.scryfallId ?? metadata?.id

  return (
    <div className="group overflow-hidden rounded-2xl border-2 border-amber-400/60 bg-[#11121a] shadow-lg shadow-amber-950/20 transition duration-300 hover:-translate-y-1 hover:border-amber-300/80">
      {scryfallId && imageUri ? (
        <a href={`https://scryfall.com/card/${scryfallId}`} target="_blank" rel="noopener noreferrer">
          <img
            src={imageUri}
            alt={card.name}
            loading="lazy"
            className="w-full object-cover aspect-[5/7] group-hover:scale-105 transition duration-300"
          />
        </a>
      ) : (
        <div className="flex aspect-[5/7] w-full items-center justify-center bg-white/[.035] p-2 text-center text-xs text-slate-500">
          {card.name}
        </div>
      )}
      <div className="p-2.5">
        <span className="inline-flex max-w-full truncate rounded-md bg-amber-400/10 px-1.5 py-1 text-[9px] font-bold uppercase tracking-wide text-amber-200" title={`Deck · ${deckName}`}>
          Deck · {deckName}
        </span>
        <p className="mt-1.5 truncate text-xs font-semibold text-slate-100" title={card.name}>{card.name}</p>
        <div className="mt-2 flex items-center justify-between border-t border-white/[.06] pt-2">
          {card.board === 'commander' && <span className="text-violet-300 text-[10px]">Commander</span>}
          <span className="ml-auto text-gray-400 text-xs">×{card.quantity}</span>
        </div>
      </div>
    </div>
  )
}

function CardModal({ card, onClose }: { card: EnrichedCard; onClose: () => void }) {
  const price = cardPrice(card)

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#11121a] shadow-2xl sm:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {card.imageUris?.normal && (
          <div className="flex shrink-0 items-center justify-center bg-black/20 p-2 sm:w-64">
            <img src={card.imageUris.normal} alt={card.name} className="max-h-[34dvh] w-auto max-w-full rounded-xl object-contain sm:max-h-none sm:w-full" />
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-5">
          <div>
            <h2 className="text-white font-bold text-lg leading-tight">{card.name}</h2>
            <p className="text-gray-400 text-sm">{card.typeLine}</p>
          </div>

          {card.oracleText && (
            <p className="text-gray-300 text-sm leading-relaxed border-l-2 border-gray-700 pl-3">
              {card.oracleText}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 text-sm">
            <Stat label="Set" value={`${card.setName} (${card.setCode.toUpperCase()})`} />
            <Stat label="Collector #" value={card.collectorNumber} />
            <Stat label="CMC" value={String(card.cmc)} />
            <Stat label="Rarity" value={card.rarity.charAt(0).toUpperCase() + card.rarity.slice(1)} />
            <Stat label="Quantity" value={`×${card.quantity}`} />
            <Stat label="Condition" value={card.condition || '—'} />
            <Stat label="Foil" value={card.foil !== 'normal' ? card.foil : 'No'} />
            <Stat label="Language" value={card.language.toUpperCase()} />
            <Stat label="Binder" value={card.binderName || '—'} />
          </div>

          <div className="flex gap-4 text-sm">
            <div>
              <p className="text-gray-500 text-xs">USD</p>
              <p className="text-green-400 font-semibold">${price.toFixed(2)}</p>
            </div>
            {card.prices.eur && (
              <div>
                <p className="text-gray-500 text-xs">EUR</p>
                <p className="text-blue-400 font-semibold">€{parseFloat(card.prices.eur).toFixed(2)}</p>
              </div>
            )}
            <div>
              <p className="text-gray-500 text-xs">Paid (CHF)</p>
              <p className="text-gray-300 font-semibold">CHF {card.purchasePrice.toFixed(2)}</p>
            </div>
          </div>

          <div className="flex gap-2 flex-wrap mt-auto pt-2">
            <a href={card.scryfallUri} target="_blank" rel="noopener noreferrer"
              className="text-xs bg-gray-800 hover:bg-gray-700 text-gray-300 px-3 py-1.5 rounded-lg transition">
              Scryfall
            </a>
            {card.purchaseUris?.tcgplayer && (
              <a href={card.purchaseUris.tcgplayer} target="_blank" rel="noopener noreferrer"
                className="text-xs bg-gray-800 hover:bg-gray-700 text-gray-300 px-3 py-1.5 rounded-lg transition">
                TCGPlayer
              </a>
            )}
            {card.purchaseUris?.cardmarket && (
              <a href={card.purchaseUris.cardmarket} target="_blank" rel="noopener noreferrer"
                className="text-xs bg-gray-800 hover:bg-gray-700 text-gray-300 px-3 py-1.5 rounded-lg transition">
                CardMarket
              </a>
            )}
          </div>
        </div>

        <button onClick={onClose} className="absolute top-3 right-3 text-gray-500 hover:text-white transition">
          <X className="w-5 h-5" />
        </button>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-gray-500 text-xs">{label}</p>
      <p className="text-white text-xs font-medium">{value}</p>
    </div>
  )
}
