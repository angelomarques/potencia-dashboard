export default function ProjectCmsLoading() {
  return (
    <div className="flex flex-1 flex-col gap-5 p-6 animate-pulse">
      <div className="h-4 w-36 rounded bg-muted/70" />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-56 rounded-md bg-muted" />
          <div className="h-4 w-80 rounded-md bg-muted/70" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-9 w-24 rounded-md bg-muted" />
          <div className="h-9 w-32 rounded-md bg-muted" />
          <div className="h-9 w-28 rounded-md bg-muted" />
        </div>
      </div>
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-24 rounded-xl border border-border/50 bg-muted/40" />
      </div>
      <div className="h-12 rounded-lg border border-border/50 bg-muted/30" />
      <div className="space-y-3">
        <div className="h-28 rounded-xl border border-border/50 bg-muted/30" />
        <div className="h-28 rounded-xl border border-border/50 bg-muted/30" />
        <div className="h-28 rounded-xl border border-border/50 bg-muted/30" />
      </div>
    </div>
  );
}
