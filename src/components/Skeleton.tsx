export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} />
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div className="card skeleton-card">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className="skeleton-line" />
      ))}
    </div>
  )
}

export function ChartSkeleton() {
  return (
    <div className="card chart-card skeleton-chart">
      <Skeleton className="skeleton-line" />
      <Skeleton className="skeleton-block" />
    </div>
  )
}
