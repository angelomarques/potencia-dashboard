export default function FinancasLoading() {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6 animate-pulse">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-7 w-44 rounded-md bg-muted" />
            <div className="h-4 w-64 rounded-md bg-muted/70" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-9 w-28 rounded-md bg-muted" />
            <div className="h-9 w-36 rounded-md bg-muted" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
          <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
          <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
          <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
        </div>
        <div className="h-40 rounded-xl border border-border/50 bg-muted/30" />
        <div className="h-72 rounded-xl border border-border/50 bg-muted/30" />
      </div>
    </div>
  );
}
