/**
 * Monotonic request-ID & liveness guard for interactive async UI lookups
 * (Google Places fetchFields, searchNearby, on-demand area enrichment).
 * Prevents out-of-order responses and post-unmount/post-close state updates (R4-ERR-1).
 */
export interface AsyncRequestGuard {
  /** Starts a new logical request and returns its monotonic token. */
  next: () => number;
  /** Returns true only when `token` is still the latest active request and the guard is alive. */
  isCurrent: (token: number) => boolean;
  /** Invalidates any currently in-flight request (e.g. on modal close or tab unmount). */
  invalidate: () => void;
  /** Marks the guard disposed (unmounted) so all pending and future checks return false. */
  dispose: () => void;
  /** Returns whether the owning component/modal is still mounted/open. */
  isAlive: () => boolean;
}

export function createAsyncRequestGuard(): AsyncRequestGuard {
  let latestId = 0;
  let alive = true;

  return {
    next: () => {
      latestId += 1;
      return latestId;
    },
    isCurrent: (token: number) => alive && token === latestId,
    invalidate: () => {
      latestId += 1;
    },
    dispose: () => {
      alive = false;
      latestId += 1;
    },
    isAlive: () => alive,
  };
}
