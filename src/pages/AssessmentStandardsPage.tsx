import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  ChevronRight,
  Edit2,
  Folder,
  FolderOpen,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { formatPositionLabel } from '../utils/formatters';
import type { AssessmentStandard, StandardMode } from '../types';
import {
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

interface StandardFolderSection {
  id: string;
  name: string;
  notes: string;
  totalCount: number;
  isVirtual?: boolean;
}

export const AssessmentStandardsPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<AssessmentStandard | null>(null);

  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);
  const [groupFormName, setGroupFormName] = useState('');
  const [groupFormNotes, setGroupFormNotes] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'standard' | 'interval';
    id: string;
    label: string;
  } | null>(null);

  const canEdit = currentUser?.role === 'SuperAdmin';

  const groupIdSet = useMemo(
    () => new Set(db.assessment_groups.map((g) => g.id)),
    [db.assessment_groups]
  );

  const groupCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    let orphanCount = 0;

    for (const std of db.assessment_standards) {
      if (groupIdSet.has(std.assessment_group_id)) {
        counts.set(
          std.assessment_group_id,
          (counts.get(std.assessment_group_id) || 0) + 1
        );
      } else {
        orphanCount += 1;
      }
    }

    return { counts, orphanCount };
  }, [db.assessment_standards, groupIdSet]);

  const folderSections = useMemo<StandardFolderSection[]>(() => {
    const sections: StandardFolderSection[] = db.assessment_groups.map((ag) => ({
      id: ag.id,
      name: ag.name,
      notes: ag.notes,
      totalCount: groupCountMap.counts.get(ag.id) || 0,
    }));

    if (groupCountMap.orphanCount > 0) {
      sections.push({
        id: '__orphaned__',
        name: 'Lainnya (Tanpa Kelompok Aktif)',
        notes: 'Standar penilaian yang kelompok asalnya tidak ditemukan.',
        totalCount: groupCountMap.orphanCount,
        isVirtual: true,
      });
    }

    return sections;
  }, [db.assessment_groups, groupCountMap]);

  const selectedFolder = useMemo(
    () =>
      selectedGroupId
        ? folderSections.find((sec) => sec.id === selectedGroupId) || null
        : null,
    [folderSections, selectedGroupId]
  );

  const globalFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'assessment_group_id',
        label: 'Kelompok Penilaian',
        options: db.assessment_groups.map((ag) => ({ value: ag.id, label: ag.name })),
      },
      {
        key: 'position_id',
        label: 'Posisi',
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
      },
      {
        key: 'mode',
        label: 'Mode Standar',
        options: [
          { value: 'Batas Aman', label: 'Batas Aman' },
          { value: 'Matriks Interval', label: 'Matriks Interval' },
        ],
      },
    ],
    [db.assessment_groups, db.positions]
  );

  const folderFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'position_id',
        label: 'Posisi',
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
      },
      {
        key: 'mode',
        label: 'Mode Standar',
        options: [
          { value: 'Batas Aman', label: 'Batas Aman' },
          { value: 'Matriks Interval', label: 'Matriks Interval' },
        ],
      },
    ],
    [db.positions]
  );

  const matchStandard = useCallback(
    (std: AssessmentStandard, searchLower: string, filters: Record<string, string>) => {
      if (
        filters.assessment_group_id &&
        std.assessment_group_id !== filters.assessment_group_id
      ) {
        return false;
      }
      if (filters.position_id && std.position_id !== filters.position_id) return false;
      if (filters.mode && std.mode !== filters.mode) return false;
      if (!searchLower) return true;

      const agName =
        db.assessment_groups.find((g) => g.id === std.assessment_group_id)?.name || '';
      const posObj = db.positions.find((p) => p.id === std.position_id);
      const posLabel = posObj ? formatPositionLabel(posObj) : std.position_id;
      const intervalText = std.intervals.map((i) => i.label).join(' ');

      return (
        agName.toLowerCase().includes(searchLower) ||
        posLabel.toLowerCase().includes(searchLower) ||
        String(std.year).includes(searchLower) ||
        std.mode.toLowerCase().includes(searchLower) ||
        intervalText.toLowerCase().includes(searchLower)
      );
    },
    [db.assessment_groups, db.positions]
  );

  const globalTable = useTableState(db.assessment_standards, {
    filterFn: matchStandard,
  });

  const folderStandards = useMemo(() => {
    if (!selectedFolder) return [];
    return db.assessment_standards.filter((std) =>
      selectedFolder.isVirtual
        ? !groupIdSet.has(std.assessment_group_id)
        : std.assessment_group_id === selectedFolder.id
    );
  }, [db.assessment_standards, selectedFolder, groupIdSet]);

  const folderTable = useTableState(folderStandards, { filterFn: matchStandard });

  const hasGlobalQuery =
    globalTable.search.trim().length > 0 || globalTable.activeFilterCount > 0;

  const matchingFoldersInGlobalSearch = useMemo(() => {
    const query = globalTable.search.trim().toLowerCase();
    if (!query || globalTable.activeFilterCount > 0) return [];
    return folderSections.filter(
      (sec) =>
        sec.name.toLowerCase().includes(query) ||
        (sec.notes || '').toLowerCase().includes(query)
    );
  }, [folderSections, globalTable.search, globalTable.activeFilterCount]);

  const enterFolder = (groupId: string) => {
    folderTable.resetAll();
    setSelectedGroupId(groupId);
  };

  const exitFolder = () => {
    folderTable.resetAll();
    setSelectedGroupId(null);
  };

  const openGroupSettings = () => {
    if (!canEdit || !selectedFolder || selectedFolder.isVirtual) return;
    setGroupFormName(selectedFolder.name);
    setGroupFormNotes(selectedFolder.notes);
    setGroupSettingsOpen(true);
  };

  const handleSaveGroupSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !selectedFolder || selectedFolder.isVirtual) return;
    const trimmedName = groupFormName.trim();
    const trimmedNotes = groupFormNotes.trim();
    if (!trimmedName || !trimmedNotes) {
      showToast(
        'Validasi Pengaturan Kelompok',
        'Nama Kelompok dan Catatan wajib diisi.',
        'error'
      );
      return;
    }

    const targetGroupId = selectedFolder.id;
    mutateDb((prev) => ({
      ...prev,
      assessment_groups: prev.assessment_groups.map((ag) =>
        ag.id === targetGroupId
          ? {
              ...ag,
              name: trimmedName,
              notes: trimmedNotes,
            }
          : ag
      ),
    }));

    setGroupSettingsOpen(false);
    showToast(
      'Pengaturan Kelompok Disimpan',
      `"${trimmedName}" telah diperbarui dan tersinkron ke Kelompok Penilaian.`
    );
  };

  const openCreate = (presetGroupId?: string) => {
    const resolvedPreset =
      presetGroupId && presetGroupId !== '__orphaned__' ? presetGroupId : undefined;
    const firstAg =
      (resolvedPreset
        ? db.assessment_groups.find((g) => g.id === resolvedPreset)?.id
        : undefined) ||
      db.assessment_groups[0]?.id ||
      '';

    setEditingId(null);
    setFormState({
      id: newUuid(),
      assessment_group_id: firstAg,
      position_id: db.positions[0]?.id || '',
      year: 2026,
      mode: 'Batas Aman',
      passing_score: 75,
      intervals: [
        {
          id: newUuid(),
          min_score: 0,
          max_score: 69.99,
          label: 'Perlu Pembinaan',
          is_passing: false,
        },
        {
          id: newUuid(),
          min_score: 70,
          max_score: 100,
          label: 'Memenuhi Standar',
          is_passing: true,
        },
      ],
    });
    setFormOpen(true);
  };

  const openEdit = (std: AssessmentStandard) => {
    setEditingId(std.id);
    setFormState(structuredClone(std));
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          assessment_standards: prev.assessment_standards.map((s) =>
            s.id === editingId ? formState : s
          ),
        };
      }
      return {
        ...prev,
        assessment_standards: [formState, ...prev.assessment_standards],
      };
    });

    if (selectedGroupId !== null && formState.assessment_group_id !== selectedGroupId) {
      enterFolder(formState.assessment_group_id);
    }

    setFormOpen(false);
    showToast('Standar Penilaian Disimpan', 'Aturan kelulusan telah diperbarui.');
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'interval') {
      setFormState((prev) =>
        prev
          ? { ...prev, intervals: prev.intervals.filter((x) => x.id !== deleteTarget.id) }
          : prev
      );
      setDeleteTarget(null);
      return;
    }
    const targetId = deleteTarget.id;
    const targetLabel = deleteTarget.label;
    mutateDb((prev) => ({
      ...prev,
      assessment_standards: prev.assessment_standards.filter((s) => s.id !== targetId),
    }));
    setDeleteTarget(null);
    showToast('Dihapus', `Standar penilaian "${targetLabel}" telah dihapus.`, 'info');
  };

  const renderStandardRow = (
    std: AssessmentStandard,
    rowNumber: number,
    options?: { showGroupColumn?: boolean }
  ) => {
    const ag = db.assessment_groups.find((g) => g.id === std.assessment_group_id);
    const pos = db.positions.find((p) => p.id === std.position_id);
    const targetFolderId = ag ? ag.id : '__orphaned__';

    return (
      <tr key={std.id} className="hover:bg-slate-50/70">
        <td className="px-4 py-3 text-center font-mono text-slate-400 tabular-nums align-top">
          {rowNumber}
        </td>
        {options?.showGroupColumn && (
          <td className="px-4 py-3 whitespace-nowrap">
            <button
              type="button"
              onClick={() => enterFolder(targetFolderId)}
              className="inline-flex items-center gap-1.5 text-left font-medium text-slate-700 hover:text-orange-600 cursor-pointer"
              title="Buka folder kelompok ini"
            >
              <Folder className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <span>{ag?.name || 'Tanpa Kelompok Aktif'}</span>
            </button>
          </td>
        )}
        <td className="px-4 py-3 font-medium text-slate-800">
          {pos ? formatPositionLabel(pos) : std.position_id}
        </td>
        <td className="px-4 py-3 text-center font-mono tabular-nums">{std.year}</td>
        <td className="px-4 py-3 text-slate-700">{std.mode}</td>
        <td className="px-4 py-3 text-slate-600">
          {std.mode === 'Batas Aman'
            ? `Nilai Batas Aman >= ${std.passing_score}`
            : std.intervals
                .map((i) => `${i.min_score}–${i.max_score}: ${i.label}`)
                .join(' · ')}
        </td>
        {canEdit && (
          <td className="px-4 py-3 text-right whitespace-nowrap">
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => openEdit(std)}
                title="Ubah standar penilaian"
                aria-label="Ubah standar penilaian"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <Edit2 className="h-3.5 w-3.5 text-orange-600" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setDeleteTarget({
                    type: 'standard',
                    id: std.id,
                    label: `${ag?.name || std.assessment_group_id} · ${
                      pos ? formatPositionLabel(pos) : std.position_id
                    } (${std.year})`,
                  })
                }
                title="Hapus standar penilaian"
                aria-label="Hapus standar penilaian"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </td>
        )}
      </tr>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Standar Penilaian"
        subtitle={
          selectedFolder
            ? `Mengelola passing grade dan matriks interval untuk kelompok "${selectedFolder.name}".`
            : 'Pilih folder Kelompok Penilaian untuk melihat standar kelulusan, atau cari standar secara global.'
        }
        actions={
          canEdit && (
            <button
              type="button"
              onClick={() =>
                openCreate(
                  selectedFolder && !selectedFolder.isVirtual
                    ? selectedFolder.id
                    : undefined
                )
              }
              className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Standar
            </button>
          )
        }
      />

      {db.assessment_groups.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="Belum Ada Kelompok Penilaian"
          description="Buat Kelompok Penilaian terlebih dahulu sebelum menambahkan standar penilaian."
        />
      ) : selectedFolder ? (
        /* LEVEL 2: SUB-VIEW KHUSUS KELOMPOK PENILAIAN */
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-5 py-4">
            <div className="flex min-w-0 flex-1 items-start sm:items-center gap-3.5">
              <button
                type="button"
                onClick={exitFolder}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali
              </button>

              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-orange-200 bg-orange-50 text-orange-600">
                <FolderOpen className="h-5 w-5" />
              </div>

              <div className="min-w-0 flex-1">
                <nav
                  aria-label="Breadcrumb folder standar penilaian"
                  className="flex items-center gap-1.5 text-[11px] text-slate-500"
                >
                  <button
                    type="button"
                    onClick={exitFolder}
                    className="hover:text-orange-600 cursor-pointer whitespace-nowrap"
                  >
                    Semua Kelompok
                  </button>
                  <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="truncate font-medium text-slate-700">
                    {selectedFolder.name}
                  </span>
                </nav>
                <h2 className="mt-0.5 text-base font-bold text-slate-900 truncate">
                  {selectedFolder.name}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 truncate tabular-nums">
                  <span>{selectedFolder.totalCount} total standar</span>
                  {selectedFolder.notes && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{selectedFolder.notes}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {canEdit && !selectedFolder.isVirtual && (
              <div className="flex shrink-0 items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={openGroupSettings}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                >
                  <Settings className="h-3.5 w-3.5 text-slate-500" />
                  Pengaturan Kelompok
                </button>
              </div>
            )}
          </div>

          <TableToolbar
            search={folderTable.search}
            onSearchChange={folderTable.setSearch}
            searchPlaceholder={`Cari standar di ${selectedFolder.name}...`}
            filterFields={folderFilterFields}
            appliedFilters={folderTable.appliedFilters}
            onApplyFilters={folderTable.setAppliedFilters}
            onResetFilters={folderTable.resetFilters}
            leftContent={
              <span className="text-xs text-slate-600 tabular-nums">
                Menampilkan{' '}
                <strong className="font-semibold text-slate-900">
                  {folderTable.totalItems}
                </strong>{' '}
                dari{' '}
                <strong className="font-semibold text-slate-900">
                  {selectedFolder.totalCount}
                </strong>{' '}
                standar di kelompok ini
              </span>
            }
          />

          {selectedFolder.totalCount === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500">
              <p className="font-medium text-slate-700">
                Belum ada standar penilaian di kelompok &ldquo;{selectedFolder.name}
                &rdquo;.
              </p>
              <p className="mt-1 text-slate-500">
                {canEdit
                  ? 'Tambahkan standar kelulusan baru atau sesuaikan detail kelompok lewat Pengaturan Kelompok.'
                  : 'Belum ada aturan kelulusan yang ditetapkan untuk kelompok ini.'}
              </p>
              {canEdit && !selectedFolder.isVirtual && (
                <button
                  type="button"
                  onClick={() => openCreate(selectedFolder.id)}
                  className="mt-3.5 inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Standar Pertama
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold w-12 text-center">No</th>
                      <th className="px-4 py-2.5 font-semibold">Posisi</th>
                      <th className="px-4 py-2.5 font-semibold text-center">Tahun</th>
                      <th className="px-4 py-2.5 font-semibold">Mode Standar</th>
                      <th className="px-4 py-2.5 font-semibold">Detail Ketentuan</th>
                      {canEdit && (
                        <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {folderTable.paginatedItems.length === 0 ? (
                      <EmptyTableRow
                        colSpan={canEdit ? 6 : 5}
                        onReset={folderTable.resetAll}
                      />
                    ) : (
                      folderTable.paginatedItems.map((std, idx) =>
                        renderStandardRow(
                          std,
                          (folderTable.page - 1) * folderTable.pageSize + idx + 1
                        )
                      )
                    )}
                  </tbody>
                </table>
              </div>

              <TablePaginationFooter
                page={folderTable.page}
                pageSize={folderTable.pageSize}
                totalItems={folderTable.totalItems}
                onPageChange={folderTable.setPage}
                onPageSizeChange={folderTable.setPageSize}
              />
            </>
          )}
        </Card>
      ) : (
        /* LEVEL 1: DIREKTORI FOLDER KELOMPOK PENILAIAN & PENCARIAN GLOBAL */
        <Card className="overflow-hidden">
          <TableToolbar
            search={globalTable.search}
            onSearchChange={globalTable.setSearch}
            searchPlaceholder="Cari standar atau kelompok di semua folder..."
            filterFields={globalFilterFields}
            appliedFilters={globalTable.appliedFilters}
            onApplyFilters={globalTable.setAppliedFilters}
            onResetFilters={globalTable.resetFilters}
            leftContent={
              hasGlobalQuery ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                  <span>
                    Pencarian global:{' '}
                    <strong className="font-semibold text-slate-900">
                      {globalTable.totalItems}
                    </strong>{' '}
                    standar ditemukan
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={globalTable.resetAll}
                    className="font-semibold text-orange-600 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                  >
                    Kembali ke daftar folder
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-600 tabular-nums">
                  <strong className="font-semibold text-slate-900">
                    {folderSections.length}
                  </strong>{' '}
                  folder kelompok ·{' '}
                  <strong className="font-semibold text-slate-900">
                    {db.assessment_standards.length}
                  </strong>{' '}
                  total standar
                </span>
              )
            }
          />

          {!hasGlobalQuery ? (
            <div className="divide-y divide-slate-200">
              {folderSections.map((section) => (
                <div
                  key={section.id}
                  className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3.5 bg-white hover:bg-orange-50/35 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => enterFolder(section.id)}
                    className="group flex min-w-0 flex-1 items-center gap-3.5 text-left cursor-pointer"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                        section.totalCount > 0
                          ? 'border-orange-200 bg-orange-50/70 text-orange-600 group-hover:bg-orange-100/80'
                          : 'border-slate-200 bg-slate-50 text-slate-400 group-hover:border-orange-200 group-hover:text-orange-500'
                      }`}
                    >
                      <Folder className="h-4.5 w-4.5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 group-hover:text-orange-700 transition-colors truncate">
                        {section.name}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 truncate tabular-nums">
                        <span>{section.totalCount} standar</span>
                        {section.notes && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{section.notes}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-2 ml-auto">
                    {canEdit && !section.isVirtual && (
                      <button
                        type="button"
                        onClick={() => openCreate(section.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5 text-orange-600" />
                        Tambah
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => enterFolder(section.id)}
                      aria-label={`Buka kelompok ${section.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 cursor-pointer whitespace-nowrap"
                    >
                      <span>Buka</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div>
              {matchingFoldersInGlobalSearch.length > 0 && (
                <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3">
                  <p className="text-[11px] font-semibold text-slate-600 mb-2">
                    Kelompok Penilaian yang cocok ({matchingFoldersInGlobalSearch.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {matchingFoldersInGlobalSearch.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => enterFolder(sec.id)}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 cursor-pointer"
                      >
                        <Folder className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                        <span>{sec.name}</span>
                        <span className="text-slate-400 tabular-nums">
                          ({sec.totalCount} standar)
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold w-12 text-center">No</th>
                      <th className="px-4 py-2.5 font-semibold">Kelompok</th>
                      <th className="px-4 py-2.5 font-semibold">Posisi</th>
                      <th className="px-4 py-2.5 font-semibold text-center">Tahun</th>
                      <th className="px-4 py-2.5 font-semibold">Mode Standar</th>
                      <th className="px-4 py-2.5 font-semibold">Detail Ketentuan</th>
                      {canEdit && (
                        <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {globalTable.paginatedItems.length === 0 ? (
                      <EmptyTableRow
                        colSpan={canEdit ? 7 : 6}
                        onReset={globalTable.resetAll}
                      />
                    ) : (
                      globalTable.paginatedItems.map((std, idx) =>
                        renderStandardRow(
                          std,
                          (globalTable.page - 1) * globalTable.pageSize + idx + 1,
                          { showGroupColumn: true }
                        )
                      )
                    )}
                  </tbody>
                </table>
              </div>

              <TablePaginationFooter
                page={globalTable.page}
                pageSize={globalTable.pageSize}
                totalItems={globalTable.totalItems}
                onPageChange={globalTable.setPage}
                onPageSizeChange={globalTable.setPageSize}
              />
            </div>
          )}
        </Card>
      )}

      {/* Modal Pengaturan Kelompok Penilaian langsung dari dalam folder */}
      <Modal
        open={groupSettingsOpen}
        onClose={() => setGroupSettingsOpen(false)}
        title="Pengaturan Kelompok Penilaian"
        subtitle="Perubahan nama dan catatan akan otomatis tersinkron dengan daftar master Kelompok Penilaian."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveGroupSettings} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Kelompok *
            </label>
            <input
              type="text"
              value={groupFormName}
              onChange={(e) => setGroupFormName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Catatan *
            </label>
            <textarea
              rows={3}
              value={groupFormNotes}
              onChange={(e) => setGroupFormNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              required
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGroupSettingsOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Simpan Pengaturan
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Ubah Standar Penilaian' : 'Tambah Standar Penilaian'}
        maxWidthClass="max-w-xl"
      >
        {formState && (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kelompok Penilaian
                </label>
                <select
                  value={formState.assessment_group_id}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      assessment_group_id: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  {db.assessment_groups.map((ag) => (
                    <option key={ag.id} value={ag.id}>
                      {ag.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tahun
                </label>
                <input
                  type="number"
                  value={formState.year}
                  onChange={(e) =>
                    setFormState({ ...formState, year: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Posisi
                </label>
                <select
                  value={formState.position_id}
                  onChange={(e) =>
                    setFormState({ ...formState, position_id: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  {db.positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatPositionLabel(p)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mode Standar
                </label>
                <select
                  value={formState.mode}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      mode: e.target.value as StandardMode,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <option value="Batas Aman">Batas Aman (Passing Grade Tunggal)</option>
                  <option value="Matriks Interval">Matriks Interval</option>
                </select>
              </div>
            </div>

            {formState.mode === 'Batas Aman' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nilai Batas Aman (Skala 0–100 atau 1–4)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={formState.passing_score ?? 75}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      passing_score: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                />
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Rentang Interval Skor
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState({
                        ...formState,
                        intervals: [
                          ...formState.intervals,
                          {
                            id: newUuid(),
                            min_score: 0,
                            max_score: 100,
                            label: 'Predikat Baru',
                            is_passing: true,
                          },
                        ],
                      })
                    }
                    className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold"
                  >
                    + Interval
                  </button>
                </div>
                {formState.intervals.map((inv, idx) => (
                  <div
                    key={inv.id}
                    className="grid grid-cols-12 gap-2 items-center text-xs"
                  >
                    <input
                      type="number"
                      step="0.01"
                      value={inv.min_score}
                      onChange={(e) => {
                        const next = [...formState.intervals];
                        next[idx] = { ...inv, min_score: Number(e.target.value) };
                        setFormState({ ...formState, intervals: next });
                      }}
                      className="col-span-2 rounded border border-slate-200 px-2 py-1 font-mono"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={inv.max_score}
                      onChange={(e) => {
                        const next = [...formState.intervals];
                        next[idx] = { ...inv, max_score: Number(e.target.value) };
                        setFormState({ ...formState, intervals: next });
                      }}
                      className="col-span-2 rounded border border-slate-200 px-2 py-1 font-mono"
                    />
                    <input
                      type="text"
                      value={inv.label}
                      onChange={(e) => {
                        const next = [...formState.intervals];
                        next[idx] = { ...inv, label: e.target.value };
                        setFormState({ ...formState, intervals: next });
                      }}
                      className="col-span-5 rounded border border-slate-200 px-2 py-1"
                    />
                    <label className="col-span-2 flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inv.is_passing}
                        onChange={(e) => {
                          const next = [...formState.intervals];
                          next[idx] = { ...inv, is_passing: e.target.checked };
                          setFormState({ ...formState, intervals: next });
                        }}
                        className="accent-orange-600"
                      />
                      Lulus
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          type: 'interval',
                          id: inv.id,
                          label: `Interval ${inv.min_score}–${inv.max_score} (${inv.label})`,
                        })
                      }
                      className="col-span-1 text-red-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                Simpan Standar
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={
          deleteTarget?.type === 'interval'
            ? 'Hapus Interval Skor'
            : 'Hapus Standar Penilaian'
        }
        itemName={deleteTarget?.label}
      />
    </div>
  );
};
