import { useState, useMemo } from 'react';

interface PaginationResult<T> {
  page: number;
  pageSize: number;
  totalPages: number;
  pageData: T[];
  setPage: (p: number) => void;
  setPageSize: (size: number) => void;
  nextPage: () => void;
  prevPage: () => void;
}

/** Client-side pagination for an array of items. */
export function usePagination<T>(items: T[], initialPageSize = 25): PaginationResult<T> {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));

  // Reset to page 1 when items or pageSize change
  const pageData = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, page, pageSize, totalPages]);

  return {
    page: Math.min(page, totalPages),
    pageSize,
    totalPages,
    pageData,
    setPage,
    setPageSize,
    nextPage: () => setPage(p => Math.min(p + 1, totalPages)),
    prevPage: () => setPage(p => Math.max(p - 1, 1)),
  };
}
