export default function RecordLoadingPlaceholder({ count, label }: { count?: number; label: string }) {
  const knownRows = typeof count === "number" && count > 0 ? Math.min(10, count) : 0;
  const rowsToRender = knownRows || 4;
  return (
    <div role="status" aria-label={label} data-testid="record-loading-placeholder" data-loading-layout={knownRows ? "rows" : "full"} className="flex min-h-[300px] min-w-0 flex-1 flex-col gap-3">
      {Array.from({ length: rowsToRender }, (_, index) => (
        <div
          key={index}
          data-testid={knownRows ? "record-skeleton-row" : undefined}
          aria-hidden="true"
          className="catalog-placeholder shrink-0 rounded-2xl border p-4"
          style={{ animationDelay: `${Math.min(index * 110, 660)}ms` }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50/90">
                <span className="h-2 w-2 rounded-full bg-[#ea580c]/35" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3.5 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]" style={{ width: `${[44, 56, 50, 40][index % 4]}%` }} />
                <div className="h-2.5 rounded-md bg-[#f7eee4]" style={{ width: `${[68, 76, 62, 70][index % 4]}%` }} />
              </div>
            </div>
            <div className="h-5 w-16 shrink-0 rounded-full bg-orange-50/95" />
          </div>
          {knownRows ? (
            <div className="mt-4 space-y-2.5 border-t border-[#f3e7da]/80 pt-3">
              <div className="h-2.5 w-3/4 rounded-md bg-[#f7eee4]" />
              <div className="h-2.5 w-1/2 rounded-md bg-[#f7eee4]" />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
