import { useMemo, useState } from 'react'
import type { ChangeEvent } from 'react'
import { ArrowUpRight, BookOpen, Check, ChevronDown, Copy, ExternalLink, Layers, Loader2, Pencil, Plus, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react'
import { useAuthContext } from '../components/shared/AuthContext'
import { CardGridSkeleton, Skeleton } from '../components/shared/LoadingSkeleton'
import { useDecks } from '../hooks/useDecks'
import type { SavedDeck, SavedDeckCard } from '../types/savedDeck'

const MANA_BOX_EXAMPLE = `// COMMANDER
1 Commander Name (SET) 123

1 Sol Ring (CMM) 396
1 Command Tower (LTC) 301`

const FORMATS = ['Commander', 'Standard', 'Pioneer', 'Modern', 'Legacy', 'Pauper', 'Other']
const BOARD_ORDER: SavedDeckCard['board'][] = ['commander', 'companion', 'mainboard', 'sideboard']

function boardLabel(board: SavedDeckCard['board']) {
  return board === 'mainboard' ? 'Main deck' : board.charAt(0).toUpperCase() + board.slice(1)
}

function editableDeckText(deck: SavedDeck) {
  if (!deck.legacyMoxfield) return deck.deckText
  return BOARD_ORDER.map((board) => {
    const cards = deck.cards.filter((card) => card.board === board)
    if (cards.length === 0) return ''
    const header = board === 'mainboard' ? 'MAINBOARD' : board.toUpperCase()
    const lines = cards.map((card) => {
      const printing = card.setCode && card.collectorNumber
        ? ` (${card.setCode.toUpperCase()}) ${card.collectorNumber}`
        : ''
      return `${card.quantity} ${card.name}${printing}`
    })
    return `// ${header}\n${lines.join('\n')}`
  }).filter(Boolean).join('\n\n')
}

function matchesDeck(deck: SavedDeck, query: string) {
  const normalized = query.trim().toLowerCase()
  return !normalized || deck.name.toLowerCase().includes(normalized) ||
    deck.cards.some((card) => card.name.toLowerCase().includes(normalized))
}

function safeMoxfieldUrl(value?: string) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && ['moxfield.com', 'www.moxfield.com'].includes(url.hostname) && url.pathname.startsWith('/decks/')
      ? url.toString()
      : undefined
  } catch {
    return undefined
  }
}

function DeckCardGrid({ cards }: { cards: SavedDeckCard[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
      {cards.map((card, index) => (
        <article key={`${card.name}-${card.setCode}-${card.collectorNumber}-${index}`} className="group min-w-0 overflow-hidden rounded-2xl border border-white/[.07] bg-black/20 transition hover:-translate-y-0.5 hover:border-violet-200/20">
          {card.imageUriNormal ? (
            <img src={card.imageUriNormal} alt={card.name} loading="lazy" className="aspect-[5/7] w-full object-cover" />
          ) : (
            <div className="flex aspect-[5/7] items-center justify-center p-3 text-center text-xs text-slate-500">{card.name}</div>
          )}
          <div className="p-2.5">
            <p className="truncate text-xs font-medium text-slate-100" title={card.name}>{card.name}</p>
            <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-slate-500">
              <span className="truncate">{card.setCode && card.collectorNumber ? `${card.setCode.toUpperCase()} · ${card.collectorNumber}` : boardLabel(card.board)}</span>
              <span className="shrink-0">×{card.quantity}</span>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}

function EditDeckForm({ deck, saving, onSave, onCancel }: {
  deck: SavedDeck
  saving: boolean
  onSave: (name: string, format: string, deckText: string, moxfieldUrl: string) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(deck.name)
  const [format, setFormat] = useState(deck.format ?? '')
  const [deckText, setDeckText] = useState(editableDeckText(deck))
  const [moxfieldUrl, setMoxfieldUrl] = useState(deck.moxfieldUrl ?? deck.publicUrl ?? '')

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-violet-200/10 bg-violet-300/[.035] p-3 sm:p-4">
      <input value={name} onChange={(event) => setName(event.target.value)} aria-label="Deck name" placeholder="Deck name" className="w-full rounded-xl border border-white/[.08] bg-black/20 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-300/30 focus:outline-none" />
      <select value={format} onChange={(event) => setFormat(event.target.value)} aria-label="Deck format" className="w-full rounded-xl border border-white/[.08] bg-[#11121a] px-3 py-2.5 text-sm text-white focus:border-violet-300/30 focus:outline-none sm:w-auto">
        <option value="">No format</option>
        {FORMATS.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <input type="url" value={moxfieldUrl} onChange={(event) => setMoxfieldUrl(event.target.value)} aria-label="Optional Moxfield deck URL" placeholder="Optional Moxfield deck URL" className="w-full rounded-xl border border-white/[.08] bg-black/20 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-300/30 focus:outline-none" />
      <textarea value={deckText} onChange={(event) => setDeckText(event.target.value)} rows={12} aria-label="ManaBox deck export" className="w-full resize-y rounded-xl border border-white/[.08] bg-black/20 px-3 py-3 font-mono text-xs leading-5 text-white focus:border-violet-300/30 focus:outline-none" />
      <div className="flex flex-wrap gap-2">
        <button onClick={() => onSave(name, format, deckText, moxfieldUrl)} disabled={saving || !name.trim() || !deckText.trim()} className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-400 disabled:opacity-50">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? 'Saving…' : 'Save changes'}
        </button>
        <button onClick={onCancel} className="rounded-xl border border-white/10 bg-white/[.045] px-4 py-2.5 text-sm text-slate-300 transition hover:bg-white/[.08]">Cancel</button>
      </div>
    </div>
  )
}

export default function MyDecks() {
  const { user } = useAuthContext()
  const { decks, loading, syncing, error, importFromText, updateDeck, removeDeck, refresh } = useDecks(user?.uid ?? null)
  const [showImport, setShowImport] = useState(false)
  const [deckName, setDeckName] = useState('')
  const [format, setFormat] = useState('Commander')
  const [deckText, setDeckText] = useState('')
  const [moxfieldUrl, setMoxfieldUrl] = useState('')
  const [selectedFileName, setSelectedFileName] = useState('')
  const [fileError, setFileError] = useState('')
  const [search, setSearch] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [expandedDeckIds, setExpandedDeckIds] = useState<Set<string>>(new Set())
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const visibleDecks = useMemo(() => decks.filter((deck) => matchesDeck(deck, search)), [decks, search])

  const handleFileSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.txt')) {
      setFileError('Choose a ManaBox .txt export file.')
      return
    }

    try {
      const text = await file.text()
      if (!text.trim()) {
        setFileError('That text file is empty.')
        return
      }
      setDeckText(text)
      setSelectedFileName(file.name)
      setFileError('')
      setDeckName((current) => current.trim() || file.name.replace(/\.txt$/i, ''))
    } catch {
      setFileError('Could not read that file. Try another .txt export.')
    }
  }

  const handleImport = async () => {
    const imported = await importFromText({ name: deckName, format, deckText, moxfieldUrl })
    if (!imported) return
    setDeckName('')
    setFormat('Commander')
    setDeckText('')
    setMoxfieldUrl('')
    setSelectedFileName('')
    setFileError('')
    setShowImport(false)
  }

  const handleSave = async (deck: SavedDeck, name: string, nextFormat: string, text: string, nextMoxfieldUrl: string) => {
    const saved = await updateDeck(deck.id, { name, format: nextFormat, deckText: text, moxfieldUrl: nextMoxfieldUrl })
    if (saved) setEditingId(null)
  }

  const handleDelete = async (deck: SavedDeck) => {
    if (!window.confirm(`Delete “${deck.name}”? This permanently removes the saved deck.`)) return
    const deleted = await removeDeck(deck.id)
    if (deleted) {
      setExpandedDeckIds((previous) => new Set([...previous].filter((id) => id !== deck.id)))
      if (editingId === deck.id) setEditingId(null)
    }
  }

  const toggleExpanded = (deckId: string) => {
    setExpandedDeckIds((previous) => {
      const next = new Set(previous)
      if (next.has(deckId)) next.delete(deckId)
      else next.add(deckId)
      return next
    })
  }

  const copyDeck = async (deck: SavedDeck) => {
    await navigator.clipboard.writeText(deck.deckText)
    setCopiedId(deck.id)
    window.setTimeout(() => setCopiedId(null), 1800)
  }

  return (
    <div className="max-w-7xl space-y-5">
      <header className="relative isolate overflow-hidden rounded-3xl border border-white/[.07] bg-gradient-to-br from-[#151321] via-[#11121a] to-[#10141a] p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-12 -top-24 -z-10 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-400/10 text-violet-200 ring-1 ring-inset ring-violet-200/10"><Layers className="h-5 w-5" /></span>
            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-[.18em] text-violet-200/70">Deck studio</p>
              <h1 className="text-3xl font-semibold tracking-tight text-white">My decks</h1>
              <p className="mt-2 text-sm text-slate-400">Manage your ManaBox deck exports and see every printing at a glance.</p>
            </div>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <button onClick={refresh} disabled={loading} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[.045] px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-white/[.08] disabled:opacity-50 sm:flex-none">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button onClick={() => setShowImport((value) => !value)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-950/30 transition hover:bg-violet-400 sm:flex-none">
              <Plus className="h-4 w-4" /> Import deck
            </button>
          </div>
        </div>
      </header>

      {showImport && (
        <section className="rounded-2xl border border-white/[.07] bg-white/[.035] p-4 sm:p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div><h2 className="font-semibold text-white">Import a ManaBox deck</h2><p className="mt-1 text-xs text-slate-500">Paste a deck export. Commander is read from the `// COMMANDER` section.</p></div>
            <button onClick={() => setShowImport(false)} aria-label="Close import form" className="rounded-lg p-2 text-slate-500 transition hover:bg-white/[.06] hover:text-white"><X className="h-4 w-4" /></button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input value={deckName} onChange={(event) => setDeckName(event.target.value)} placeholder="Deck name (defaults to commander)" className="w-full rounded-xl border border-white/[.08] bg-black/20 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-300/30 focus:outline-none" />
            <select value={format} onChange={(event) => setFormat(event.target.value)} aria-label="Deck format" className="w-full rounded-xl border border-white/[.08] bg-[#11121a] px-3 py-2.5 text-sm text-white focus:border-violet-300/30 focus:outline-none">
              {FORMATS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </div>
          <input type="url" value={moxfieldUrl} onChange={(event) => setMoxfieldUrl(event.target.value)} placeholder="Optional Moxfield deck URL (https://www.moxfield.com/decks/…)" className="mt-3 w-full rounded-xl border border-white/[.08] bg-black/20 px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-violet-300/30 focus:outline-none" />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-white/[.045] px-3.5 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-white/[.08]">
              <Upload className="h-4 w-4 text-violet-200" /> Choose .txt file
              <input type="file" accept=".txt,text/plain" onChange={handleFileSelect} className="sr-only" />
            </label>
            <span className="min-w-0 truncate text-xs text-slate-500">{selectedFileName || 'or paste the export below'}</span>
          </div>
          {fileError && <p role="alert" className="mt-2 text-xs text-red-300">{fileError}</p>}
          <textarea value={deckText} onChange={(event) => setDeckText(event.target.value)} placeholder={MANA_BOX_EXAMPLE} rows={15} className="mt-3 w-full resize-y rounded-xl border border-white/[.08] bg-black/20 px-3 py-3 font-mono text-xs leading-5 text-white placeholder-slate-600 focus:border-violet-300/30 focus:outline-none" />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button onClick={handleImport} disabled={syncing || !deckText.trim() || !user} className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-400 disabled:opacity-50">
              {syncing && <Loader2 className="h-4 w-4 animate-spin" />}{syncing ? 'Importing…' : 'Save deck'}
            </button>
            <span className="text-xs text-slate-500">Set codes and collector numbers are used to match exact printings.</span>
          </div>
        </section>
      )}

      {(fileError || error) && <p role="alert" className="rounded-xl border border-red-300/10 bg-red-400/[.06] px-4 py-3 text-sm text-red-300">{fileError || error}</p>}

      {loading ? (
        <div className="space-y-4" aria-label="Loading decks">
          <Skeleton className="h-11 w-full" />
          <CardGridSkeleton count={8} />
        </div>
      ) : decks.length > 0 ? (
        <>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search decks and cards…" className="w-full rounded-xl border border-white/[.08] bg-white/[.035] py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-violet-300/30 focus:outline-none" />
          </div>
          {visibleDecks.length === 0 ? (
            <div className="rounded-2xl border border-white/[.07] bg-white/[.025] py-16 text-center text-sm text-slate-500">No decks match your search.</div>
          ) : (
            <div className="space-y-5">
              {visibleDecks.map((deck) => (
                <section key={deck.id} className="overflow-hidden rounded-2xl border border-white/[.07] bg-white/[.035]">
                  {(() => {
                    const commander = deck.cards.find((card) => card.board === 'commander')
                    const cardCount = deck.cards.reduce((total, card) => total + card.quantity, 0)
                    const expanded = expandedDeckIds.has(deck.id)
                    return (
                  <>
                    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <button onClick={() => toggleExpanded(deck.id)} aria-expanded={expanded} className="mt-1 inline-flex shrink-0 items-center gap-1 rounded-md text-[10px] font-medium text-slate-500 transition hover:text-white">
                        <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? '' : '-rotate-90'}`} />
                        {expanded ? 'Hide cards' : 'Show cards'}
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-semibold text-white">{deck.name}</h2>
                          {deck.format && <span className="rounded-full border border-violet-200/10 bg-violet-200/[.06] px-2.5 py-1 text-[10px] font-medium text-violet-200">{deck.format}</span>}
                          {deck.legacyMoxfield && <span className="rounded-full border border-white/[.08] bg-white/[.04] px-2.5 py-1 text-[10px] text-slate-400">Imported</span>}
                          {safeMoxfieldUrl(deck.moxfieldUrl ?? deck.publicUrl) && <a href={safeMoxfieldUrl(deck.moxfieldUrl ?? deck.publicUrl)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full border border-white/[.08] bg-white/[.04] px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-violet-200/20 hover:text-white"><ExternalLink className="h-3 w-3" /> Open in Moxfield</a>}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{commander && <>Commander: <span className="text-slate-300">{commander.name}</span> · </>}{cardCount} cards · Updated {new Date(deck.syncedAt).toLocaleDateString()}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-7 sm:pl-0">
                      <button onClick={() => copyDeck(deck)} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.045] px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[.08]">
                        {copiedId === deck.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copiedId === deck.id ? 'Copied' : 'Copy list'}
                      </button>
                      <button onClick={() => setEditingId(editingId === deck.id ? null : deck.id)} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.045] px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[.08]">
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button onClick={() => void handleDelete(deck)} disabled={syncing} aria-label={`Remove ${deck.name}`} className="inline-flex items-center gap-2 rounded-xl border border-red-300/10 bg-red-400/[.05] px-3 py-2 text-xs font-medium text-red-300 transition hover:bg-red-400/10 disabled:opacity-50">
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                  {editingId === deck.id && <div className="border-t border-white/[.07] px-4 pb-4 sm:px-5"><EditDeckForm deck={deck} saving={syncing} onSave={(name, nextFormat, text, url) => void handleSave(deck, name, nextFormat, text, url)} onCancel={() => setEditingId(null)} /></div>}
                  {expanded && <div className="space-y-6 border-t border-white/[.07] p-4 sm:p-5">
                    {BOARD_ORDER.map((board) => {
                      const cards = deck.cards.filter((card) => card.board === board)
                      if (cards.length === 0) return null
                      return <div key={board}>
                        <div className="mb-3 flex items-center gap-3"><h3 className="text-xs font-semibold uppercase tracking-[.15em] text-slate-400">{boardLabel(board)}</h3><span className="text-[10px] text-slate-600">{cards.length} entries</span><div className="h-px flex-1 bg-white/[.06]" /></div>
                        <DeckCardGrid cards={cards} />
                      </div>
                    })}
                  </div>}
                  </>
                    )
                  })()}
                </section>
              ))}
            </div>
          )}
        </>
      ) : !showImport ? (
        <div className="mx-auto flex min-h-72 max-w-xl flex-col items-center justify-center rounded-3xl border border-white/[.07] bg-white/[.025] px-6 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-400/10 text-violet-200"><BookOpen className="h-6 w-6" /></span>
          <h2 className="mt-4 text-lg font-semibold text-white">Start with a ManaBox export</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">Paste your deck list to organize its commander, sections, card quantities, and exact printings.</p>
          <button onClick={() => setShowImport(true)} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-400"><Plus className="h-4 w-4" /> Import deck <ArrowUpRight className="h-4 w-4" /></button>
        </div>
      ) : null}
    </div>
  )
}
