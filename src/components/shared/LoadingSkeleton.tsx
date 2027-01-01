export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-xl bg-white/[.06] ${className}`} />
}

export function CardGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6" aria-label="Loading cards">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="overflow-hidden rounded-2xl border border-white/[.06] bg-white/[.025] p-2">
          <Skeleton className="aspect-[5/7] w-full rounded-xl" />
          <Skeleton className="mt-3 h-2 w-1/3 rounded-full" />
          <Skeleton className="mt-2 h-3 w-4/5 rounded-full" />
          <div className="mt-3 flex justify-between">
            <Skeleton className="h-2.5 w-1/3 rounded-full" />
            <Skeleton className="h-2.5 w-1/4 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}
