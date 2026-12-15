export default function DashboardLoading() {
  return (
    <div className="flex flex-1 flex-col gap-6 p-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-7 w-48 rounded-md bg-muted" />
        <div className="h-4 w-72 rounded-md bg-muted/70" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-28 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-28 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-28 rounded-xl border border-border/50 bg-muted/40" />
      </div>
      <div className="h-64 rounded-xl border border-border/50 bg-muted/30" />
    </div>
  );
}
