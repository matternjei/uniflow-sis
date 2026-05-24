import React, { useState, useMemo, useCallback } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  getFilteredRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
  type PaginationState,
  type ColumnFiltersState,
  type RowSelectionState,
  type VisibilityState,
  type Row,
} from '@tanstack/react-table';
import Skeleton from './Skeleton';
import EmptyState from './EmptyState';

export interface Column<T> {
  key: string;
  header: string;
  sortable?: boolean;
  filterable?: boolean | 'text' | 'select' | 'range';
  filterOptions?: { label: string; value: string }[];
  render?: (row: T, index: number) => React.ReactNode;
  /** Raw value extractor for export (bypasses render). Falls back to row[key]. */
  exportValue?: (row: T) => string | number;
  className?: string;
  headerClassName?: string;
  enableHiding?: boolean;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  loading?: boolean;
  skeletonRows?: number;
  emptyIcon?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  pageSize?: number;
  onRowClick?: (row: T) => void;
  rowKey?: (row: T, index: number) => string | number;
  className?: string;
  compact?: boolean;

  serverSide?: boolean;
  totalRows?: number;
  onPaginationChange?: (pageIndex: number, pageSize: number) => void;
  onSortingChange?: (sorting: SortingState) => void;
  enableGlobalFilter?: boolean;
  globalFilter?: string;
  onGlobalFilterChange?: (value: string) => void;
  enableColumnFilters?: boolean;
  enableRowSelection?: boolean;
  onSelectionChange?: (rows: T[]) => void;
  selectionActions?: React.ReactNode;
  enableExport?: boolean;
  exportFilename?: string;

  // Column visibility
  enableColumnVisibility?: boolean;

  // Toolbar slot
  toolbar?: React.ReactNode;
}

function DataTable<T extends Record<string, any>>({
  columns,
  data,
  loading = false,
  skeletonRows = 5,
  emptyIcon,
  emptyTitle = 'No data found',
  emptyDescription,
  pageSize = 10,
  onRowClick,
  rowKey,
  className = '',
  compact = false,
  serverSide = false,
  totalRows,
  onPaginationChange,
  onSortingChange,
  enableGlobalFilter = false,
  globalFilter: externalGlobalFilter,
  onGlobalFilterChange,
  enableColumnFilters = false,
  enableRowSelection = false,
  onSelectionChange,
  selectionActions,
  enableExport = false,
  exportFilename = 'export',
  enableColumnVisibility = false,
  toolbar,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  });
  const [internalGlobalFilter, setInternalGlobalFilter] = useState('');
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const globalFilterValue = externalGlobalFilter ?? internalGlobalFilter;

  const tanstackColumns = useMemo<ColumnDef<T, any>[]>(() => {
    const mapped: ColumnDef<T, any>[] = [];
    if (enableRowSelection) {
      mapped.push({
        id: '__select',
        header: ({ table }) => (
          <input
            type="checkbox"
            className="rounded border-slate-300 dark:border-slate-600 text-brand-600 focus:ring-brand-500 h-4 w-4"
            checked={table.getIsAllPageRowsSelected()}
            ref={(el) => {
              if (el) el.indeterminate = table.getIsSomePageRowsSelected();
            }}
            onChange={table.getToggleAllPageRowsSelectedHandler()}
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            className="rounded border-slate-300 dark:border-slate-600 text-brand-600 focus:ring-brand-500 h-4 w-4"
            checked={row.getIsSelected()}
            onChange={row.getToggleSelectedHandler()}
          />
        ),
        size: 40,
        enableSorting: false,
        enableColumnFilter: false,
      });
    }

    for (const col of columns) {
      mapped.push({
        id: col.key,
        accessorFn: (row: T) => row[col.key],
        header: col.header,
        cell: col.render
          ? (info) => col.render!(info.row.original, info.row.index)
          : (info) => info.getValue(),
        enableSorting: col.sortable ?? false,
        enableColumnFilter: !!col.filterable,
        meta: {
          className: col.className,
          headerClassName: col.headerClassName,
          filterable: col.filterable,
          filterOptions: col.filterOptions,
        },
      });
    }

    return mapped;
  }, [columns, enableRowSelection]);

  const table = useReactTable({
    data,
    columns: tanstackColumns,
    state: {
      sorting,
      pagination,
      globalFilter: globalFilterValue,
      columnFilters,
      rowSelection,
      columnVisibility,
    },
    // Sorting
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      setSorting(next);
      if (serverSide && onSortingChange) onSortingChange(next);
    },
    manualSorting: serverSide,
    enableMultiSort: true,
    // Pagination
    onPaginationChange: (updater) => {
      const next = typeof updater === 'function' ? updater(pagination) : updater;
      setPagination(next);
      if (serverSide && onPaginationChange) onPaginationChange(next.pageIndex, next.pageSize);
    },
    manualPagination: serverSide,
    pageCount: serverSide && totalRows != null ? Math.ceil(totalRows / pagination.pageSize) : undefined,
    // Filtering
    onGlobalFilterChange: (value) => {
      if (onGlobalFilterChange) onGlobalFilterChange(value as string);
      else setInternalGlobalFilter(value as string);
    },
    onColumnFiltersChange: setColumnFilters,
    manualFiltering: serverSide,
    // Selection
    onRowSelectionChange: setRowSelection,
    enableRowSelection,
    // Column visibility
    onColumnVisibilityChange: setColumnVisibility,
    // Row models
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: serverSide ? undefined : getSortedRowModel(),
    getPaginationRowModel: serverSide ? undefined : getPaginationRowModel(),
    getFilteredRowModel: serverSide ? undefined : getFilteredRowModel(),
    // Row ID
    getRowId: rowKey
      ? (row, index) => String(rowKey(row, index))
      : undefined,
  });

  const selectedRows = useMemo(() => {
    if (!enableRowSelection || !onSelectionChange) return [];
    return table.getSelectedRowModel().rows.map((r: Row<T>) => r.original);
  }, [rowSelection, enableRowSelection, onSelectionChange, table]);

  React.useEffect(() => {
    if (enableRowSelection && onSelectionChange) {
      onSelectionChange(selectedRows);
    }
  }, [selectedRows, enableRowSelection, onSelectionChange]);

  // Reset pagination when data changes (client-side)
  React.useEffect(() => {
    if (!serverSide) {
      setPagination((p) => ({ ...p, pageIndex: 0 }));
    }
  }, [data.length, serverSide]);

  const handleExportCSV = useCallback(async () => {
    const { exportToCSV } = await import('../../utils/tableExport');
    const rows = Object.keys(rowSelection).length > 0
      ? table.getSelectedRowModel().rows.map((r: Row<T>) => r.original)
      : data;
    exportToCSV(rows, columns, exportFilename);
  }, [data, columns, exportFilename, rowSelection, table]);

  const handleExportExcel = useCallback(async () => {
    const { exportToExcel } = await import('../../utils/tableExport');
    const rows = Object.keys(rowSelection).length > 0
      ? table.getSelectedRowModel().rows.map((r: Row<T>) => r.original)
      : data;
    await exportToExcel(rows, columns, exportFilename);
  }, [data, columns, exportFilename, rowSelection, table]);

  const cellPadding = compact ? 'px-4 py-2.5' : 'px-6 py-4';
  const headerPadding = compact ? 'px-4 py-2.5' : 'px-6 py-3.5';

  const hasToolbar = enableGlobalFilter || enableColumnVisibility || enableExport || enableRowSelection || toolbar;
  const selectedCount = Object.keys(rowSelection).length;
  const totalPageCount = table.getPageCount();
  const currentPage = pagination.pageIndex;
  const totalRowCount = serverSide ? (totalRows ?? 0) : table.getFilteredRowModel().rows.length;
  const skeletonWidths = ['72%', '88%', '64%', '78%', '56%', '84%'];

  if (loading) {
    return (
      <div className={`bg-white dark:bg-slate-800 rounded-[24px] shadow-soft border border-[#bec9c5]/70 dark:border-slate-700 overflow-hidden ${className}`}>
        <table className="w-full">
          <thead>
            <tr className="bg-[#f1f8f7] dark:bg-slate-800/50">
              {columns.map((col) => (
                <th key={col.key} className={`${headerPadding} text-left text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400`}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {Array.from({ length: skeletonRows }).map((_, i) => (
              <tr key={i}>
                {columns.map((col, colIndex) => (
                  <td key={col.key} className={cellPadding}>
                    <Skeleton variant="text" width={skeletonWidths[(i + colIndex) % skeletonWidths.length]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (data.length === 0 && !serverSide) {
    return (
      <div className={`bg-white dark:bg-slate-800 rounded-[24px] shadow-soft border border-[#bec9c5]/70 dark:border-slate-700 ${className}`}>
        <EmptyState
          icon={emptyIcon}
          title={emptyTitle}
          description={emptyDescription}
        />
      </div>
    );
  }

  return (
    <div className={`bg-white dark:bg-slate-800 rounded-[24px] shadow-soft border border-[#bec9c5]/70 dark:border-slate-700 overflow-hidden ${className}`}>
      {/* Toolbar */}
      {hasToolbar && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-[#bec9c5]/50 bg-white dark:border-slate-700 dark:bg-slate-800">
          {/* Selection info + actions */}
          {enableRowSelection && selectedCount > 0 && (
            <div className="flex items-center gap-2 mr-2">
              <span className="text-sm font-medium text-brand-600 dark:text-brand-400">
                {selectedCount} selected
              </span>
              {selectionActions}
            </div>
          )}

          {/* Global search */}
          {enableGlobalFilter && (
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
              <input
                type="text"
                value={globalFilterValue}
                onChange={(e) => {
                  if (onGlobalFilterChange) onGlobalFilterChange(e.target.value);
                  else setInternalGlobalFilter(e.target.value);
                }}
                placeholder="Search all columns..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#f1f8f7] dark:bg-slate-900/50 border border-[#bec9c5] dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600 outline-none transition"
              />
            </div>
          )}

          {/* Custom toolbar slot */}
          {toolbar}

          <div className="flex items-center gap-2 ml-auto">
            {/* Column visibility */}
            {enableColumnVisibility && (
              <ColumnVisibilityDropdown table={table} columns={columns} />
            )}

            {/* Export buttons */}
            {enableExport && (
              <ExportDropdown onCSV={handleExportCSV} onExcel={handleExportExcel} />
            )}
          </div>
        </div>
      )}

      {/* Column filters row */}
      {enableColumnFilters && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-[#f1f8f7]/80 dark:bg-slate-800/30 border-b border-[#bec9c5]/50 dark:border-slate-700">
          {table.getAllLeafColumns().filter((col) => col.getCanFilter()).map((column) => {
            const meta = column.columnDef.meta as any;
            const filterType = meta?.filterable;
            if (filterType === 'select' && meta?.filterOptions) {
              return (
                <select
                  key={column.id}
                  value={(column.getFilterValue() as string) ?? ''}
                  onChange={(e) => column.setFilterValue(e.target.value || undefined)}
                  className="text-xs px-2 py-1.5 bg-white dark:bg-slate-800 border border-[#bec9c5] dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-brand-600/20 outline-none"
                >
                  <option value="">{column.columnDef.header as string}: All</option>
                  {meta.filterOptions.map((opt: { label: string; value: string }) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              );
            }
            return (
              <input
                key={column.id}
                type="text"
                value={(column.getFilterValue() as string) ?? ''}
                onChange={(e) => column.setFilterValue(e.target.value || undefined)}
                placeholder={`Filter ${column.columnDef.header as string}...`}
                className="text-xs px-2 py-1.5 w-32 bg-white dark:bg-slate-800 border border-[#bec9c5] dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-brand-600/20 outline-none"
              />
            );
          })}
          {columnFilters.length > 0 && (
            <button
              onClick={() => setColumnFilters([])}
              className="text-xs text-slate-500 hover:text-red-500 transition"
            >
              <i className="fa-solid fa-xmark mr-1" />Clear filters
            </button>
          )}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="bg-[#f1f8f7] dark:bg-slate-800/50">
                {headerGroup.headers.map((header) => {
                  const meta = header.column.columnDef.meta as any;
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      className={`
                        ${headerPadding} text-left text-xs font-semibold uppercase tracking-wider
                        text-slate-500 dark:text-slate-400
                        ${canSort ? 'cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300' : ''}
                        ${meta?.headerClassName || ''}
                      `.trim()}
                      onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                      style={header.column.columnDef.size ? { width: header.column.columnDef.size } : undefined}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                        {canSort && sorted && (
                          <i className={`fa-solid fa-chevron-${sorted === 'asc' ? 'up' : 'down'} text-[10px]`} />
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                className={`
                  transition-all duration-200 ease-in-out
                  ${row.getIsSelected() ? 'bg-brand-50/30 dark:bg-brand-900/20' : ''}
                  ${onRowClick ? 'cursor-pointer hover:bg-brand-50/70 dark:hover:bg-brand-900/10' : 'hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/50'}
                `.trim()}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              >
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta as any;
                  return (
                    <td
                      key={cell.id}
                      className={`${cellPadding} text-sm text-slate-700 dark:text-slate-300 ${meta?.className || ''}`}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPageCount > 1 && (
        <div className="flex items-center justify-between px-6 py-3 border-t border-[#bec9c5]/50 bg-white dark:border-slate-700 dark:bg-slate-800">
          <span className="text-sm text-slate-500 dark:text-slate-400">
            Showing {currentPage * pagination.pageSize + 1}-{Math.min((currentPage + 1) * pagination.pageSize, totalRowCount)} of {totalRowCount}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className="px-3 py-1.5 text-sm rounded-xl border border-[#bec9c5] dark:border-slate-700 text-brand-800 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-800 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <i className="fa-solid fa-chevron-left text-xs" />
            </button>
            {getPaginationRange(currentPage, totalPageCount).map((pageNum, i) => (
              pageNum === -1 ? (
                <span key={`ellipsis-${i}`} className="px-2 text-slate-400">...</span>
              ) : (
                <button
                  key={pageNum}
                  onClick={() => table.setPageIndex(pageNum)}
                  className={`
                    px-3 py-1.5 text-sm rounded-xl transition
                    ${pageNum === currentPage
                      ? 'bg-brand-700 text-white'
                      : 'border border-[#bec9c5] dark:border-slate-700 text-brand-800 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-800'}
                  `.trim()}
                >
                  {pageNum + 1}
                </button>
              )
            ))}
            <button
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className="px-3 py-1.5 text-sm rounded-xl border border-[#bec9c5] dark:border-slate-700 text-brand-800 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-800 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <i className="fa-solid fa-chevron-right text-xs" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}


function getPaginationRange(current: number, total: number): number[] {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i);
  if (current < 3) return [0, 1, 2, 3, -1, total - 1];
  if (current > total - 4) return [0, -1, total - 4, total - 3, total - 2, total - 1];
  return [0, -1, current - 1, current, current + 1, -1, total - 1];
}


function ColumnVisibilityDropdown<T>({ table, columns }: { table: any; columns: Column<T>[] }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="px-3 py-2 text-xs font-medium text-brand-800 dark:text-slate-300 bg-brand-50 dark:bg-slate-900/50 border border-[#bec9c5] dark:border-slate-700 rounded-xl hover:bg-brand-100 dark:hover:bg-slate-800 transition"
      >
        <i className="fa-solid fa-columns mr-1.5" />Columns
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-1 z-20 bg-white dark:bg-slate-800 border border-[#bec9c5]/70 dark:border-slate-700 rounded-2xl shadow-soft py-1 min-w-[180px]">
            {table.getAllLeafColumns()
              .filter((col: any) => col.id !== '__select')
              .map((column: any) => (
                <label
                  key={column.id}
                  className="flex items-center gap-2 px-3 py-1.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={column.getIsVisible()}
                    onChange={column.getToggleVisibilityHandler()}
                    className="rounded border-slate-300 dark:border-slate-600 text-brand-600 focus:ring-brand-500 h-3.5 w-3.5"
                  />
                  {columns.find((c) => c.key === column.id)?.header ?? column.id}
                </label>
              ))}
          </div>
        </>
      )}
    </div>
  );
}


function ExportDropdown({ onCSV, onExcel }: { onCSV: () => void; onExcel: () => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="px-3 py-2 text-xs font-medium text-brand-800 dark:text-slate-300 bg-brand-50 dark:bg-slate-900/50 border border-[#bec9c5] dark:border-slate-700 rounded-xl hover:bg-brand-100 dark:hover:bg-slate-800 transition"
      >
        <i className="fa-solid fa-download mr-1.5" />Export
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-1 z-20 bg-white dark:bg-slate-800 border border-[#bec9c5]/70 dark:border-slate-700 rounded-2xl shadow-soft py-1 min-w-[140px]">
            <button
              onClick={() => { onCSV(); setOpen(false); }}
              className="w-full text-left px-3 py-1.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <i className="fa-solid fa-file-csv mr-2 text-green-600" />CSV
            </button>
            <button
              onClick={() => { onExcel(); setOpen(false); }}
              className="w-full text-left px-3 py-1.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <i className="fa-solid fa-file-excel mr-2 text-emerald-600" />Excel
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default DataTable;
