"use client";

import React, { useEffect, useRef } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export type PaginatedFeedStatus =
  | { kind: "idle" }
  | { kind: "loading-more" }
  | { kind: "reloading" }
  | { kind: "error"; message: string };

interface InfiniteScrollSentinelProps {
  hasMore: boolean;
  status: PaginatedFeedStatus;
  loadedCount: number;
  totalCount: number;
  itemLabel: string;
  onLoadMore: () => void;
  testIdPrefix?: string;
}

export function InfiniteScrollSentinel({
  hasMore,
  status,
  loadedCount,
  totalCount,
  itemLabel,
  onLoadMore,
  testIdPrefix = "infinite-scroll",
}: InfiniteScrollSentinelProps) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  }, [onLoadMore]);

  useEffect(() => {
    if (!hasMore || status.kind !== "idle") return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMoreRef.current();
        }
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, status.kind]);

  if (totalCount === 0 && status.kind === "idle") {
    return null;
  }

  return (
    <div
      ref={sentinelRef}
      className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground"
      data-testid={`${testIdPrefix}-footer`}
    >
      <span data-testid={`${testIdPrefix}-count`}>
        Showing {loadedCount} of {totalCount} {itemLabel}
      </span>

      <div className="flex items-center gap-2">
        {status.kind === "loading-more" && (
          <span
            className="inline-flex items-center gap-1.5 text-muted-foreground"
            data-testid={`${testIdPrefix}-loading`}
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading more...
          </span>
        )}

        {status.kind === "error" && (
          <div className="inline-flex items-center gap-2">
            <span className="text-destructive">{status.message}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              onClick={onLoadMore}
              data-testid={`${testIdPrefix}-retry`}
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </Button>
          </div>
        )}

        {status.kind === "idle" && hasMore && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={onLoadMore}
            data-testid={`${testIdPrefix}-load-more`}
          >
            Load more
          </Button>
        )}
      </div>
    </div>
  );
}
