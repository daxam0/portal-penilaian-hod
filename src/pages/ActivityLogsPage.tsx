import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Eye,
  FileSpreadsheet,
  History,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { formatAreaLabel, formatStoreLabel } from '../utils/formatters';
import {
  permanentlyDeleteTrashRecord,
  permanentlyDeleteTrashRecordsBatch,
  restoreTrashRecord,
} from '../utils/trashVault';
import type { ActivityLogEntry, DeletedRecordEntry } from '../types';
import {
  Card,
  ConfirmPermanentDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
  SemanticStatusText,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  matchesMultiFilter,
  parseMultiFilter,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';
import {
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
} from '../components/TableActions';

const ACTION_LABELS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  CREATE: { label: 'Tambah', tone: 'success' },
  UPDATE: { label: 'Ubah', tone: 'neutral' },
  DELETE: { label: 'Hapus (Sampah)', tone: 'warning' },
  RESTORE: { label: 'Restore Data', tone: 'success' },
  PERMANENT_DELETE: { label: 'Hapus Permanen', tone: 'danger' },
  SUBMIT: { label: 'Menilai', tone: 'success' },
  GANTI_PENILAI: { label: 'Ganti Penilai', tone: 'warning' },
  MUTASI_TOKO: { label: 'Mutasi Toko', tone: 'warning' },
  BAGIKAN_HASIL: { label: 'Bagikan Hasil', tone: 'success' },
  PRESENSI: { label: 'Isi Presensi', tone: 'neutral' },
  MONITORING: { label: 'Monitoring', tone: 'neutral' },
};

function formatValuePreview(val: unknown): string {
  if (val === null || val === undefined || val === '') return '-';
  if (typeof val === 'boolean') return val ? 'Ya' : 'Tidak';
  if (Array.isArray(val)) return val.length === 0 ? '[]' : val.join(', ');
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function summarizeBeforeAfter(entry: ActivityLogEntry): {
  beforeText: string;
  afterText: string;
} {
  const beforeEntries = entry.before_data ? Object.entries(entry.before_data) : [];
  const afterEntries = entry.after_data ? Object.entries(entry.after_data) : [];
  const beforeText =
    beforeEntries.length > 0
      ? beforeEntries
          .slice(0, 3)
          .map(([k, v]) => `${k}: ${formatValuePreview(v)}`)
          .join(' · ')
      : '';
  const afterText =
    afterEntries.length > 0
      ? afterEntries
          .slice(0, 3)
          .map(([k, v]) => `${k}: ${formatValuePreview(v)}`)
          .join(' · ')
      : '';
  return { beforeText, afterText };
}

type HistoryTab = 'logs' | 'trash';

const ACTIVITY_LOGS_TAB_KEY = 'portal_penilaian_tab_activity_logs';

export const ActivityLogsPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    activityLogsLoaded,
    activityLogsLoading,
    activityLogsTotalCount,
    hasMoreActivityLogs,
    loadActivityLogs,
    trashVaultLoaded,
    trashVaultLoading,
    loadTrashVault,
  } = useApp();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<HistoryTab>(() => {
    try {
      const saved = window.localStorage.getItem(ACTIVITY_LOGS_TAB_KEY);
      if (saved === 'logs' || saved === 'trash') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'logs';
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVITY_LOGS_TAB_KEY, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  const attemptedLogsRef = React.useRef(false);
  const attemptedTrashRef = React.useRef(false);

  // Lazy-load logs (first 200) or full Trash Vault snapshots only when tab is opened
  useEffect(() => {
    if (
      activeTab === 'logs' &&
      !activityLogsLoaded &&
      !activityLogsLoading &&
      !attemptedLogsRef.current
    ) {
      attemptedLogsRef.current = true;
      void loadActivityLogs({ reset: true, pageSize: 200 });
    } else if (
      activeTab === 'trash' &&
      !trashVaultLoaded &&
      !trashVaultLoading &&
      !attemptedTrashRef.current
    ) {
      attemptedTrashRef.current = true;
      void loadTrashVault();
    }
  }, [
    activeTab,
    activityLogsLoaded,
    activityLogsLoading,
    loadActivityLogs,
    trashVaultLoaded,
    trashVaultLoading,
    loadTrashVault,
  ]);

  // Activity logs state
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedLog, setSelectedLog] = useState<ActivityLogEntry | null>(null);

  // Trash vault state
  const [trashDateFrom, setTrashDateFrom] = useState('');
  const [trashDateTo, setTrashDateTo] = useState('');
  const [selectedTrash, setSelectedTrash] = useState<DeletedRecordEntry | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] =
    useState<DeletedRecordEntry | null>(null);
  const [selectedTrashIds, setSelectedTrashIds] = useState<Set<string>>(
    () => new Set()
  );
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteConfirmText, setBulkDeleteConfirmText] = useState('');
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  // Auto-prune selected IDs that are no longer in deleted_records
  useEffect(() => {
    setSelectedTrashIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set((db.deleted_records || []).map((d) => d.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [db.deleted_records]);

  const sortedLogs = useMemo(
    () =>
      [...(db.activity_logs || [])].sort(
        (a, b) =>
          new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime()
      ),
    [db.activity_logs]
  );

  const sortedTrash = useMemo(
    () =>
      [...(db.deleted_records || [])].sort(
        (a, b) =>
          new Date(b.deleted_at).getTime() - new Date(a.deleted_at).getTime()
      ),
    [db.deleted_records]
  );

  // Index active trash items so DELETE rows in Log Aktivitas can offer a direct Restore button
  const activeTrashByCompositeKey = useMemo(() => {
    const map = new Map<string, DeletedRecordEntry>();
    for (const item of sortedTrash) {
      const key = `${item.module_name}::${item.entity_key}`;
      if (!map.has(key)) {
        map.set(key, item);
      }
    }
    return map;
  }, [sortedTrash]);

  const latestDeleteLogIdByCompositeKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const log of sortedLogs) {
      if (log.action_type === 'DELETE' && log.target_ref) {
        const key = `${log.module_name}::${log.target_ref}`;
        if (!map.has(key)) {
          map.set(key, log.id);
        }
      }
    }
    return map;
  }, [sortedLogs]);

  const moduleOptions = useMemo(() => {
    const names = Array.from(new Set(sortedLogs.map((l) => l.module_name))).sort();
    return names.map((m) => ({ value: m, label: m }));
  }, [sortedLogs]);

  const actorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const emp of db.employees) {
      map.set(emp.nip, `${emp.name} (${emp.nip} · ${emp.role})`);
    }
    for (const l of sortedLogs) {
      if (l.actor_nip && !map.has(l.actor_nip)) {
        map.set(l.actor_nip, `${l.actor_name} (${l.actor_nip} · ${l.actor_role})`);
      }
    }
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [db.employees, sortedLogs]);

  const locationOptions = useMemo(() => {
    const opts: { value: string; label: string }[] = [];
    for (const a of db.areas) {
      opts.push({ value: `area:${a.id}`, label: `Area: ${formatAreaLabel(a)}` });
    }
    for (const s of db.stores) {
      opts.push({ value: `store:${s.id}`, label: `Toko: ${formatStoreLabel(s)}` });
    }
    return opts;
  }, [db.areas, db.stores]);

  const filterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'module_name',
        label: 'Menu / Modul',
        multi: true,
        options: moduleOptions,
      },
      {
        key: 'action_type',
        label: 'Jenis Aksi',
        multi: true,
        options: Object.entries(ACTION_LABELS).map(([val, meta]) => ({
          value: val,
          label: `${meta.label} (${val})`,
        })),
      },
      {
        key: 'location',
        label: 'Toko / Area',
        multi: true,
        options: locationOptions,
      },
      {
        key: 'actor_nip',
        label: 'User / Pelaku',
        multi: true,
        options: actorOptions,
      },
    ],
    [moduleOptions, locationOptions, actorOptions]
  );

  const filterFn = useCallback(
    (
      log: ActivityLogEntry,
      searchLower: string,
      appliedFilters: Record<string, string>
    ) => {
      if (dateFrom) {
        const logDate = log.occurred_at.slice(0, 10);
        if (logDate < dateFrom) return false;
      }
      if (dateTo) {
        const logDate = log.occurred_at.slice(0, 10);
        if (logDate > dateTo) return false;
      }
      if (!matchesMultiFilter(appliedFilters.module_name, log.module_name)) {
        return false;
      }
      if (!matchesMultiFilter(appliedFilters.action_type, log.action_type)) {
        return false;
      }
      if (!matchesMultiFilter(appliedFilters.actor_nip, log.actor_nip)) {
        return false;
      }
      const locVals = parseMultiFilter(appliedFilters.location);
      if (locVals.length > 0) {
        const matchedLoc = locVals.some((loc) => {
          if (loc.startsWith('store:')) {
            return log.store_id === loc.replace('store:', '');
          }
          if (loc.startsWith('area:')) {
            return log.area_id === loc.replace('area:', '');
          }
          return false;
        });
        if (!matchedLoc) return false;
      }

      if (!searchLower) return true;
      const actionMeta = ACTION_LABELS[log.action_type]?.label || log.action_type;
      return [
        log.actor_name,
        log.actor_nip,
        log.actor_role,
        log.module_name,
        log.action_type,
        actionMeta,
        log.summary,
        log.store_label || '',
        log.area_label || '',
        log.target_ref || '',
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
    [dateFrom, dateTo]
  );

  const logSort = useColumnSort<
    'occurred_at' | 'actor' | 'module' | 'action' | 'summary' | 'location'
  >();
  const displaySortedLogs = useMemo(
    () =>
      sortRowsByState(sortedLogs, logSort.sort, {
        occurred_at: (log) => log.occurred_at,
        actor: (log) => log.actor_name,
        module: (log) => log.module_name,
        action: (log) => ACTION_LABELS[log.action_type]?.label || log.action_type,
        summary: (log) => log.summary,
        location: (log) => log.store_label || log.area_label || '',
      }),
    [sortedLogs, logSort.sort]
  );

  const table = useTableState(displaySortedLogs, { filterFn, initialPageSize: 25 });

  // Trash table filter configuration
  const trashModuleOptions = useMemo(() => {
    const names = Array.from(new Set(sortedTrash.map((t) => t.module_name))).sort();
    return names.map((m) => ({ value: m, label: m }));
  }, [sortedTrash]);

  const trashActorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of sortedTrash) {
      if (t.deleted_by_nip && !map.has(t.deleted_by_nip)) {
        map.set(
          t.deleted_by_nip,
          `${t.deleted_by_name} (${t.deleted_by_nip} · ${t.deleted_by_role})`
        );
      }
    }
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [sortedTrash]);

  const trashFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'module_name',
        label: 'Menu / Modul',
        multi: true,
        options: trashModuleOptions,
      },
      {
        key: 'record_scope',
        label: 'Cakupan Data',
        multi: false,
        options: [
          { value: 'main', label: 'Data Utama' },
          { value: 'sub_item', label: 'Sub-Item Builder' },
        ],
      },
      {
        key: 'deleted_by_nip',
        label: 'Dihapus Oleh',
        multi: true,
        options: trashActorOptions,
      },
    ],
    [trashModuleOptions, trashActorOptions]
  );

  const trashFilterFn = useCallback(
    (
      item: DeletedRecordEntry,
      searchLower: string,
      appliedFilters: Record<string, string>
    ) => {
      if (trashDateFrom) {
        const dt = item.deleted_at.slice(0, 10);
        if (dt < trashDateFrom) return false;
      }
      if (trashDateTo) {
        const dt = item.deleted_at.slice(0, 10);
        if (dt > trashDateTo) return false;
      }
      if (!matchesMultiFilter(appliedFilters.module_name, item.module_name)) {
        return false;
      }
      if (
        appliedFilters.record_scope &&
        item.record_scope !== appliedFilters.record_scope
      ) {
        return false;
      }
      if (
        !matchesMultiFilter(appliedFilters.deleted_by_nip, item.deleted_by_nip)
      ) {
        return false;
      }
      if (!searchLower) return true;
      return [
        item.item_label,
        item.module_name,
        item.parent_label || '',
        item.related_summary || '',
        item.deleted_by_name,
        item.deleted_by_nip,
        item.entity_key,
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
    [trashDateFrom, trashDateTo]
  );

  const trashSort = useColumnSort<'deleted_at' | 'item' | 'module' | 'actor'>();
  const displaySortedTrash = useMemo(
    () =>
      sortRowsByState(sortedTrash, trashSort.sort, {
        deleted_at: (item) => item.deleted_at,
        item: (item) => item.item_label,
        module: (item) => item.module_name,
        actor: (item) => item.deleted_by_name,
      }),
    [sortedTrash, trashSort.sort]
  );

  const trashTable = useTableState(displaySortedTrash, {
    filterFn: trashFilterFn,
    initialPageSize: 25,
  });

  if (!currentUser || currentUser.role !== 'SuperAdmin') {
    return (
      <EmptyState
        icon={<Lock className="h-6 w-6" />}
        title="Akses Khusus SuperAdmin / Akun Master"
        description="Halaman Riwayat Perubahan dan Data Terhapus hanya dapat diakses oleh akun dengan role SuperAdmin atau Akun Master."
      />
    );
  }

  const handleRestoreEntry = (entry: DeletedRecordEntry) => {
    const check = restoreTrashRecord(db, entry);
    if (!check.ok) {
      showToast(check.errorTitle, check.errorMessage, 'error');
      return;
    }
    mutateDb((prev) => {
      const latest = restoreTrashRecord(prev, entry);
      return latest.ok ? latest.next : prev;
    }, check.auditMeta);
    if (selectedTrash?.id === entry.id) {
      setSelectedTrash(null);
    }
    showToast('Data Dipulihkan (Restore)', check.message, 'success');
  };

  const handleConfirmPermanentDelete = () => {
    if (!permanentDeleteTarget) return;
    const target = permanentDeleteTarget;
    const { auditMeta } = permanentlyDeleteTrashRecord(db, target);
    mutateDb((prev) => permanentlyDeleteTrashRecord(prev, target).next, auditMeta);
    if (selectedTrash?.id === target.id) {
      setSelectedTrash(null);
    }
    setSelectedTrashIds((prev) => {
      if (!prev.has(target.id)) return prev;
      const next = new Set(prev);
      next.delete(target.id);
      return next;
    });
    setPermanentDeleteTarget(null);
    showToast(
      'Dihapus Permanen',
      `"${target.item_label}" telah dihapus secara permanen dari database.`,
      'info'
    );
  };

  const pageTrashIds = trashTable.paginatedItems.map((item) => item.id);
  const selectedOnPageCount = pageTrashIds.filter((id) =>
    selectedTrashIds.has(id)
  ).length;
  const allOnPageSelected =
    pageTrashIds.length > 0 && selectedOnPageCount === pageTrashIds.length;
  const someOnPageSelected =
    selectedOnPageCount > 0 && selectedOnPageCount < pageTrashIds.length;

  const toggleSelectAllOnPage = () => {
    setSelectedTrashIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const id of pageTrashIds) {
          next.delete(id);
        }
      } else {
        for (const id of pageTrashIds) {
          next.add(id);
        }
      }
      return next;
    });
  };

  const toggleSelectTrashRow = (id: string) => {
    setSelectedTrashIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleConfirmBulkPermanentDelete = async () => {
    if (bulkDeleteConfirmText !== 'HAPUS' || selectedTrashIds.size === 0) return;
    const entries = (db.deleted_records || []).filter((d) =>
      selectedTrashIds.has(d.id)
    );
    if (entries.length === 0) {
      setSelectedTrashIds(new Set());
      setBulkDeleteOpen(false);
      setBulkDeleteConfirmText('');
      return;
    }

    setIsBulkDeleting(true);
    try {
      const preview = permanentlyDeleteTrashRecordsBatch(db, entries);
      const res = await mutateDb(
        (prev) => permanentlyDeleteTrashRecordsBatch(prev, entries).next,
        preview.auditMeta
      );
      if (!res.ok) return;

      if (selectedTrash && selectedTrashIds.has(selectedTrash.id)) {
        setSelectedTrash(null);
      }
      setSelectedTrashIds(new Set());
      setBulkDeleteOpen(false);
      setBulkDeleteConfirmText('');
      showToast(
        'Dihapus Permanen Massal',
        `${preview.count} data terhapus telah dihapus secara permanen dari database.`,
        'info'
      );
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleExportLogs = () => {
    const sheetData = table.filteredItems.map((log) => {
      const { beforeText, afterText } = summarizeBeforeAfter(log);
      return {
        'Waktu & Tanggal': new Date(log.occurred_at).toLocaleString('id-ID'),
        'NIP Pelaku': log.actor_nip,
        'Nama Pelaku': log.actor_name,
        Role: log.actor_role,
        'Menu / Modul': log.module_name,
        'Jenis Aksi': ACTION_LABELS[log.action_type]?.label || log.action_type,
        'Ringkasan Perubahan': log.summary,
        'Nilai Sebelum': beforeText || '-',
        'Nilai Sesudah': afterText || '-',
        Toko: log.store_label || '-',
        Area: log.area_label || '-',
      };
    });
    const ws = XLSX.utils.json_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Perubahan');
    XLSX.writeFile(wb, 'Riwayat_Perubahan_HOD.xlsx');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Riwayat Perubahan"
        subtitle="Audit log global seluruh aktivitas sistem serta penampung Data Terhapus untuk Restore atau penghapusan permanen oleh SuperAdmin / Akun Master."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={activeTab === 'logs' ? activityLogsLoading : trashVaultLoading}
              onClick={() =>
                activeTab === 'logs'
                  ? void loadActivityLogs({ reset: true, pageSize: 200 })
                  : void loadTrashVault({ force: true })
              }
              aria-label="Muat Ulang"
              title="Muat Ulang Data dari Supabase"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sm:px-3 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  (activeTab === 'logs' ? activityLogsLoading : trashVaultLoading)
                    ? 'animate-spin'
                    : ''
                }`}
              />
              <span className="hidden sm:inline">Muat Ulang</span>
            </button>
            {activeTab === 'logs' && (
              <button
                type="button"
                onClick={handleExportLogs}
                aria-label="Export Excel"
                title="Export Excel"
                className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sm:px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden sm:inline">Export Excel</span>
              </button>
            )}
          </div>
        }
      />

      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'logs'
              ? 'bg-orange-600 text-white'
              : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Log Aktivitas
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('trash')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'trash'
              ? 'bg-orange-600 text-white'
              : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Data Terhapus
        </button>
      </div>

      {activeTab === 'logs' ? (
        !activityLogsLoaded && activityLogsLoading ? (
          <Card className="p-10 text-center">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-orange-600 dark:text-orange-400" />
            <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-400">
              Memuat log aktivitas terbaru...
            </p>
          </Card>
        ) : sortedLogs.length === 0 ? (
          <EmptyState
            icon={<History className="h-6 w-6" />}
            title="Belum Ada Catatan Aktivitas"
            description="Seluruh aktivitas pengguna di sistem akan tercatat secara otomatis di halaman ini."
          />
        ) : (
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Tanggal:</span>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    aria-label="Tanggal mulai"
                    className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs font-mono text-slate-700 dark:text-slate-300"
                  />
                  <span className="text-slate-400 dark:text-slate-500">s.d.</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    aria-label="Tanggal selesai"
                    className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs font-mono text-slate-700 dark:text-slate-300"
                  />
                  {(dateFrom || dateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDateFrom('');
                        setDateTo('');
                      }}
                      title="Hapus rentang tanggal"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              }
              search={table.search}
              onSearchChange={table.setSearch}
              searchPlaceholder="Cari pelaku, NIP, modul, ringkasan, toko..."
              filterFields={filterFields}
              appliedFilters={table.appliedFilters}
              onApplyFilters={table.setAppliedFilters}
              onResetFilters={table.resetFilters}
            />

            <div className="overflow-x-auto">
              <table className="w-full min-w-[1200px] border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                  <tr>
                    <SortableTh
                      label="Waktu & Tanggal"
                      sortKey="occurred_at"
                      sort={logSort.sort}
                      onToggle={logSort.toggleSort}
                      className="min-w-[160px] px-4 py-3"
                    />
                    <SortableTh
                      label="Pelaku Aktivitas"
                      sortKey="actor"
                      sort={logSort.sort}
                      onToggle={logSort.toggleSort}
                      className="min-w-[190px] px-4 py-3"
                    />
                    <SortableTh
                      label="Menu / Modul"
                      sortKey="module"
                      sort={logSort.sort}
                      onToggle={logSort.toggleSort}
                      className="min-w-[170px] px-4 py-3"
                    />
                    <SortableTh
                      label="Jenis Aksi"
                      sortKey="action"
                      sort={logSort.sort}
                      onToggle={logSort.toggleSort}
                      className="min-w-[120px] px-4 py-3"
                    />
                    <SortableTh
                      label="Detail / Ringkasan Perubahan"
                      sortKey="summary"
                      sort={logSort.sort}
                      onToggle={logSort.toggleSort}
                      className="min-w-[320px] px-4 py-3"
                    />
                    <SortableTh
                      label="Toko / Area"
                      sortKey="location"
                      sort={logSort.sort}
                      onToggle={logSort.toggleSort}
                      className="min-w-[160px] px-4 py-3"
                    />
                    <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {table.paginatedItems.length === 0 ? (
                    <EmptyTableRow
                      colSpan={7}
                      message="Tidak ada riwayat aktivitas yang cocok dengan filter saat ini."
                      onReset={() => {
                        setDateFrom('');
                        setDateTo('');
                        table.resetAll();
                      }}
                    />
                  ) : (
                    table.paginatedItems.map((log) => {
                      const actionMeta = ACTION_LABELS[log.action_type] || {
                        label: log.action_type,
                        tone: 'neutral' as const,
                      };
                      const { beforeText, afterText } = summarizeBeforeAfter(log);
                      const hasDiffPayload = Boolean(beforeText || afterText);

                      const compositeKey = `${log.module_name}::${log.target_ref || ''}`;
                      const matchingTrash =
                        log.action_type === 'DELETE' &&
                        log.target_ref &&
                        latestDeleteLogIdByCompositeKey.get(compositeKey) === log.id
                          ? activeTrashByCompositeKey.get(compositeKey)
                          : undefined;

                      return (
                        <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 align-top">
                          <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                            {new Date(log.occurred_at).toLocaleString('id-ID', {
                              dateStyle: 'medium',
                              timeStyle: 'medium',
                            })}
                          </td>
                          <td className="px-4 py-3 break-words">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {log.actor_name}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              NIP {log.actor_nip} ·{' '}
                              <span className="font-sans font-semibold text-orange-700 dark:text-orange-400">
                                {log.actor_role}
                              </span>
                            </p>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200 break-words">
                            {log.module_name}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <SemanticStatusText
                              tone={actionMeta.tone}
                              label={actionMeta.label}
                            />
                          </td>
                          <td className="min-w-[320px] px-4 py-3 whitespace-normal break-words">
                            <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{log.summary}</p>
                            {hasDiffPayload && (
                              <div className="mt-1.5 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                {beforeText && (
                                  <p className="whitespace-normal break-words leading-relaxed">
                                    <span className="font-semibold text-red-600 dark:text-red-400">
                                      Sebelum:
                                    </span>{' '}
                                    {beforeText}
                                  </p>
                                )}
                                {afterText && (
                                  <p className="whitespace-normal break-words leading-relaxed">
                                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                      Sesudah:
                                    </span>{' '}
                                    {afterText}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400 break-words">
                            <p>{log.store_label || '-'}</p>
                            {log.area_label && (
                              <p className="text-slate-400 dark:text-slate-500">{log.area_label}</p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end">
                              <RowActionMenu
                                ariaLabel={`Aksi untuk log ${log.module_name}`}
                                items={[
                                  {
                                    key: 'detail',
                                    label: 'Detail',
                                    icon: <Eye className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                    onClick: () => setSelectedLog(log),
                                  },
                                  {
                                    key: 'restore',
                                    label: 'Restore',
                                    icon: <RotateCcw className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
                                    hidden: !matchingTrash,
                                    dividerBefore: true,
                                    onClick: () => matchingTrash && handleRestoreEntry(matchingTrash),
                                  },
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <TablePaginationFooter
              page={table.page}
              pageSize={table.pageSize}
              totalItems={table.totalItems}
              onPageChange={table.setPage}
              onPageSizeChange={table.setPageSize}
              pageSizeOptions={[10, 25, 50, 100]}
            />
            {(hasMoreActivityLogs || activityLogsTotalCount !== null) && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-2.5 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                <span>
                  Dimuat dari server:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {sortedLogs.length}
                  </strong>
                  {activityLogsTotalCount !== null && (
                    <> dari {activityLogsTotalCount} log</>
                  )}
                </span>
                {hasMoreActivityLogs && (
                  <button
                    type="button"
                    disabled={activityLogsLoading}
                    onClick={() => void loadActivityLogs({ pageSize: 200 })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 dark:border-orange-800/70 bg-white dark:bg-slate-900 px-3 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 disabled:opacity-50 cursor-pointer"
                  >
                    {activityLogsLoading && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    Muat 200 Log Berikutnya
                  </button>
                )}
              </div>
            )}
          </Card>
        )
      ) : !trashVaultLoaded && trashVaultLoading ? (
        <Card className="p-10 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-orange-600 dark:text-orange-400" />
          <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-400">
            Memuat data terhapus...
          </p>
        </Card>
      ) : sortedTrash.length === 0 ? (
        <EmptyState
          icon={<Trash2 className="h-6 w-6" />}
          title="Penampung Data Terhapus Kosong"
          description="Setiap data utama maupun sub-item yang dihapus dari menu mana pun akan ditampung sementara di sini agar bisa di-Restore sebelum dihapus permanen."
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            leftContent={
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Tanggal Hapus:</span>
                <input
                  type="date"
                  value={trashDateFrom}
                  onChange={(e) => setTrashDateFrom(e.target.value)}
                  aria-label="Tanggal hapus mulai"
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs font-mono text-slate-700 dark:text-slate-300"
                />
                <span className="text-slate-400 dark:text-slate-500">s.d.</span>
                <input
                  type="date"
                  value={trashDateTo}
                  onChange={(e) => setTrashDateTo(e.target.value)}
                  aria-label="Tanggal hapus selesai"
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs font-mono text-slate-700 dark:text-slate-300"
                />
                {(trashDateFrom || trashDateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrashDateFrom('');
                      setTrashDateTo('');
                    }}
                    title="Hapus rentang tanggal"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            }
            search={trashTable.search}
            onSearchChange={trashTable.setSearch}
            searchPlaceholder="Cari nama item, induk, modul, pelaku..."
            filterFields={trashFilterFields}
            appliedFilters={trashTable.appliedFilters}
            onApplyFilters={trashTable.setAppliedFilters}
            onResetFilters={trashTable.resetFilters}
          />

          {selectedTrashIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-red-200 dark:border-red-900/70 bg-red-50/80 dark:bg-red-950/40 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-red-800 dark:text-red-300">
                <span className="font-semibold tabular-nums">
                  {selectedTrashIds.size} item terpilih
                </span>
                {trashTable.filteredItems.length > selectedTrashIds.size && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedTrashIds(
                        new Set(trashTable.filteredItems.map((i) => i.id))
                      )
                    }
                    className="underline decoration-red-400 underline-offset-2 font-medium hover:text-red-900 dark:hover:text-red-200 cursor-pointer"
                  >
                    Pilih semua {trashTable.filteredItems.length} hasil filter
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedTrashIds(new Set())}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  Batal Pilih
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkDeleteConfirmText('');
                    setBulkDeleteOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer whitespace-nowrap tabular-nums"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus Permanen ({selectedTrashIds.size})
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="w-11 px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someOnPageSelected;
                      }}
                      onChange={toggleSelectAllOnPage}
                      disabled={pageTrashIds.length === 0}
                      aria-label="Pilih semua data di halaman ini"
                      className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-orange-600 cursor-pointer"
                    />
                  </th>
                  <SortableTh
                    label="Waktu Dihapus"
                    sortKey="deleted_at"
                    sort={trashSort.sort}
                    onToggle={trashSort.toggleSort}
                    className="min-w-[160px] px-4 py-3"
                  />
                  <SortableTh
                    label="Item Terhapus & Detail"
                    sortKey="item"
                    sort={trashSort.sort}
                    onToggle={trashSort.toggleSort}
                    className="min-w-[300px] px-4 py-3"
                  />
                  <SortableTh
                    label="Modul & Cakupan"
                    sortKey="module"
                    sort={trashSort.sort}
                    onToggle={trashSort.toggleSort}
                    className="min-w-[180px] px-4 py-3"
                  />
                  <SortableTh
                    label="Dihapus Oleh"
                    sortKey="actor"
                    sort={trashSort.sort}
                    onToggle={trashSort.toggleSort}
                    className="min-w-[190px] px-4 py-3"
                  />
                  <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {trashTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={6}
                    message="Tidak ada data terhapus yang cocok dengan filter saat ini."
                    onReset={() => {
                      setTrashDateFrom('');
                      setTrashDateTo('');
                      trashTable.resetAll();
                    }}
                  />
                ) : (
                  trashTable.paginatedItems.map((item) => {
                    const isChecked = selectedTrashIds.has(item.id);
                    return (
                    <tr
                      key={item.id}
                      className={`align-top ${
                        isChecked
                          ? 'bg-orange-50/50 dark:bg-orange-950/25 hover:bg-orange-50/75 dark:hover:bg-orange-950/40'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectTrashRow(item.id)}
                          aria-label={`Pilih ${item.item_label}`}
                          className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 accent-orange-600 cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                        {new Date(item.deleted_at).toLocaleString('id-ID', {
                          dateStyle: 'medium',
                          timeStyle: 'medium',
                        })}
                      </td>
                      <td className="px-4 py-3 break-words">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{item.item_label}</p>
                        {item.parent_label && (
                          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                            Induk:{' '}
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {item.parent_label}
                            </span>
                          </p>
                        )}
                        {item.related_summary && (
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {item.related_summary}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 break-words">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{item.module_name}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.record_scope === 'sub_item'
                            ? 'Sub-Item Builder'
                            : 'Data Utama'}
                        </p>
                      </td>
                      <td className="px-4 py-3 break-words">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.deleted_by_name}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          NIP {item.deleted_by_nip} ·{' '}
                          <span className="font-sans font-semibold text-orange-700 dark:text-orange-400">
                            {item.deleted_by_role}
                          </span>
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end">
                          <RowActionMenu
                            ariaLabel={`Aksi untuk ${item.item_label}`}
                            items={[
                              {
                                key: 'detail',
                                label: 'Detail',
                                icon: <Eye className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />,
                                onClick: () => setSelectedTrash(item),
                              },
                              {
                                key: 'restore',
                                label: 'Restore',
                                icon: <RotateCcw className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
                                onClick: () => handleRestoreEntry(item),
                              },
                              {
                                key: 'delete',
                                label: 'Hapus Permanen',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerBefore: true,
                                onClick: () => setPermanentDeleteTarget(item),
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <TablePaginationFooter
            page={trashTable.page}
            pageSize={trashTable.pageSize}
            totalItems={trashTable.totalItems}
            onPageChange={trashTable.setPage}
            onPageSizeChange={trashTable.setPageSize}
            pageSizeOptions={[10, 25, 50, 100]}
          />
        </Card>
      )}

      {/* Modal: Detail Nilai Sebelum & Sesudah */}
      <Modal
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Rincian Perubahan Aktivitas"
        subtitle={
          selectedLog
            ? `${selectedLog.module_name} · ${new Date(
                selectedLog.occurred_at
              ).toLocaleString('id-ID')}`
            : ''
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5">
              <div>
                <p className="text-slate-500 dark:text-slate-400">Pelaku Aktivitas</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {selectedLog.actor_name} (NIP {selectedLog.actor_nip})
                </p>
                <p className="text-[11px] text-orange-700 dark:text-orange-400 font-semibold">
                  Role: {selectedLog.actor_role}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Toko / Area Terkait</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {selectedLog.store_label || '-'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedLog.area_label || 'Lintas Area'}
                </p>
              </div>
            </div>

            <div>
              <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1">Ringkasan</p>
              <p className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-slate-800 dark:text-slate-200">
                {selectedLog.summary}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50/40 dark:bg-red-950/35 p-3 space-y-1.5">
                <p className="font-bold text-red-700 dark:text-red-400">Nilai Sebelum</p>
                {selectedLog.before_data &&
                Object.keys(selectedLog.before_data).length > 0 ? (
                  <dl className="space-y-1">
                    {Object.entries(selectedLog.before_data).map(([k, v]) => (
                      <div key={k} className="flex flex-col">
                        <dt className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{k}</dt>
                        <dd className="text-slate-800 dark:text-slate-200 break-words">
                          {formatValuePreview(v)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-slate-400 dark:text-slate-500 italic">Tidak ada data sebelumnya</p>
                )}
              </div>

              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/30 p-3 space-y-1.5">
                <p className="font-bold text-emerald-700 dark:text-emerald-400">Nilai Sesudah</p>
                {selectedLog.after_data &&
                Object.keys(selectedLog.after_data).length > 0 ? (
                  <dl className="space-y-1">
                    {Object.entries(selectedLog.after_data).map(([k, v]) => (
                      <div key={k} className="flex flex-col">
                        <dt className="font-mono text-[10px] text-slate-500 dark:text-slate-400">{k}</dt>
                        <dd className="text-slate-800 dark:text-slate-200 break-words">
                          {formatValuePreview(v)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-slate-400 dark:text-slate-500 italic">Tidak ada data sesudahnya</p>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Detail Snapshot Data Terhapus */}
      <Modal
        open={Boolean(selectedTrash)}
        onClose={() => setSelectedTrash(null)}
        title="Detail Data Terhapus"
        subtitle={
          selectedTrash
            ? `${selectedTrash.module_name} · Dihapus ${new Date(
                selectedTrash.deleted_at
              ).toLocaleString('id-ID')}`
            : ''
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedTrash && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5">
              <div>
                <p className="text-slate-500 dark:text-slate-400">Nama Item</p>
                <p className="mt-0.5 font-bold text-slate-900 dark:text-slate-100 break-words">
                  {selectedTrash.item_label}
                </p>
                {selectedTrash.parent_label && (
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                    Induk: {selectedTrash.parent_label}
                  </p>
                )}
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Dihapus Oleh</p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {selectedTrash.deleted_by_name} (NIP {selectedTrash.deleted_by_nip})
                </p>
                <p className="text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                  Role: {selectedTrash.deleted_by_role} ·{' '}
                  {selectedTrash.record_scope === 'sub_item'
                    ? 'Sub-Item Builder'
                    : 'Data Utama'}
                </p>
              </div>
            </div>

            {selectedTrash.related_summary && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/30 px-3.5 py-2.5 text-amber-900 dark:text-amber-200">
                <span className="font-semibold">Keterkaitan Data:</span>{' '}
                {selectedTrash.related_summary}
              </div>
            )}

            <div>
              <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Snapshot Payload Tersimpan (Siap Restore)
              </p>
              <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-900 dark:bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-slate-100">
                {JSON.stringify(selectedTrash.payload, null, 2)}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/70 pt-3">
              <button
                type="button"
                onClick={() => setPermanentDeleteTarget(selectedTrash)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus Permanen
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedTrash(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => handleRestoreEntry(selectedTrash)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore Data
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmPermanentDeleteModal
        open={Boolean(permanentDeleteTarget)}
        onClose={() => setPermanentDeleteTarget(null)}
        onConfirm={handleConfirmPermanentDelete}
        itemName={permanentDeleteTarget?.item_label}
        moduleName={permanentDeleteTarget?.module_name}
        relatedSummary={permanentDeleteTarget?.related_summary}
      />

      <Modal
        open={bulkDeleteOpen}
        onClose={() => {
          if (isBulkDeleting) return;
          setBulkDeleteOpen(false);
          setBulkDeleteConfirmText('');
        }}
        title={`Hapus Permanen ${selectedTrashIds.size} Data Terhapus?`}
        subtitle="Tindakan ini tidak dapat dibatalkan dan data yang dipilih akan hilang selamanya dari database."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50/70 dark:bg-red-950/40 p-3.5 text-red-800 dark:text-red-300 leading-relaxed">
            Sebanyak <strong className="tabular-nums">{selectedTrashIds.size} item</strong>{' '}
            di penampung Data Terhapus akan dihapus secara permanen dan tidak bisa
            di-Restore lagi.
          </div>

          <div className="space-y-1.5">
            <label className="block font-semibold text-slate-700 dark:text-slate-300">
              Ketik <span className="font-mono text-red-600 dark:text-red-400">HAPUS</span>{' '}
              (huruf besar semua) untuk konfirmasi:
            </label>
            <input
              type="text"
              value={bulkDeleteConfirmText}
              onChange={(e) => setBulkDeleteConfirmText(e.target.value)}
              placeholder="HAPUS"
              disabled={isBulkDeleting}
              autoFocus
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono tracking-wider text-slate-900 dark:text-slate-100 focus:border-red-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
            <button
              type="button"
              disabled={isBulkDeleting}
              onClick={() => {
                setBulkDeleteOpen(false);
                setBulkDeleteConfirmText('');
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={bulkDeleteConfirmText !== 'HAPUS' || isBulkDeleting}
              onClick={() => void handleConfirmBulkPermanentDelete()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer tabular-nums"
            >
              {isBulkDeleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isBulkDeleting
                ? 'Menghapus...'
                : `Hapus Permanen (${selectedTrashIds.size})`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
