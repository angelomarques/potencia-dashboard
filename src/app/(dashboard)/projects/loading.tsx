export default function ProjectsLoading() {
  return (
    <div className="flex flex-1 flex-col overflow-auto animate-pulse">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/60 px-6 py-4">
        <div className="space-y-1.5">
          <div className="h-6 w-28 rounded-md bg-muted" />
          <div className="h-3.5 w-64 rounded-md bg-muted/70" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-28 rounded-md bg-muted" />
          <div className="h-8 w-28 rounded-md bg-muted" />
        </div>
      </div>
      <div className="grid gap-4 px-6 py-5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-32 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-32 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-32 rounded-xl border border-border/50 bg-muted/40" />
      </div>
    </div>
  );
}
