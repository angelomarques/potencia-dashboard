export default function HelpCenterLoading() {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6 animate-pulse">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="h-7 w-52 rounded-md bg-muted" />
            <div className="h-4 w-80 rounded-md bg-muted/70" />
          </div>
          <div className="h-9 w-24 rounded-md bg-muted" />
        </div>
        <div className="space-y-4">
          <div className="h-32 rounded-xl border border-border/50 bg-muted/40" />
          <div className="h-32 rounded-xl border border-border/50 bg-muted/40" />
          <div className="h-32 rounded-xl border border-border/50 bg-muted/40" />
        </div>
      </div>
    </div>
  );
}
