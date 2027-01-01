import { Suspense } from 'react'
import { Outlet } from 'react-router-dom'
import { Navbar } from './Navbar'

export function Layout() {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden text-slate-100 lg:flex-row">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(ellipse_at_15%_0%,rgba(124,58,237,.12),transparent_38%),radial-gradient(ellipse_at_85%_12%,rgba(245,158,11,.055),transparent_28%)]" />
      <Navbar />
      <main className="min-w-0 flex-1">
        <div className="mx-auto min-h-screen w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-8 xl:px-10">
          <Suspense fallback={<p role="status" className="py-16 text-center text-sm text-slate-400">Loading page…</p>}>
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  )
}
