import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend,
} from 'recharts'
import { ArrowUpRight, Layers, Library, Sparkles, Upload, Wallet } from 'lucide-react'
import { useAuthContext } from '../components/shared/AuthContext'
import { useCollection, usePriceHistory } from '../hooks/useCollection'
import { inventoryKey } from '../lib/inventory'
import { CardGridSkeleton, Skeleton } from '../components/shared/LoadingSkeleton'
import type { EnrichedCard } from '../types/scryfall'

const RARITY_COLORS: Record<string, string> = {
  common: '#6b7280',
  uncommon: '#4ade80',
  rare: '#fbbf24',
  mythic: '#f97316',
  special: '#e879f9',
  bonus: '#e879f9',
}

const MANA_COLORS: Record<string, string> = {
  W: '#f9fafb',
  U: '#60a5fa',
  B: '#a855f7',
  R: '#f87171',
  G: '#4ade80',
  C: '#9ca3af',
}

function cardPrice(card: EnrichedCard): number {
  if (card.foil !== 'normal') {
    return parseFloat(card.prices.usd_foil ?? card.prices.usd ?? '0')
  }
  return parseFloat(card.prices.usd ?? '0')
}

function StatCard({ label, value, sub, icon: Icon, tone }: {
  label: string
  value: string
  sub?: string
  icon: typeof Wallet
  tone: string
}) {
  return (
    <div className="group rounded-2xl border border-white/[.07] bg-white/[.035] p-4 transition hover:-translate-y-0.5 hover:border-white/[.13] hover:bg-white/[.055] sm:p-5">
      <div className="mb-5 flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">{label}</p>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  )
}

export default function Dashboard() {
  const { user } = useAuthContext()
  const { cards, loading } = useCollection(user?.uid ?? null)
  const { snapshots, loading: historyLoading } = usePriceHistory(user?.uid ?? null)

  const stats = useMemo(() => {
    if (!cards.length) return null

    const totalCards = cards.reduce((s, c) => s + c.quantity, 0)
    const totalUsd = cards.reduce((s, c) => s + cardPrice(c) * c.quantity, 0)
    const totalEur = cards.reduce((s, c) => {
      const p = c.foil !== 'normal'
        ? parseFloat(c.prices.eur_foil ?? c.prices.eur ?? '0')
        : parseFloat(c.prices.eur ?? '0')
      return s + p * c.quantity
    }, 0)

    // Rarity breakdown
    const rarityMap: Record<string, number> = {}
    for (const card of cards) {
      rarityMap[card.rarity] = (rarityMap[card.rarity] ?? 0) + card.quantity
    }
    const rarityData = Object.entries(rarityMap).map(([name, value]) => ({ name, value }))

    // Color distribution
    const colorMap: Record<string, number> = {}
    for (const card of cards) {
      if (card.colorIdentity.length === 0) {
        colorMap['C'] = (colorMap['C'] ?? 0) + card.quantity
      } else {
        for (const c of card.colorIdentity) {
          colorMap[c] = (colorMap[c] ?? 0) + card.quantity
        }
      }
    }
    const colorData = Object.entries(colorMap)
      .map(([name, value]) => ({ name, value, fill: MANA_COLORS[name] ?? '#6b7280' }))
      .sort((a, b) => b.value - a.value)

    // Set completion
    const setMap: Record<string, { have: number; name: string }> = {}
    for (const card of cards) {
      if (!setMap[card.setCode]) {
        setMap[card.setCode] = { have: 0, name: card.setName }
      }
      setMap[card.setCode].have += card.quantity
    }
    const setData = Object.entries(setMap)
      .map(([code, { have, name }]) => ({ code, name, have }))
      .sort((a, b) => b.have - a.have)
      .slice(0, 10)

    // Top valuable cards
    const topCards = [...cards]
      .sort((a, b) => cardPrice(b) * b.quantity - cardPrice(a) * a.quantity)
      .slice(0, 8)

    return { totalCards, totalUsd, totalEur, rarityData, colorData, setData, topCards, setCount: Object.keys(setMap).length }
  }, [cards])

  if (loading) {
    return (
      <div className="space-y-7" aria-label="Loading dashboard">
        <div className="rounded-3xl border border-white/[.07] bg-white/[.025] p-6 sm:p-8">
          <Skeleton className="h-6 w-36 rounded-full" />
          <Skeleton className="mt-5 h-10 w-2/3 max-w-lg rounded-lg" />
          <Skeleton className="mt-3 h-4 w-1/2 max-w-md rounded-full" />
        </div>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 sm:gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5">
              <Skeleton className="h-3 w-24 rounded-full" />
              <Skeleton className="mt-6 h-8 w-32 max-w-full rounded-lg" />
              <Skeleton className="mt-2 h-3 w-28 rounded-full" />
            </div>
          ))}
        </div>
        <div className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 sm:p-6">
          <Skeleton className="h-3 w-24 rounded-full" />
          <Skeleton className="mt-2 h-5 w-52 rounded-lg" />
          <Skeleton className="mt-6 h-52 w-full rounded-xl" />
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 sm:gap-6">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 sm:p-6">
              <Skeleton className="h-3 w-24 rounded-full" />
              <Skeleton className="mt-2 h-5 w-40 rounded-lg" />
              <Skeleton className="mt-5 h-52 w-full rounded-xl" />
            </div>
          ))}
        </div>
        <div className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 sm:p-6">
          <Skeleton className="h-3 w-24 rounded-full" />
          <Skeleton className="mt-2 h-5 w-40 rounded-lg" />
          <CardGridSkeleton count={8} />
        </div>
      </div>
    )
  }

  if (!stats) {
    return (
      <div className="mx-auto flex min-h-[420px] max-w-xl flex-col items-center justify-center gap-5 rounded-3xl border border-white/[.07] bg-white/[.025] px-6 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-400/10 text-violet-200 ring-1 ring-inset ring-violet-200/10">
          <Library className="h-6 w-6" />
        </span>
        <div>
          <h1 className="text-xl font-semibold text-white">Your collection starts here</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Import your ManaBox collection to see its value, colors, sets, and standout cards.</p>
        </div>
        <Link
          to="/upload"
          className="flex items-center gap-2 rounded-xl bg-violet-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-950/40 transition hover:bg-violet-400"
        >
          <Upload className="w-4 h-4" />
          Import collection
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-7">
      <section className="relative isolate min-h-64 overflow-hidden rounded-3xl border border-violet-200/10 bg-[#100e18] p-6 sm:min-h-72 sm:p-8">
        <img
          src="/Mystical%20Purple%20Card%20Library.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[center_56%]"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0b0a10]/90 via-[#0b0a10]/65 to-[#0b0a10]/20" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0a10]/45 via-transparent to-[#0b0a10]/10" />
        <div className="relative flex min-h-52 flex-col justify-between gap-7 sm:min-h-56 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-violet-200/10 bg-violet-200/[.06] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.18em] text-violet-200">
              <Sparkles className="h-3.5 w-3.5" /> Collection overview
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Your cards, at a glance.</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-400">
              Track the shape, value, and growth of your personal Magic collection.
            </p>
          </div>
          <Link to="/collection" className="inline-flex items-center gap-2 self-start rounded-xl border border-white/10 bg-white/[.055] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-violet-200/20 hover:bg-white/[.09] sm:self-auto">
            Browse collection <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-6 sm:gap-4">
        <StatCard label="Total cards" value={stats.totalCards.toLocaleString()} sub="Across all printings" icon={Layers} tone="bg-violet-400/10 text-violet-200" />
        <StatCard label="Unique card names" value={new Set(cards.map((c) => c.name)).size.toLocaleString()} sub={`${stats.setCount} sets represented`} icon={Library} tone="bg-sky-400/10 text-sky-200" />
        <StatCard label="Unique printings" value={new Set(cards.map((c) => c.scryfallId)).size.toLocaleString()} sub="Distinct versions" icon={Library} tone="bg-sky-400/10 text-sky-200" />
        <StatCard label="Inventory entries" value={cards.length.toLocaleString()} sub="Separate binder and finish records" icon={Layers} tone="bg-violet-400/10 text-violet-200" />
        <StatCard label="Value · USD" value={`$${stats.totalUsd.toFixed(2)}`} sub="Based on current prices" icon={Wallet} tone="bg-emerald-400/10 text-emerald-200" />
        <StatCard label="Value · EUR" value={`€${stats.totalEur.toFixed(2)}`} sub="Based on current prices" icon={Wallet} tone="bg-amber-400/10 text-amber-200" />
      </div>

      {/* Price history */}
      {(snapshots.length > 1 || historyLoading) && (
        <div className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 backdrop-blur-sm sm:p-6">
          <div className="mb-5">
            <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">Value history</p>
            <h2 className="mt-1 text-base font-semibold text-white">Collection value over time</h2>
          </div>
          {historyLoading ? (
            <Skeleton className="h-[220px] w-full rounded-xl" />
          ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={snapshots}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
              <XAxis
                dataKey="date"
                tick={{ fill: '#6b7280', fontSize: 11 }}
                tickFormatter={(d) => d.slice(5)}
              />
              <YAxis tick={{ fill: '#6b7280', fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
              <Tooltip
                contentStyle={{ background: '#111827', border: '1px solid #374151', borderRadius: 8 }}
                labelStyle={{ color: '#9ca3af' }}
                formatter={(v) => [`$${Number(v).toFixed(2)}`, 'Value']}
              />
              <Line
                type="monotone"
                dataKey="totalUsd"
                stroke="#8b5cf6"
                strokeWidth={2}
                dot={{ fill: '#8b5cf6', r: 3 }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 sm:gap-6">
        {/* Rarity breakdown */}
        <div className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 backdrop-blur-sm sm:p-6">
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">Card mix</p>
          <h2 className="mb-3 mt-1 text-base font-semibold text-white">Rarity breakdown</h2>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie
                data={stats.rarityData}
                cx="50%"
                cy="50%"
                outerRadius={80}
                dataKey="value"
                label={({ name, percent }) =>
                  `${name} ${((percent ?? 0) * 100).toFixed(0)}%`
                }
                labelLine={false}
              >
                {stats.rarityData.map((entry) => (
                  <Cell key={entry.name} fill={RARITY_COLORS[entry.name] ?? '#6b7280'} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{ background: '#111827', border: '1px solid #374151', borderRadius: 8 }}
                formatter={(v) => [Number(v), 'Cards']}
              />
              <Legend
                formatter={(value) => (
                  <span style={{ color: '#9ca3af', fontSize: 12 }}>
                    {value.charAt(0).toUpperCase() + value.slice(1)}
                  </span>
                )}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Color distribution */}
        <div className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 backdrop-blur-sm sm:p-6">
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">Mana profile</p>
          <h2 className="mb-3 mt-1 text-base font-semibold text-white">Color identity</h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={stats.colorData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
              <XAxis dataKey="name" tick={{ fill: '#9ca3af', fontSize: 12 }} />
              <YAxis tick={{ fill: '#6b7280', fontSize: 11 }} />
              <Tooltip
                contentStyle={{ background: '#111827', border: '1px solid #374151', borderRadius: 8 }}
                formatter={(v) => [Number(v), 'Cards']}
              />
              <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                {stats.colorData.map((entry) => (
                  <Cell key={entry.name} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Top sets */}
      <div className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 backdrop-blur-sm sm:p-6">
        <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">Set collection</p>
        <h2 className="mb-5 mt-1 text-base font-semibold text-white">Your largest sets</h2>
        <div className="space-y-2">
          {stats.setData.map((set) => {
            const max = stats.setData[0].have
            const pct = Math.round((set.have / max) * 100)
            return (
              <div key={set.code} className="flex items-center gap-3">
                <span className="text-gray-400 text-xs w-8 shrink-0">{set.code.toUpperCase()}</span>
                  <div className="flex-1 h-2.5 bg-white/[.06] rounded-full overflow-hidden">
                    <div
                    className="h-full bg-gradient-to-r from-violet-500 to-indigo-400 rounded-full transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-gray-400 text-xs w-8 text-right shrink-0">{set.have}</span>
                <span className="text-gray-600 text-xs hidden md:block truncate max-w-40">{set.name}</span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Top valuable cards */}
      <div className="rounded-2xl border border-white/[.07] bg-white/[.035] p-5 backdrop-blur-sm sm:p-6">
        <div className="mb-5 flex items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">Standouts</p>
            <h2 className="mt-1 text-base font-semibold text-white">Most valuable cards</h2>
          </div>
          <Link to="/collection" className="inline-flex items-center gap-1 text-xs font-medium text-violet-300 transition hover:text-violet-200">
            View all <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8">
          {stats.topCards.map((card) => {
            const price = cardPrice(card)
            return (
              <div key={inventoryKey(card)} className="group text-center">
                {card.imageUris?.normal ? (
                  <img
                    src={card.imageUris.normal}
                    alt={card.name}
                    className="w-full rounded-xl border border-white/[.06] shadow-lg shadow-black/20 transition duration-300 group-hover:-translate-y-1 group-hover:border-violet-300/20"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex aspect-[5/7] w-full items-center justify-center rounded-xl border border-white/[.06] bg-white/[.04] p-1 text-xs text-slate-500">
                    {card.name}
                  </div>
                )}
                <p className="mt-2 text-xs font-semibold text-emerald-300">${(price * card.quantity).toFixed(2)}</p>
                <p className="truncate text-xs text-slate-400" title={card.name}>{card.name}</p>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
