import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileJson,
  HardDrive,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { useI18n } from '../../i18n/LanguageProvider';
import {
  browseDatabaseTable,
  DatabaseNamespaceEntry,
  DatabaseOverviewResponse,
  DatabaseTableBrowseResponse,
  deleteDatabaseNamespace,
  deleteDatabaseTableRow,
  getDatabaseExportUrl,
  getDatabaseNamespace,
  getDatabaseOverview,
  listDatabaseNamespaces,
  listUserDatabaseEntries,
  listUsers,
  updateDatabaseNamespace,
  User,
  UserDatabaseEntryMeta,
  vacuumDatabase,
} from '../../services/authService';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Textarea } from '../ui/textarea';

type TranslateFn = ReturnType<typeof useI18n>['t'];
type TranslateKey = Parameters<TranslateFn>[0];

interface DatabaseSelectableListItem {
  key: string;
  title: string;
  subtitle?: string;
  isSelected: boolean;
  onSelect: () => void;
}

interface DatabaseSelectableListProps {
  t: TranslateFn;
  title: string;
  isLoading: boolean;
  items: DatabaseSelectableListItem[];
  emptyMessageKey?: TranslateKey;
  onReload: () => void;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = (bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 2);
  return `${val} ${units[idx]}`;
}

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

function getNamespaceSubtitle(meta: UserDatabaseEntryMeta | undefined, isFr: boolean): string {
  if (meta) {
    return `${formatBytes(meta.sizeBytes)} • ${new Date(meta.updatedAt).toLocaleDateString()}`;
  }
  return isFr ? 'Absent' : 'Missing';
}

function getJsonValidityLabel(valid: boolean, isFr: boolean): string {
  if (valid) {
    return isFr ? 'JSON valide' : 'Valid JSON';
  }
  return isFr ? 'JSON invalide' : 'Invalid JSON';
}

function renderDatabaseListContent(
  isLoading: boolean,
  items: DatabaseSelectableListProps['items'],
  emptyMessageKey: string,
  t: (key: string) => string,
) {
  if (isLoading) {
    return <p className="text-sm text-white/60">{t('common.loading')}</p>;
  }
  if (items.length === 0) {
    return <p className="text-sm text-white/60">{t(emptyMessageKey)}</p>;
  }
  return (
    <div className="space-y-2 max-h-56 sm:max-h-72 lg:max-h-[480px] overflow-y-auto pr-1">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={item.onSelect}
          className={`w-full rounded-md border px-3 py-2 text-left transition-colors min-w-0 max-w-full ${
            item.isSelected
              ? 'border-teal-400/40 bg-teal-500/15 text-teal-100'
              : 'border-white/10 bg-slate-950/50 text-white/80 hover:bg-white/5'
          }`}
        >
          <p className="font-mono text-xs sm:text-sm truncate">{item.title}</p>
          {item.subtitle ? (
            <p className="mt-1 text-xs text-white/50 truncate">{item.subtitle}</p>
          ) : null}
        </button>
      ))}
    </div>
  );
}

const DatabaseSelectableList: React.FC<Readonly<DatabaseSelectableListProps>> = ({
  t,
  title,
  isLoading,
  items,
  emptyMessageKey = 'settings.database.empty',
  onReload,
  searchValue,
  onSearchChange,
  searchPlaceholder,
}) => (
  <div className="w-full space-y-3 rounded-lg border border-white/10 bg-slate-900/40 p-3.5 sm:p-4 min-w-0 max-w-full">
    <div className="flex items-center justify-between gap-2 min-w-0">
      <h3 className="font-medium text-white truncate text-sm sm:text-base">{title}</h3>
      <Button
        type="button"
        variant="outline"
        onClick={onReload}
        className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white shrink-0 text-xs px-2.5 sm:px-3 h-8"
      >
        {t('settings.database.refreshList')}
      </Button>
    </div>

    {onSearchChange && (
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-white/40 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          type="text"
          value={searchValue ?? ''}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder || 'Filtrer...'}
          className="pl-8 h-8 bg-slate-950/75 border-white/10 text-white text-xs"
        />
      </div>
    )}

    {renderDatabaseListContent(isLoading, items, emptyMessageKey, t)}
  </div>
);

export interface DatabaseRawEditorPanelProps {
  t: TranslateFn;
  selectedNamespace: string | null;
  isLoadingValue: boolean;
  isSavingValue: boolean;
  rawValue: string;
  onRawValueChange: (value: string) => void;
  onReload: () => void;
  onPrettyFormat: () => void;
  onSave: () => void;
  message?: string | null;
  error?: string | null;
}

interface DatabaseUsersListProps {
  t: TranslateFn;
  isLoading: boolean;
  users: User[];
  selectedUser: User | null;
  onReload: () => void;
  onSelect: (user: User) => void;
}

export const DatabaseUserList: React.FC<DatabaseUsersListProps> = ({
  t,
  isLoading,
  users,
  selectedUser,
  onReload,
  onSelect,
}) => (
  <DatabaseSelectableList
    t={t}
    title={t('settings.users.managingUsers')}
    isLoading={isLoading}
    items={users.map((entry) => ({
      key: String(entry.id),
      title: entry.username,
      isSelected: selectedUser?.id === entry.id,
      onSelect: () => onSelect(entry),
    }))}
    onReload={onReload}
  />
);

export const DatabaseRawEditorPanel: React.FC<DatabaseRawEditorPanelProps> = ({
  t,
  selectedNamespace,
  isLoadingValue,
  isSavingValue,
  rawValue,
  onRawValueChange,
  onReload,
  onPrettyFormat,
  onSave,
  message,
  error,
}) => (
  <div className="w-full space-y-4 rounded-lg border border-white/10 bg-slate-900/40 p-3.5 sm:p-4 min-w-0 max-w-full">
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
      <div className="min-w-0 flex-1">
        <h3
          className="font-medium text-white truncate text-sm sm:text-base"
          title={selectedNamespace || undefined}
        >
          {selectedNamespace || t('settings.database.noSelection')}
        </h3>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <Button
          type="button"
          variant="outline"
          onClick={() => onReload()}
          disabled={!selectedNamespace || isLoadingValue || isSavingValue}
          className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white text-xs px-2.5 sm:px-3 h-8"
        >
          {t('settings.database.reload')}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => onPrettyFormat()}
          disabled={!selectedNamespace || isLoadingValue || isSavingValue}
          className="border-white/15 bg-transparent text-white hover:bg-white/10 hover:text-white text-xs px-2.5 sm:px-3 h-8"
        >
          {t('settings.database.prettyFormat')}
        </Button>
        <Button
          type="button"
          onClick={() => onSave()}
          disabled={!selectedNamespace || isLoadingValue || isSavingValue}
          className="bg-teal-600 hover:bg-teal-700 text-white text-xs px-3 sm:px-4 h-8"
        >
          {isSavingValue ? t('common.saving') : t('common.save')}
        </Button>
      </div>
    </div>

    <div className="space-y-2 min-w-0 max-w-full">
      <Label htmlFor="database-raw-value">{t('settings.database.rawEditor')}</Label>
      <div className="w-full min-w-0 max-w-full overflow-hidden rounded-md">
        <Textarea
          id="database-raw-value"
          value={rawValue}
          onChange={(event) => onRawValueChange(event.currentTarget.value)}
          disabled={!selectedNamespace || isLoadingValue}
          className="min-h-[320px] sm:min-h-[420px] max-h-[600px] w-full max-w-full min-w-0 bg-slate-950 border-white/10 font-mono text-xs sm:text-sm text-white resize-y overflow-x-auto [field-sizing:fixed]"
          style={{ fieldSizing: 'fixed' } as React.CSSProperties}
          spellCheck={false}
        />
      </div>
    </div>

    {message ? <p className="text-sm text-emerald-300 break-words">{message}</p> : null}
    {error ? <p className="text-sm text-red-300 break-words">{error}</p> : null}
  </div>
);

function SqliteExplorerPanel({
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
}: Readonly<{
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
}>) {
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

export function SettingDatabase() {
  const { t, language } = useI18n();
  const isFr = language === 'fr';
  const { isAuthenticated, user } = useAuth();
  const isAdmin = isAuthenticated && user?.username === 'admin';

  const [activeMode, setActiveMode] = useState<'explorer' | 'kv'>('explorer');

  // Overview & maintenance state
  const [overview, setOverview] = useState<DatabaseOverviewResponse | null>(null);
  const [isLoadingOverview, setIsLoadingOverview] = useState(false);
  const [isVacuuming, setIsVacuuming] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState<string | null>(null);
  const [maintenanceError, setMaintenanceError] = useState<string | null>(null);

  // Table explorer state
  const [selectedTable, setSelectedTable] = useState('indexer_availability');
  const [tableData, setTableData] = useState<DatabaseTableBrowseResponse | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [tablePage, setTablePage] = useState(1);
  const [isLoadingTable, setIsLoadingTable] = useState(false);
  const [deletingRowId, setDeletingRowId] = useState<string | null>(null);

  // KV Store raw editor state
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [databaseNamespaces, setDatabaseNamespaces] = useState<DatabaseNamespaceEntry[]>([]);
  const [namespaceSearch, setNamespaceSearch] = useState('');
  const [onlyPresentNamespaces, setOnlyPresentNamespaces] = useState(true);
  const [userEntries, setUserEntries] = useState<UserDatabaseEntryMeta[]>([]);
  const [selectedDatabaseNamespace, setSelectedDatabaseNamespace] = useState('');
  const [databaseRawValue, setDatabaseRawValue] = useState('');
  const [initialDatabaseRawValue, setInitialDatabaseRawValue] = useState('');
  const [entryExistsForUser, setEntryExistsForUser] = useState(true);
  const [copiedJson, setCopiedJson] = useState(false);
  const [isDeletingKvEntry, setIsDeletingKvEntry] = useState(false);
  const [databaseMessage, setDatabaseMessage] = useState<string | null>(null);
  const [databaseError, setDatabaseError] = useState<string | null>(null);
  const [isLoadingDatabaseNamespaces, setIsLoadingDatabaseNamespaces] = useState(false);
  const [isLoadingDatabaseUsers, setIsLoadingDatabaseUsers] = useState(false);
  const [isLoadingDatabaseValue, setIsLoadingDatabaseValue] = useState(false);
  const [isSavingDatabaseValue, setIsSavingDatabaseValue] = useState(false);

  const userEntriesMap = useMemo(() => {
    const map = new Map<string, UserDatabaseEntryMeta>();
    for (const entry of userEntries) {
      map.set(entry.namespace, entry);
    }
    return map;
  }, [userEntries]);

  const jsonValidation = useMemo(() => {
    if (!databaseRawValue.trim()) {
      return { valid: false, sizeBytes: 0 };
    }
    const sizeBytes = new globalThis.Blob([databaseRawValue]).size;
    try {
      JSON.parse(databaseRawValue);
      return { valid: true, sizeBytes };
    } catch {
      return { valid: false, sizeBytes };
    }
  }, [databaseRawValue]);

  const hasUnsavedChanges = databaseRawValue !== initialDatabaseRawValue;

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return q ? users.filter((u) => u.username.toLowerCase().includes(q)) : users;
  }, [users, userSearch]);

  const filteredNamespaces = useMemo(() => {
    const q = namespaceSearch.trim().toLowerCase();
    return databaseNamespaces.filter((ns) => {
      if (q && !ns.namespace.toLowerCase().includes(q)) return false;
      if (onlyPresentNamespaces && selectedUser && !userEntriesMap.has(ns.namespace)) {
        return false;
      }
      return true;
    });
  }, [databaseNamespaces, namespaceSearch, onlyPresentNamespaces, selectedUser, userEntriesMap]);

  const totalRows = useMemo(
    () => (overview?.tables || []).reduce((acc, tbl) => acc + tbl.rowCount, 0),
    [overview],
  );

  const fetchOverview = useCallback(async () => {
    setIsLoadingOverview(true);
    try {
      const data = await getDatabaseOverview();
      setOverview(data);
    } catch (err) {
      setMaintenanceError(err instanceof Error ? err.message : t('settings.database.loadFailed'));
    } finally {
      setIsLoadingOverview(false);
    }
  }, [t]);

  const fetchTableData = useCallback(async () => {
    if (!selectedTable) return;
    setIsLoadingTable(true);
    try {
      const data = await browseDatabaseTable(selectedTable, {
        page: tablePage,
        limit: 20,
        q: tableSearch,
      });
      setTableData(data);
    } catch (err) {
      setMaintenanceError(err instanceof Error ? err.message : t('settings.database.loadFailed'));
    } finally {
      setIsLoadingTable(false);
    }
  }, [selectedTable, tablePage, tableSearch, t]);

  const handleVacuum = async () => {
    setIsVacuuming(true);
    setMaintenanceMessage(null);
    setMaintenanceError(null);
    try {
      const res = await vacuumDatabase();
      await fetchOverview();
      setMaintenanceMessage(
        isFr
          ? `Base compactée (${formatBytes(res.fileSizeBytes)})`
          : `Database compacted (${formatBytes(res.fileSizeBytes)})`,
      );
    } catch (err) {
      setMaintenanceError(err instanceof Error ? err.message : 'VACUUM failed');
    } finally {
      setIsVacuuming(false);
    }
  };

  const handleDeleteRow = async (rowId: string) => {
    if (!tableData?.deletable) return;
    setDeletingRowId(rowId);
    setMaintenanceError(null);
    try {
      await deleteDatabaseTableRow(selectedTable, rowId);
      await Promise.all([fetchTableData(), fetchOverview()]);
    } catch (err) {
      setMaintenanceError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingRowId(null);
    }
  };

  const clearDatabaseFeedback = useCallback(() => {
    setDatabaseError(null);
    setDatabaseMessage(null);
  }, []);

  const fetchAndSetDatabaseNamespaces = useCallback(async () => {
    setIsLoadingDatabaseNamespaces(true);
    try {
      const response = await listDatabaseNamespaces();
      const namespaces = Array.isArray(response.namespaces) ? response.namespaces : [];
      setDatabaseNamespaces(namespaces);
      if (namespaces.length === 0) {
        setDatabaseRawValue('');
      }
      setSelectedDatabaseNamespace((current) => {
        if (current && namespaces.some((entry) => entry.namespace === current)) {
          return current;
        }
        return namespaces[0]?.namespace || '';
      });
    } catch (err) {
      setDatabaseError(err instanceof Error ? err.message : t('settings.database.loadFailed'));
    } finally {
      setIsLoadingDatabaseNamespaces(false);
    }
  }, [t]);

  const fetchAndSetDatabaseUsers = useCallback(async () => {
    setIsLoadingDatabaseUsers(true);
    try {
      const fetchedUsers = await listUsers(true);
      setUsers(fetchedUsers);
      setSelectedUser((current: User | null) => {
        if (current && fetchedUsers.some((entry) => entry.id === current.id)) {
          return current;
        }
        return fetchedUsers[0] || null;
      });
    } catch (err) {
      setDatabaseError(err instanceof Error ? err.message : t('settings.database.loadFailed'));
    } finally {
      setIsLoadingDatabaseUsers(false);
    }
  }, [t]);

  const fetchUserEntries = useCallback(async (userId: number) => {
    try {
      const res = await listUserDatabaseEntries(userId);
      setUserEntries(Array.isArray(res.entries) ? res.entries : []);
    } catch {
      setUserEntries([]);
    }
  }, []);

  const handleDatabaseReload = useCallback(async () => {
    if (!selectedDatabaseNamespace || !selectedUser) {
      return;
    }

    clearDatabaseFeedback();
    if (!userEntriesMap.has(selectedDatabaseNamespace)) {
      setEntryExistsForUser(false);
      setDatabaseRawValue('');
      setInitialDatabaseRawValue('');
      return;
    }

    setEntryExistsForUser(true);
    setIsLoadingDatabaseValue(true);
    try {
      const entry = await getDatabaseNamespace(selectedUser.id, selectedDatabaseNamespace);
      const formatted = JSON.stringify(entry ?? {}, null, 2);
      setDatabaseRawValue(formatted);
      setInitialDatabaseRawValue(formatted);
    } catch (reloadError) {
      setDatabaseError(
        reloadError instanceof Error ? reloadError.message : t('settings.database.entryLoadFailed'),
      );
    } finally {
      setIsLoadingDatabaseValue(false);
    }
  }, [clearDatabaseFeedback, selectedDatabaseNamespace, selectedUser, t, userEntriesMap]);

  const handleDatabaseNamespacesReload = useCallback(async () => {
    clearDatabaseFeedback();
    await fetchAndSetDatabaseNamespaces();
    setDatabaseMessage(t('settings.database.listReloaded'));
  }, [clearDatabaseFeedback, fetchAndSetDatabaseNamespaces, t]);

  const handleDatabaseUsersReload = useCallback(async () => {
    clearDatabaseFeedback();
    await fetchAndSetDatabaseUsers();
    setDatabaseMessage(t('settings.database.listReloaded'));
  }, [clearDatabaseFeedback, fetchAndSetDatabaseUsers, t]);

  const handleDatabasePrettyFormat = useCallback(() => {
    setDatabaseError(null);
    try {
      const prettyValue = JSON.stringify(JSON.parse(databaseRawValue), null, 2);
      setDatabaseRawValue(prettyValue);
    } catch {
      setDatabaseError(t('settings.database.invalidJson'));
    }
  }, [databaseRawValue, t]);

  const handleDatabaseMinify = useCallback(() => {
    setDatabaseError(null);
    try {
      const minified = JSON.stringify(JSON.parse(databaseRawValue));
      setDatabaseRawValue(minified);
    } catch {
      setDatabaseError(t('settings.database.invalidJson'));
    }
  }, [databaseRawValue, t]);

  const handleCopyJson = useCallback(async () => {
    if (!databaseRawValue) return;
    try {
      await navigator.clipboard.writeText(databaseRawValue);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // ignore
    }
  }, [databaseRawValue]);

  const handleDatabaseSave = useCallback(async () => {
    if (!selectedDatabaseNamespace || !selectedUser) {
      return;
    }

    clearDatabaseFeedback();
    setIsSavingDatabaseValue(true);
    try {
      await updateDatabaseNamespace(selectedUser.id, selectedDatabaseNamespace, databaseRawValue);
      setInitialDatabaseRawValue(databaseRawValue);
      setEntryExistsForUser(true);
      await Promise.all([fetchUserEntries(selectedUser.id), fetchOverview()]);
      setDatabaseMessage(t('settings.database.saved'));
    } catch (saveError) {
      setDatabaseError(
        saveError instanceof Error ? saveError.message : t('settings.database.saveFailed'),
      );
    } finally {
      setIsSavingDatabaseValue(false);
    }
  }, [
    clearDatabaseFeedback,
    databaseRawValue,
    fetchOverview,
    fetchUserEntries,
    selectedDatabaseNamespace,
    selectedUser,
    t,
  ]);

  const handleDeleteKvEntry = useCallback(async () => {
    if (!selectedDatabaseNamespace || !selectedUser || !entryExistsForUser) return;
    clearDatabaseFeedback();
    setIsDeletingKvEntry(true);
    try {
      await deleteDatabaseNamespace(selectedUser.id, selectedDatabaseNamespace);
      setDatabaseRawValue('');
      setInitialDatabaseRawValue('');
      setEntryExistsForUser(false);
      await Promise.all([fetchUserEntries(selectedUser.id), fetchOverview()]);
      setDatabaseMessage(isFr ? 'Entrée supprimée' : 'Entry deleted');
    } catch (err) {
      setDatabaseError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setIsDeletingKvEntry(false);
    }
  }, [
    clearDatabaseFeedback,
    entryExistsForUser,
    fetchOverview,
    fetchUserEntries,
    isFr,
    selectedDatabaseNamespace,
    selectedUser,
  ]);

  useEffect(() => {
    if (!isAdmin) return;
    void fetchOverview();
    void fetchAndSetDatabaseNamespaces();
    void fetchAndSetDatabaseUsers();
  }, [fetchOverview, fetchAndSetDatabaseNamespaces, fetchAndSetDatabaseUsers, isAdmin]);

  useEffect(() => {
    if (!isAdmin || !selectedUser) return;
    void fetchUserEntries(selectedUser.id);
  }, [fetchUserEntries, isAdmin, selectedUser]);

  useEffect(() => {
    if (!isAdmin || activeMode !== 'explorer') return;
    void fetchTableData();
  }, [activeMode, fetchTableData, isAdmin]);

  useEffect(() => {
    if (!isAdmin || activeMode !== 'kv' || !selectedDatabaseNamespace || !selectedUser) {
      return;
    }
    void handleDatabaseReload();
  }, [activeMode, handleDatabaseReload, isAdmin, selectedDatabaseNamespace, selectedUser]);

  return (
    <Card className="border-teal-500/30 bg-teal-950/15 text-white w-full max-w-full overflow-hidden">
      <CardHeader className="p-4 sm:p-6 pb-2 sm:pb-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <CardTitle className="text-teal-200 flex items-center gap-2">
              <Database className="w-5 h-5" />
              {t('settings.database.title')}
            </CardTitle>
            <CardDescription className="text-teal-100/70 mt-1">
              {t('settings.database.description')}
            </CardDescription>
          </div>

          {/* Maintenance Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {overview && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-black/25 text-xs text-white/80">
                <HardDrive className="w-3.5 h-3.5 text-teal-300" />
                <strong>{formatBytes(overview.fileSizeBytes)}</strong>
                <span className="text-white/40">•</span>
                <span>
                  {totalRows} {isFr ? 'lignes' : 'rows'}
                </span>
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isVacuuming}
              onClick={() => void handleVacuum()}
              className="border-white/15 bg-white/5 text-white hover:bg-white/10 gap-1.5 h-8 text-xs"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isVacuuming ? 'animate-spin' : ''}`} />
              {isFr ? 'Compacter (VACUUM)' : 'Compact (VACUUM)'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              asChild
              className="border-teal-400/30 bg-teal-500/10 text-teal-100 hover:bg-teal-500/20 gap-1.5 h-8 text-xs"
            >
              <a href={getDatabaseExportUrl()} download>
                <Download className="w-3.5 h-3.5" />
                {isFr ? 'Sauvegarde .db' : 'Backup .db'}
              </a>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isLoadingOverview}
              onClick={() => {
                void fetchOverview();
                if (activeMode === 'explorer') void fetchTableData();
              }}
              className="border-white/15 bg-white/5 text-white hover:bg-white/10 h-8 w-8 p-0"
              title={t('common.refresh')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOverview ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 p-4 sm:p-6">
        {maintenanceMessage && (
          <p className="text-sm text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
            {maintenanceMessage}
          </p>
        )}
        {maintenanceError && (
          <p className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            {maintenanceError}
          </p>
        )}

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-white/10 bg-black/25 p-1 gap-1">
            <button
              type="button"
              onClick={() => setActiveMode('explorer')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeMode === 'explorer'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              {isFr ? 'Explorateur SQLite' : 'SQLite Explorer'}
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('kv')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeMode === 'kv'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              {isFr ? 'Éditeur KV Store (JSON)' : 'KV Store Editor (JSON)'}
            </button>
          </div>
        </div>

        {activeMode === 'explorer' ? (
          <SqliteExplorerPanel
            overview={overview}
            selectedTable={selectedTable}
            onSelectTable={(name) => {
              setSelectedTable(name);
              setTablePage(1);
            }}
            tableSearch={tableSearch}
            onSearchChange={(val) => {
              setTableSearch(val);
              setTablePage(1);
            }}
            tableData={tableData}
            isLoadingTable={isLoadingTable}
            deletingRowId={deletingRowId}
            onDeleteRow={(rowId) => void handleDeleteRow(rowId)}
            tablePage={tablePage}
            onPageChange={setTablePage}
            isFr={isFr}
            loadingLabel={t('common.loading')}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
              <span className="break-words">{t('settings.database.warning')}</span>
              <label className="inline-flex items-center gap-2 text-xs text-white/85 shrink-0 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyPresentNamespaces}
                  onChange={(e) => setOnlyPresentNamespaces(e.target.checked)}
                  className="rounded border-white/25 bg-slate-900 text-teal-500"
                />
                {isFr ? 'Uniquement présents pour l’utilisateur' : 'Only present for user'}
              </label>
            </div>

            <div className="grid gap-6 xl:grid-cols-[minmax(0,240px)_minmax(0,260px)_minmax(0,1fr)] lg:grid-cols-[minmax(0,210px)_minmax(0,230px)_minmax(0,1fr)] grid-cols-1 w-full min-w-0">
              <DatabaseSelectableList
                t={t}
                title={t('settings.users.managingUsers')}
                isLoading={isLoadingDatabaseUsers}
                searchValue={userSearch}
                onSearchChange={setUserSearch}
                searchPlaceholder={isFr ? 'Filtrer les utilisateurs...' : 'Filter users...'}
                items={filteredUsers.map((entry) => ({
                  key: String(entry.id),
                  title: entry.username,
                  subtitle: `ID #${entry.id}`,
                  isSelected: selectedUser?.id === entry.id,
                  onSelect: () => setSelectedUser(entry),
                }))}
                onReload={handleDatabaseUsersReload}
              />

              <DatabaseSelectableList
                t={t}
                title={`${t('settings.database.namespaces')} (${filteredNamespaces.length})`}
                isLoading={isLoadingDatabaseNamespaces}
                searchValue={namespaceSearch}
                onSearchChange={setNamespaceSearch}
                searchPlaceholder={isFr ? 'Filtrer les namespaces...' : 'Filter namespaces...'}
                items={filteredNamespaces.map((entry) => {
                  const meta = userEntriesMap.get(entry.namespace);
                  return {
                    key: entry.namespace,
                    title: entry.namespace,
                    subtitle: getNamespaceSubtitle(meta, isFr),
                    isSelected: selectedDatabaseNamespace === entry.namespace,
                    onSelect: () => setSelectedDatabaseNamespace(entry.namespace),
                  };
                })}
                onReload={handleDatabaseNamespacesReload}
              />

              <div className="w-full space-y-4 rounded-lg border border-white/10 bg-slate-900/40 p-3.5 sm:p-4 min-w-0 max-w-full">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3
                      className="font-medium text-white truncate text-sm sm:text-base font-mono"
                      title={selectedDatabaseNamespace || undefined}
                    >
                      {selectedUser ? `${selectedUser.username} / ` : ''}
                      {selectedDatabaseNamespace || t('settings.database.noSelection')}
                    </h3>
                    {selectedDatabaseNamespace && entryExistsForUser && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded-full border ${
                            jsonValidation.valid
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                              : 'border-red-500/40 bg-red-500/15 text-red-200'
                          }`}
                        >
                          {getJsonValidityLabel(jsonValidation.valid, isFr)}
                        </span>
                        <span className="text-white/50">{formatBytes(jsonValidation.sizeBytes)}</span>
                        {hasUnsavedChanges && (
                          <span className="px-2 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-200">
                            {isFr ? 'Modifié' : 'Unsaved'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleCopyJson()}
                      disabled={!databaseRawValue}
                      className="border-white/15 bg-transparent text-white hover:bg-white/10 text-xs px-2.5 h-8 gap-1"
                    >
                      {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                      <span className="hidden sm:inline">{copiedJson ? t('common.copied') : t('common.copy')}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleDatabasePrettyFormat}
                      disabled={!selectedDatabaseNamespace || isLoadingDatabaseValue || isSavingDatabaseValue || !entryExistsForUser}
                      className="border-white/15 bg-transparent text-white hover:bg-white/10 text-xs px-2.5 h-8"
                    >
                      {t('settings.database.prettyFormat')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleDatabaseMinify}
                      disabled={!selectedDatabaseNamespace || isLoadingDatabaseValue || isSavingDatabaseValue || !entryExistsForUser}
                      title={isFr ? 'Minifier JSON' : 'Minify JSON'}
                      className="border-white/15 bg-transparent text-white hover:bg-white/10 text-xs px-2.5 h-8 gap-1"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleDatabaseReload()}
                      disabled={!selectedDatabaseNamespace || isLoadingDatabaseValue || isSavingDatabaseValue}
                      className="border-white/15 bg-transparent text-white hover:bg-white/10 text-xs px-2.5 h-8"
                    >
                      {t('settings.database.reload')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleDeleteKvEntry()}
                      disabled={!entryExistsForUser || isDeletingKvEntry || isSavingDatabaseValue}
                      title={isFr ? 'Supprimer cette entrée' : 'Delete entry'}
                      className="border-red-500/30 bg-red-500/10 text-red-200 hover:bg-red-500/20 text-xs px-2.5 h-8"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      onClick={() => void handleDatabaseSave()}
                      disabled={
                        !selectedDatabaseNamespace ||
                        isLoadingDatabaseValue ||
                        isSavingDatabaseValue ||
                        !jsonValidation.valid ||
                        !hasUnsavedChanges
                      }
                      className="bg-teal-600 hover:bg-teal-700 text-white text-xs px-3 sm:px-4 h-8"
                    >
                      {isSavingDatabaseValue ? t('common.saving') : t('common.save')}
                    </Button>
                  </div>
                </div>

                {!entryExistsForUser && selectedDatabaseNamespace ? (
                  <div className="rounded-lg border border-white/10 bg-slate-950/60 p-6 text-center space-y-3">
                    <p className="text-sm text-white/60">
                      {isFr
                        ? `Aucune entrée "${selectedDatabaseNamespace}" enregistrée pour ${selectedUser?.username ?? 'cet utilisateur'}.`
                        : `No "${selectedDatabaseNamespace}" entry stored for ${selectedUser?.username ?? 'this user'}.`}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEntryExistsForUser(true);
                        setDatabaseRawValue('{\n  \n}');
                      }}
                      className="border-teal-400/40 bg-teal-500/10 text-teal-100 hover:bg-teal-500/20 gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {isFr ? 'Initialiser ({})' : 'Initialize ({})'}
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2 min-w-0 max-w-full">
                    <Label htmlFor="database-raw-value">{t('settings.database.rawEditor')}</Label>
                    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-md">
                      <Textarea
                        id="database-raw-value"
                        value={databaseRawValue}
                        onChange={(event) => setDatabaseRawValue(event.currentTarget.value)}
                        disabled={!selectedDatabaseNamespace || isLoadingDatabaseValue}
                        className="min-h-[320px] sm:min-h-[420px] max-h-[600px] w-full max-w-full min-w-0 bg-slate-950 border-white/10 font-mono text-xs sm:text-sm text-white resize-y overflow-x-auto [field-sizing:fixed]"
                        style={{ fieldSizing: 'fixed' } as React.CSSProperties}
                        spellCheck={false}
                      />
                    </div>
                  </div>
                )}

                {databaseMessage ? (
                  <p className="text-sm text-emerald-300 break-words">{databaseMessage}</p>
                ) : null}
                {databaseError ? (
                  <p className="text-sm text-red-300 break-words">{databaseError}</p>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
