import { useState } from "react";

/**
 * Page state for a server-paged list (AGENTS.md Rule 3).
 *
 * `resetOn` holds the list's filters (the debounced search, the status, ...):
 * when any of them changes the pager goes back to page 1 in the same render, so
 * the query never fires for "new filter, old page". Changing the page size does
 * the same.
 */
export function usePager(resetOn: unknown[], initialPageSize = 25) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);
  const key = JSON.stringify(resetOn);
  const [lastKey, setLastKey] = useState(key);
  const reset = key !== lastKey;
  if (reset) {
    setLastKey(key);
    setPage(1);
  }
  const setPageSize = (size: number) => {
    setPageSizeState(size);
    setPage(1);
  };
  return { page: reset ? 1 : page, setPage, pageSize, setPageSize };
}
