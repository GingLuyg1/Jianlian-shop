export default function RecordLoadingPlaceholder({ count, label }: { count?: number; label: string }) {
  // Explicitly match empty-state layout (1 centered card) when last known count is 0
  if (count === 0) {
    return (
      <div
        role="status"
        aria-label={label}
        data-testid="record-loading-placeholder"
        data-loading-layout="empty"
        className="flex min-h-[300px] min-w-0 flex-1 flex-col items-center justify-center rounded-2xl border border-[#f0e7dd] bg-[radial-gradient(ellipse_at_top,#fff6eb_0%,#fdfbf8_65%)] px-5 py-10"
      >
        <div className="catalog-placeholder mb-5 h-28 w-36 rounded-2xl border border-[#ead8c8]/70" />
        <div className="h-4 w-32 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]" />
      </div>
    );
  }

  const knownRows = typeof count === "number" && count > 0 ? Math.min(6, count) : 0;
  const rowsToRender = knownRows || 3;

  return (
    <div
      role="status"
      aria-label={label}
      data-testid="record-loading-placeholder"
      data-loading-layout={knownRows ? "rows" : "full"}
      className="flex min-h-[260px] min-w-0 flex-1 flex-col gap-3"
    >
      {Array.from({ length: rowsToRender }, (_, index) => (
        <div
          key={index}
          data-testid={knownRows ? "record-skeleton-row" : undefined}
          aria-hidden="true"
          className="catalog-placeholder shrink-0 rounded-2xl border border-[#ead8c8]/70 p-3.5"
          style={{ animationDelay: `${Math.min(index * 95, 570)}ms` }}
        >
          {/* 顶行：与 RechargeRecordRow / BalanceTransactionRecords 1:1 匹配 */}
          <div className="flex items-center justify-between gap-2">
            <div
              className="h-3.5 rounded-md bg-gradient-to-r from-[#f3e5d7] to-[#faf2ea]"
              style={{ width: `${[38, 46, 42, 34][index % 4]}%` }}
            />
            <div className="h-5 w-14 shrink-0 rounded-full bg-orange-50/95" />
          </div>
          {/* 中间暖杏摘要盒骨架 */}
          <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-[#f0e4d8]/80 bg-[#FAF6F0]/70 px-3 py-2.5">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div
                className="h-3 rounded bg-[#efe2d5]"
                style={{ width: `${[54, 62, 48, 58][index % 4]}%` }}
              />
              <div className="h-2.5 w-28 rounded bg-[#f5eae0]" />
            </div>
            <div className="shrink-0 space-y-1.5 text-right">
              <div className="ml-auto h-4 w-16 rounded bg-[#efe2d5]" />
              <div className="ml-auto h-2.5 w-20 rounded bg-[#f5eae0]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
