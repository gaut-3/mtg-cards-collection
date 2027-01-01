import { NavLink, useNavigate } from 'react-router-dom'
import { useAuthContext } from './AuthContext'
import {
  Sword,
  LayoutGrid,
  BarChart2,
  Layers,
  BookMarked,
  Image,
  LogOut,
  Upload,
  Library,
  Settings,
  Wand2,  // DECK BUILDER — remove this import to disable feature
} from 'lucide-react'

const navGroups = [
  {
    label: 'Collection',
    items: [
      { to: '/collection', label: 'My collection', icon: LayoutGrid },
      { to: '/dashboard', label: 'Overview', icon: BarChart2 },
    ],
  },
  {
    label: 'Deck studio',
    items: [
      { to: '/decks', label: 'My decks', icon: Library },
      { to: '/deck-analyzer', label: 'Deck analyzer', icon: Layers },
      { to: '/builder', label: 'Deck builder', icon: Wand2 }, // DECK BUILDER — remove this line to disable feature
      { to: '/wishlist', label: 'Wishlists', icon: BookMarked },
    ],
  },
  {
    label: 'Tools',
    items: [
      { to: '/mosaic', label: 'Art mosaic', icon: Image },
      { to: '/upload', label: 'Import collection', icon: Upload },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
]

const allNavItems = navGroups.flatMap((group) => group.items)

function NavigationLink({ to, label, icon: Icon, compact = false }: {
  to: string
  label: string
  icon: typeof LayoutGrid
  compact?: boolean
}) {
  return (
    <NavLink
      to={to}
      title={compact ? label : undefined}
      className={({ isActive }) =>
        `group flex items-center gap-3 rounded-xl font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
          compact ? 'shrink-0 px-3 py-2 text-xs' : 'px-3 py-2.5 text-sm'
        } ${isActive
          ? 'bg-violet-400/10 text-violet-200 ring-1 ring-inset ring-violet-300/15 shadow-lg shadow-violet-950/20'
          : 'text-slate-400 hover:bg-white/[.055] hover:text-white'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-violet-300' : 'text-slate-500 group-hover:text-slate-200'}`} />
          <span className={compact ? 'whitespace-nowrap' : ''}>{label}</span>
        </>
      )}
    </NavLink>
  )
}

export function Navbar() {
  const { user, logout } = useAuthContext()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-white/[.07] bg-[#0b0c12]/90 px-4 py-5 backdrop-blur-xl lg:flex">
        <NavLink to="/collection" className="mb-10 flex items-center gap-3 px-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-400 to-indigo-600 shadow-lg shadow-violet-950/50">
            <Sword className="h-5 w-5 text-white" />
          </span>
          <span>
            <span className="block text-sm font-bold tracking-wide text-white">MTG HUB</span>
            <span className="block text-[10px] uppercase tracking-[.22em] text-slate-500">Collection studio</span>
          </span>
        </NavLink>

        <nav className="flex-1 space-y-7 overflow-y-auto">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[.18em] text-slate-600">{group.label}</p>
              <div className="space-y-1">
                {group.items.map((item) => <NavigationLink key={item.to} {...item} />)}
              </div>
            </div>
          ))}
        </nav>

        {user && (
          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-white/[.07] bg-white/[.035] p-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-400/10 text-xs font-bold text-violet-200">
              {(user.email?.[0] ?? 'M').toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-slate-200">{user.email}</p>
              <p className="text-[10px] text-slate-500">Signed in</p>
            </div>
            <button onClick={handleLogout} className="rounded-lg p-2 text-slate-500 transition hover:bg-white/[.06] hover:text-white" title="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </aside>

      <div className="sticky top-0 z-50 w-full flex-none border-b border-white/[.08] bg-[#0b0c12]/95 backdrop-blur-xl lg:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <NavLink to="/collection" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-400 to-indigo-600">
              <Sword className="h-4 w-4 text-white" />
            </span>
            <span className="text-sm font-bold tracking-wide text-white">MTG HUB</span>
          </NavLink>
          {user && (
            <button onClick={handleLogout} className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[.06] hover:text-white" title="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-2 scrollbar-hide">
          {allNavItems.map((item) => <NavigationLink key={item.to} {...item} compact />)}
        </nav>
      </div>
    </>
  )
}
