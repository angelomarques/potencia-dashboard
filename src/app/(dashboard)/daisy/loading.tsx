export default function DaisyLoading() {
  return (
    <div className="container mx-auto max-w-6xl space-y-6 p-4 md:p-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-7 w-40 rounded-md bg-muted" />
        <div className="h-4 w-72 rounded-md bg-muted/70" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-36 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-36 rounded-xl border border-border/50 bg-muted/40" />
        <div className="h-36 rounded-xl border border-border/50 bg-muted/40" />
      </div>
    </div>
  );
}
