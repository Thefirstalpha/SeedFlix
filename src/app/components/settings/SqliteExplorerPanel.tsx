import React from 'react';
import { ChevronLeft, ChevronRight, Search, Trash2 } from 'lucide-react';
import type {
  DatabaseOverviewResponse,
  DatabaseTableBrowseResponse,
} from '../../services/settingService';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

function getRowPrimaryKey(row: Record<string, unknown>, pkName: string | null, idx: number): string {
  if (!pkName) return String(idx);
  const raw = row[pkName];
  if (typeof raw === 'string' || typeof raw === 'number') {
    return String(raw);
  }
  return String(idx);
}

export interface SqliteExplorerPanelProps {
  overview: DatabaseOverviewResponse | null;
  selectedTable: string;
  onSelectTable: (name: string) => void;
  tableSearch: string;
  onSearchChange: (val: string) => void;
  tableData: DatabaseTableBrowseResponse | null;
  isLoadingTable: boolean;
  deletingRowId: string | null;
  onDeleteRow: (rowId: string) => void;
  tablePage: number;
  onPageChange: (nextPage: number) => void;
  isFr: boolean;
  loadingLabel: string;
}

export function SqliteExplorerPanel({
  overview,
  selectedTable,
  onSelectTable,
  tableSearch,
  onSearchChange,
  tableData,
  isLoadingTable,
  deletingRowId,
  onDeleteRow,
  tablePage,
  onPageChange,
  isFr,
  loadingLabel,
}: Readonly<SqliteExplorerPanelProps>) {
  const colSpan = (tableData?.columns.length || 1) + 1;

  let tableBodyContent: React.ReactNode;
  if (isLoadingTable) {
    tableBodyContent = (
      <tr>
        <td colSpan={colSpan} className="px-4 py-8 text-center text-white/50">
          {loadingLabel}
        </td>
      </tr>
    );
  } else if (!tableData || tableData.rows.length === 0) {
    tableBodyContent = (
      <tr>
        <td colSpan={colSpan} className="px-4 py-8 text-center text-white/50">
          {isFr ? 'Aucune ligne trouvée' : 'No rows found'}
        </td>
      </tr>
    );
  } else {
    const pkName = tableData.primaryKey;
    tableBodyContent = tableData.rows.map((row, idx) => {
      const rowPk = getRowPrimaryKey(row, pkName, idx);
      return (
        <tr key={rowPk} className="hover:bg-white/5 transition-colors">
          {tableData.columns.map((col) => {
            const text = formatCellValue(row[col]);
            return (
              <td
                key={col}
                title={text}
                className="px-3 py-2 font-mono text-white/85 max-w-[220px] truncate whitespace-nowrap"
              >
                {text}
              </td>
            );
          })}
          {tableData.deletable && pkName && (
            <td className="px-3 py-2 text-right">
              <button
                type="button"
                disabled={deletingRowId === rowPk}
                onClick={() => onDeleteRow(rowPk)}
                title={isFr ? 'Supprimer cette ligne' : 'Delete row'}
                className="p-1 rounded text-white/40 hover:text-red-300 hover:bg-red-500/15 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </td>
          )}
        </tr>
      );
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(overview?.tables || []).map((tbl) => (
            <button
              key={tbl.name}
              type="button"
              onClick={() => onSelectTable(tbl.name)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono transition-colors ${
                selectedTable === tbl.name
                  ? 'border-teal-400/50 bg-teal-500/20 text-teal-100'
                  : 'border-white/10 bg-slate-950/50 text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              <span>{tbl.name}</span>
              <span className="px-1.5 py-0.5 rounded bg-black/40 text-[10px] text-white/75">
                {tbl.rowCount}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="text"
            value={tableSearch}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={isFr ? 'Rechercher dans la table...' : 'Search in table...'}
            className="pl-8 h-9 bg-slate-950/75 border-white/15 text-white text-xs"
          />
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-slate-950/60 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-white/5 text-white/70">
                {(tableData?.columns || []).map((col) => (
                  <th key={col} className="px-3 py-2.5 font-mono font-medium whitespace-nowrap">
                    {col}
                  </th>
                ))}
                {tableData?.deletable && <th className="px-3 py-2.5 text-right w-12" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">{tableBodyContent}</tbody>
          </table>
        </div>

        {tableData && tableData.totalPages > 1 && (
          <div className="flex items-center justify-between px-3 py-2.5 border-t border-white/10 bg-white/5 text-xs text-white/70">
            <span>
              {isFr
                ? `Page ${tableData.page} / ${tableData.totalPages} (${tableData.total} lignes)`
                : `Page ${tableData.page} / ${tableData.totalPages} (${tableData.total} rows)`}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={tablePage <= 1 || isLoadingTable}
                onClick={() => onPageChange(Math.max(1, tablePage - 1))}
                className="h-7 px-2 border-white/15 bg-transparent text-white hover:bg-white/10"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={tablePage >= tableData.totalPages || isLoadingTable}
                onClick={() => onPageChange(tablePage + 1)}
                className="h-7 px-2 border-white/15 bg-transparent text-white hover:bg-white/10"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
