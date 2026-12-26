import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SearchableSelect } from '../components/SearchableSelect';
import { Edit2, Layers, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { formatPositionLabel } from '../utils/formatters';
import { buildTrashEntry, softDeleteMainEntity } from '../utils/trashVault';
import type {
  CycleYearOutput,
  DeletedRecordEntry,
  GroupAdhocActionMode,
  GroupAdhocTriggerRule,
  GroupAssessment,
  GroupFrequency,
  SanctionType,
} from '../types';
import {
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
  SemanticStatusText,
} from '../components/UIPrimitives';
import {
  matchesMultiFilter,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

export const GroupAssessmentsPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<GroupAssessment | null>(null);
  const [pendingSubTrash, setPendingSubTrash] = useState<DeletedRecordEntry[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'group' | 'component';
    id: string;
    label: string;
  } | null>(null);

  const canEdit = currentUser?.role === 'SuperAdmin';

  const filterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'reading_frequency',
        label: 'Frekuensi Pembacaan',
        multi: true,
        options: [
          { value: 'Bulan', label: 'Bulan' },
          { value: 'Triwulan', label: 'Triwulan' },
          { value: 'Tahun', label: 'Tahun' },
        ],
      },
      {
        key: 'status',
        label: 'Status',
        multi: false,
        options: [
          { value: 'active', label: 'Aktif' },
          { value: 'inactive', label: 'Non-Aktif' },
        ],
      },
    ],
    []
  );

  const filterFn = useCallback(
    (ga: GroupAssessment, searchLower: string, filters: Record<string, string>) => {
      if (
        !matchesMultiFilter(filters.reading_frequency, ga.reading_frequency)
      )
        return false;
      if (filters.status === 'active' && !ga.is_active) return false;
      if (filters.status === 'inactive' && ga.is_active) return false;
      if (!searchLower) return true;

      return (
        ga.name.toLowerCase().includes(searchLower) ||
        (ga.description || '').toLowerCase().includes(searchLower) ||
        ga.reading_frequency.toLowerCase().includes(searchLower)
      );
    },
    []
  );

  const table = useTableState(db.group_assessments, { filterFn });

  useEffect(() => {
    if (!pendingNavTarget || pendingNavTarget.menu !== 'group-assessments') return;
    if (pendingNavTarget.searchQuery) {
      table.setSearch(pendingNavTarget.searchQuery);
    }
    clearPendingNavTarget(pendingNavTarget.nonce);
  }, [pendingNavTarget, clearPendingNavTarget]);

  const openCreate = () => {
    const newGa: GroupAssessment = {
      id: newUuid(),
      name: '',
      position_ids: db.positions[0]?.id ? [db.positions[0].id] : [],
      reading_frequency: 'Triwulan',
      description: '',
      is_active: true,
      components: [
        {
          id: newUuid(),
          assessment_group_id: db.assessment_groups[0]?.id || '',
          base_weight: 100,
          is_trigger: true,
          enable_adhoc: false,
          adhoc_detail: '',
        },
      ],
      max_reset_years: 2,
      start_year: 2026,
      year_outputs: [
        { year_index: 1, output: 'Evaluasi' },
        { year_index: 2, output: 'Keputusan Akhir / Rotasi' },
      ],
      eligibility_matrix: [
        {
          id: newUuid(),
          min_score: 0,
          max_score: 69.99,
          label: 'Tidak Layak (Trigger)',
          is_eligible: false,
          triggers_sanction: true,
        },
        {
          id: newUuid(),
          min_score: 70,
          max_score: 100,
          label: 'Layak / Sesuai Standar',
          is_eligible: true,
          triggers_sanction: false,
        },
      ],
      sanction_rules: [
        { trigger_count: 2, sanction: 'Refresh' },
        { trigger_count: 3, sanction: 'Demosi' },
        { trigger_count: 4, sanction: 'Terminate' },
      ],
      adhoc_rules: [
        {
          id: newUuid(),
          trigger_count: 1,
          label: 'Opsi 1 · Evaluasi & Catatan',
          action_mode: 'note_only',
          target_component_ids: [],
          default_due_days: 14,
        },
        {
          id: newUuid(),
          trigger_count: 2,
          label: 'Opsi 2 · Ad-Hoc Komponen Belum Dinilai',
          action_mode: 'missing_components',
          target_component_ids: [],
          default_due_days: 14,
        },
      ],
      dismissed_adhoc_keys: [],
      program_duration_months: 3,
      roadmap: [
        {
          month_number: 1,
          activity_focus: 'Audit Harian & Penguatan SOP',
          monthly_target: 'Kepatuhan checklist >= 90%',
          question_group_id: db.question_groups[0]?.id || '',
          simple_prompt: 'Apakah checklist harian berjalan konsisten?',
        },
        {
          month_number: 2,
          activity_focus: 'Coaching Tim & Layanan',
          monthly_target: 'Zero komplain berulang',
          question_group_id: db.question_groups[0]?.id || '',
          simple_prompt: 'Bagaimana respons tim terhadap coaching?',
        },
        {
          month_number: 3,
          activity_focus: 'Evaluasi Akhir Pemulihan',
          monthly_target: 'Skor gabungan >= 75',
          question_group_id: db.question_groups[0]?.id || '',
          simple_prompt: 'Rekomendasi akhir pemulihan',
        },
      ],
      recovery_consecutive_periods: 2,
      recovery_min_score: 75,
    };
    setEditingId(null);
    setPendingSubTrash([]);
    setFormState(newGa);
    setFormOpen(true);
  };

  const openEdit = (ga: GroupAssessment) => {
    setEditingId(ga.id);
    setPendingSubTrash([]);
    const cloned = structuredClone(ga);
    cloned.adhoc_rules = cloned.adhoc_rules ?? [];
    cloned.dismissed_adhoc_keys = cloned.dismissed_adhoc_keys ?? [];
    setFormState(cloned);
    setFormOpen(true);
  };

  const handleDurationChange = (months: number) => {
    if (!formState) return;
    const clamped = Math.max(1, Math.min(12, months));
    const nextRoadmap = Array.from({ length: clamped }).map((_, i) => {
      const mNum = i + 1;
      const existing = formState.roadmap.find((r) => r.month_number === mNum);
      return (
        existing || {
          month_number: mNum,
          activity_focus: `Fokus Pembinaan Bulan ke-${mNum}`,
          monthly_target: 'Target pencapaian bulanan',
          question_group_id: db.question_groups[0]?.id || '',
          simple_prompt: '',
        }
      );
    });
    setFormState({
      ...formState,
      program_duration_months: clamped,
      roadmap: nextRoadmap,
    });
  };

  const handleYearsChange = (years: number) => {
    if (!formState) return;
    const clamped = Math.max(1, Math.min(5, years));
    const nextOutputs = Array.from({ length: clamped }).map((_, i) => {
      const yIdx = i + 1;
      const existing = formState.year_outputs.find((y) => y.year_index === yIdx);
      if (yIdx === clamped) {
        return { year_index: yIdx, output: 'Keputusan Akhir / Rotasi' as CycleYearOutput };
      }
      return existing || { year_index: yIdx, output: 'Evaluasi' as CycleYearOutput };
    });
    setFormState({
      ...formState,
      max_reset_years: clamped,
      year_outputs: nextOutputs,
    });
  };

  const totalWeight =
    formState?.components.reduce((sum, c) => sum + Number(c.base_weight || 0), 0) || 0;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;

    if (!formState.name.trim()) {
      showToast('Validasi', 'Nama Grup Asesment wajib diisi.', 'error');
      return;
    }
    if (formState.position_ids.length === 0) {
      showToast('Validasi', 'Pilih minimal 1 Tujuan Posisi.', 'error');
      return;
    }
    if (Math.abs(totalWeight - 100) > 0.01) {
      showToast(
        'Total Bobot Harus 100%',
        `Total bobot saat ini adalah ${totalWeight}%. Sesuaikan hingga tepat 100%.`,
        'error'
      );
      return;
    }

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          group_assessments: prev.group_assessments.map((g) =>
            g.id === editingId ? formState : g
          ),
          deleted_records:
            pendingSubTrash.length > 0
              ? [...pendingSubTrash, ...(prev.deleted_records || [])]
              : prev.deleted_records || [],
        };
      }
      return {
        ...prev,
        group_assessments: [formState, ...prev.group_assessments],
      };
    });

    setPendingSubTrash([]);
    setFormOpen(false);
    showToast(
      editingId ? 'Grup Asesment Diperbarui' : 'Grup Asesment Ditambahkan',
      `"${formState.name}" berhasil disimpan.`
    );
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === 'component') {
      if (editingId) {
        const savedGa = db.group_assessments.find((g) => g.id === editingId);
        const savedComp = savedGa?.components.find((c) => c.id === deleteTarget.id);
        if (savedGa && savedComp) {
          const entry = buildTrashEntry(currentUser, {
            entity_type: 'group_assessment_component',
            record_scope: 'sub_item',
            entity_key: savedComp.id,
            module_name: 'Grup Asesment · Komponen',
            item_label: deleteTarget.label,
            parent_ref: savedGa.id,
            parent_label: savedGa.name,
            related_summary: `Bobot ${savedComp.base_weight}%`,
            payload: { record: savedComp },
          });
          setPendingSubTrash((prev) => [entry, ...prev]);
        }
      }
      setFormState((prev) =>
        prev
          ? { ...prev, components: prev.components.filter((c) => c.id !== deleteTarget.id) }
          : prev
      );
      return;
    }
    const targetId = deleteTarget.id;
    const targetLabel = deleteTarget.label;
    mutateDb((prev) => softDeleteMainEntity(prev, 'group_assessment', targetId, currentUser));
    showToast(
      'Dipindahkan ke Data Terhapus',
      `Grup Asesment "${targetLabel}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
      'info'
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Grup Asesment"
        subtitle="Konfigurasi penggabungan komponen nilai berbobot 100%, roll-up lintas frekuensi, siklus reset tahunan, sanksi trigger, dan roadmap pembinaan bulanan."
        actions={
          canEdit && (
            <button
              type="button"
              onClick={openCreate}
              aria-label="Buat Grup Asesment"
              title="Buat Grup Asesment"
              className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              <span className="hidden sm:inline">Buat Grup Asesment</span>
            </button>
          )
        }
      />

      {db.group_assessments.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="Belum Ada Grup Asesment"
          description="Buat grup asesment untuk menggabungkan berbagai kelompok penilaian dan aturan trigger pembinaan."
          actionLabel={canEdit ? 'Buat Grup Asesment' : undefined}
          onAction={canEdit ? openCreate : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Cari nama grup asesment atau deskripsi..."
            filterFields={filterFields}
            appliedFilters={table.appliedFilters}
            onApplyFilters={table.setAppliedFilters}
            onResetFilters={table.resetFilters}
          />

          {table.paginatedItems.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              <p>Tidak ada grup asesment yang cocok dengan pencarian atau filter.</p>
              <button
                type="button"
                onClick={table.resetAll}
                className="mt-2.5 inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
              >
                Atur ulang pencarian &amp; filter
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {table.paginatedItems.map((ga) => (
                <div key={ga.id} className="p-5 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>Frekuensi {ga.reading_frequency}</span>
                        <span aria-hidden="true">·</span>
                        <span>Siklus {ga.max_reset_years} Tahun (Mulai {ga.start_year})</span>
                        <span aria-hidden="true">·</span>
                        <SemanticStatusText
                          tone={ga.is_active ? 'success' : 'neutral'}
                          label={ga.is_active ? 'Aktif' : 'Non-Aktif'}
                        />
                      </div>
                      <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">{ga.name}</h2>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{ga.description}</p>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEdit(ga)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit2 className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                          Ubah
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              type: 'group',
                              id: ga.id,
                              label: ga.name,
                            })
                          }
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5 text-slate-400 dark:text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          aria-label="Hapus grup asesment"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 border-t border-slate-100 dark:border-slate-800/70 pt-4 md:grid-cols-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Komponen & Bobot (100%)
                      </p>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                        {ga.components.map((c) => {
                          const ag = db.assessment_groups.find(
                            (a) => a.id === c.assessment_group_id
                          );
                          return (
                            <li key={c.id} className="flex justify-between gap-2">
                              <span className="truncate">
                                {ag?.name || c.assessment_group_id}
                                {c.is_trigger ? ' (Trigger)' : ''}
                              </span>
                              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                {c.base_weight}%
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Jenjang Sanksi & Pemulihan
                      </p>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                        {ga.sanction_rules.map((sr) => (
                          <li key={sr.trigger_count}>
                            {sr.trigger_count}x Trigger →{' '}
                            <strong className="text-slate-900 dark:text-slate-100">{sr.sanction}</strong>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                        Pulih permanen bila skor &ge; {ga.recovery_min_score} selama{' '}
                        {ga.recovery_consecutive_periods} periode berturut-turut.
                      </p>
                      {(ga.adhoc_rules || []).length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-0.5">
                          <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            Aturan Ad-Hoc Bertingkat
                          </p>
                          {(ga.adhoc_rules || [])
                            .slice()
                            .sort((a, b) => a.trigger_count - b.trigger_count)
                            .map((ar) => (
                              <p
                                key={ar.id}
                                className="text-[11px] text-slate-600 dark:text-slate-400"
                              >
                                Trigger {ar.trigger_count}x · {ar.label} ·{' '}
                                {ar.action_mode === 'note_only'
                                  ? 'Catatan saja'
                                  : ar.action_mode === 'missing_components'
                                    ? 'Semua belum dinilai'
                                    : `${ar.target_component_ids.length} komponen pilihan`}
                              </p>
                            ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Roadmap Monitoring ({ga.program_duration_months} Bulan)
                      </p>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                        {ga.roadmap.slice(0, 3).map((r) => (
                          <li key={r.month_number} className="truncate">
                            Bln {r.month_number}: {r.activity_focus}
                          </li>
                        ))}
                        {ga.roadmap.length > 3 && (
                          <li className="text-slate-400 dark:text-slate-500">
                            +{ga.roadmap.length - 3} bulan lainnya...
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <TablePaginationFooter
            page={table.page}
            pageSize={table.pageSize}
            totalItems={table.totalItems}
            onPageChange={table.setPage}
            onPageSizeChange={table.setPageSize}
          />
        </Card>
      )}

      {/* Modal 4-Card Builder */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Ubah Grup Asesment' : 'Buat Grup Asesment Baru'}
        subtitle="Lengkapi 4 bagian konfigurasi di bawah ini. Total bobot komponen wajib 100%."
        maxWidthClass="max-w-4xl"
      >
        {formState && (
          <form onSubmit={handleSave} className="space-y-6">
            {/* Card 1: Identitas & Frekuensi */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                1. Identitas & Frekuensi Pembacaan
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Grup Asesment
                  </label>
                  <input
                    type="text"
                    value={formState.name}
                    onChange={(e) =>
                      setFormState({ ...formState, name: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Satuan Pembacaan Gabungan
                  </label>
                  <SearchableSelect
                    ariaLabel="Satuan Pembacaan Gabungan"
                    value={formState.reading_frequency}
                    onChange={(val) =>
                      setFormState({
                        ...formState,
                        reading_frequency: val as GroupFrequency,
                      })
                    }
                    options={[
                      { value: 'Bulan', label: 'Bulan' },
                      { value: 'Triwulan', label: 'Triwulan' },
                      { value: 'Tahun', label: 'Tahun' },
                    ]}
                    searchable={false}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tujuan Posisi (Multi-Select)
                </label>
                <div className="flex flex-wrap gap-2">
                  {db.positions.map((pos) => {
                    const checked = formState.position_ids.includes(pos.id);
                    return (
                      <label
                        key={pos.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs cursor-pointer ${
                          checked
                            ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-400 font-semibold'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setFormState({
                              ...formState,
                              position_ids: e.target.checked
                                ? [...formState.position_ids, pos.id]
                                : formState.position_ids.filter((id) => id !== pos.id),
                            })
                          }
                          className="accent-orange-600"
                        />
                        {formatPositionLabel(pos)}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                <input
                  type="text"
                  value={formState.description}
                  onChange={(e) =>
                    setFormState({ ...formState, description: e.target.value })
                  }
                  placeholder="Deskripsi grup asesment..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                />
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.is_active}
                    onChange={(e) =>
                      setFormState({ ...formState, is_active: e.target.checked })
                    }
                    className="accent-orange-600 h-4 w-4"
                  />
                  Aktifkan Grup Asesment
                </label>
              </div>
            </div>

            {/* Card 2: Komponen Kelompok Penilaian & Bobot */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  2. Komponen Kelompok Penilaian & Bobot (Total:{' '}
                  <span
                    className={
                      Math.abs(totalWeight - 100) < 0.01
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }
                  >
                    {totalWeight}%
                  </span>
                  )
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setFormState({
                      ...formState,
                      components: [
                        ...formState.components,
                        {
                          id: newUuid(),
                          assessment_group_id: db.assessment_groups[0]?.id || '',
                          base_weight: 0,
                          is_trigger: false,
                          enable_adhoc: false,
                          adhoc_detail: '',
                        },
                      ],
                    })
                  }
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  + Tambah Komponen
                </button>
              </div>

              <div className="space-y-3">
                {formState.components.map((comp, idx) => (
                  <div
                    key={comp.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-center">
                      <div className="sm:col-span-5">
                        <SearchableSelect
                          ariaLabel="Kelompok Penilaian"
                          value={comp.assessment_group_id}
                          onChange={(val) => {
                            const next = [...formState.components];
                            next[idx] = { ...comp, assessment_group_id: val };
                            setFormState({ ...formState, components: next });
                          }}
                          options={db.assessment_groups.map((ag) => ({
                            value: ag.id,
                            label: ag.name,
                          }))}
                          searchPlaceholder="Cari kelompok..."
                          searchable={true}
                          compact={true}
                        />
                      </div>

                      <div className="sm:col-span-2 flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={comp.base_weight}
                          onChange={(e) => {
                            const next = [...formState.components];
                            next[idx] = {
                              ...comp,
                              base_weight: Number(e.target.value),
                            };
                            setFormState({ ...formState, components: next });
                          }}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono"
                        />
                        <span className="text-xs text-slate-500 dark:text-slate-400">%</span>
                      </div>

                      <label className="sm:col-span-2 flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={comp.is_trigger}
                          onChange={(e) => {
                            const next = [...formState.components];
                            next[idx] = { ...comp, is_trigger: e.target.checked };
                            setFormState({ ...formState, components: next });
                          }}
                          className="accent-orange-600"
                        />
                        Trigger
                      </label>

                      <label className="sm:col-span-2 flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={comp.enable_adhoc}
                          onChange={(e) => {
                            const next = [...formState.components];
                            next[idx] = { ...comp, enable_adhoc: e.target.checked };
                            setFormState({ ...formState, components: next });
                          }}
                          className="accent-orange-600"
                        />
                        Ad-Hoc
                      </label>

                      {formState.components.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const ag = db.assessment_groups.find(
                              (a) => a.id === comp.assessment_group_id
                            );
                            setDeleteTarget({
                              type: 'component',
                              id: comp.id,
                              label: `Komponen ${ag?.name || comp.assessment_group_id} (${comp.base_weight}%)`,
                            });
                          }}
                          className="sm:col-span-1 text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 justify-self-end cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {comp.enable_adhoc && (
                      <input
                        type="text"
                        value={comp.adhoc_detail}
                        onChange={(e) => {
                          const next = [...formState.components];
                          next[idx] = { ...comp, adhoc_detail: e.target.value };
                          setFormState({ ...formState, components: next });
                        }}
                        placeholder="Detail fitur Ad-Hoc komponen ini..."
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Card 3: Siklus Reset & Tahapan Keputusan */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                3. Siklus Reset & Tahapan Keputusan
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Maksimal Reset Siklus (Tahun)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={formState.max_reset_years}
                    onChange={(e) => handleYearsChange(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Mulai dari Periode Tahun
                  </label>
                  <input
                    type="number"
                    value={formState.start_year}
                    onChange={(e) =>
                      setFormState({ ...formState, start_year: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {formState.year_outputs.map((yo, idx) => {
                  const isLast = idx === formState.year_outputs.length - 1;
                  return (
                    <div
                      key={yo.year_index}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Akhir Tahun ke-{yo.year_index}
                      </span>
                      {isLast ? (
                        <span className="font-bold text-orange-700 dark:text-orange-400">
                          Keputusan Akhir / Rotasi
                        </span>
                      ) : (
                        <div className="min-w-[160px]">
                          <SearchableSelect
                            ariaLabel={`Output Tahun ke-${yo.year_index}`}
                            value={yo.output}
                            onChange={(val) => {
                              const next = [...formState.year_outputs];
                              next[idx] = {
                                ...yo,
                                output: val as CycleYearOutput,
                              };
                              setFormState({ ...formState, year_outputs: next });
                            }}
                            options={[
                              { value: 'Evaluasi', label: 'Evaluasi' },
                              { value: 'Keputusan Rotasi', label: 'Keputusan Rotasi' },
                            ]}
                            searchable={false}
                            compact={true}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Card 4: Matriks Kelayakan, Sanksi & Roadmap */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                4. Matriks Kelayakan, Rule Trigger & Roadmap Bulanan
              </h3>

              {/* Jenjang Sanksi & Pemulihan */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {formState.sanction_rules.map((sr, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs space-y-1"
                  >
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Jika Trigger {sr.trigger_count}x
                    </label>
                    <SearchableSelect
                      ariaLabel={`Sanksi Trigger ${sr.trigger_count}x`}
                      value={sr.sanction}
                      onChange={(val) => {
                        const next = [...formState.sanction_rules];
                        next[idx] = {
                          ...sr,
                          sanction: val as SanctionType,
                        };
                        setFormState({ ...formState, sanction_rules: next });
                      }}
                      options={[
                        { value: 'Refresh', label: 'Refresh' },
                        { value: 'Demosi', label: 'Demosi' },
                        { value: 'Terminate', label: 'Terminate' },
                      ]}
                      searchable={false}
                      compact={true}
                    />
                  </div>
                ))}
              </div>

              {/* Aturan Trigger & Ad-Hoc Bertingkat */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Aturan Trigger &amp; Penilaian Ad-Hoc Bertingkat
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Jika komponen bertanda Trigger mencapai jumlah di bawah standar, sisa komponen yang belum dinilai masuk ke Antrean Ad-Hoc. Jika semua komponen triwulan sudah lengkap, Ad-Hoc otomatis tidak muncul.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const current = formState.adhoc_rules || [];
                      const nextCount =
                        current.length > 0
                          ? Math.max(...current.map((r) => r.trigger_count)) + 1
                          : 1;
                      const nextRule: GroupAdhocTriggerRule = {
                        id: newUuid(),
                        trigger_count: nextCount,
                        label: `Opsi ${nextCount} · Tindak Lanjut Trigger ${nextCount}x`,
                        action_mode: nextCount === 1 ? 'note_only' : 'missing_components',
                        target_component_ids: [],
                        default_due_days: 14,
                      };
                      setFormState({
                        ...formState,
                        adhoc_rules: [...current, nextRule],
                      });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600 dark:text-orange-400 hover:text-orange-700 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" /> Tambah Aturan Ad-Hoc
                  </button>
                </div>

                {(formState.adhoc_rules || []).length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-3">
                    Belum ada aturan Ad-Hoc otomatis. Klik Tambah Aturan Ad-Hoc untuk mengatur tindakan bertingkat (misal Trigger 1x, Trigger 2x).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(formState.adhoc_rules || []).map((rule, rIdx) => (
                      <div
                        key={rule.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Trigger (x)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={12}
                              value={rule.trigger_count}
                              onChange={(e) => {
                                const next = [...(formState.adhoc_rules || [])];
                                next[rIdx] = {
                                  ...rule,
                                  trigger_count: Math.max(1, Number(e.target.value) || 1),
                                };
                                setFormState({ ...formState, adhoc_rules: next });
                              }}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs tabular-nums"
                            />
                          </div>

                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Label Opsi / Tindakan
                            </label>
                            <input
                              type="text"
                              value={rule.label}
                              onChange={(e) => {
                                const next = [...(formState.adhoc_rules || [])];
                                next[rIdx] = { ...rule, label: e.target.value };
                                setFormState({ ...formState, adhoc_rules: next });
                              }}
                              placeholder="Misal: Opsi 2 · Ad-Hoc Semua"
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Mode Penanganan
                            </label>
                            <SearchableSelect
                              ariaLabel={`Mode penanganan trigger ${rule.trigger_count}x`}
                              value={rule.action_mode}
                              onChange={(val) => {
                                const next = [...(formState.adhoc_rules || [])];
                                next[rIdx] = {
                                  ...rule,
                                  action_mode: val as GroupAdhocActionMode,
                                };
                                setFormState({ ...formState, adhoc_rules: next });
                              }}
                              options={[
                                { value: 'note_only', label: 'Catatan / Opsi Manual' },
                                {
                                  value: 'missing_components',
                                  label: 'Semua Belum Dinilai',
                                },
                                {
                                  value: 'selected_components',
                                  label: 'Komponen Pilihan',
                                },
                              ]}
                              searchable={false}
                              compact={true}
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              Tenggat (Hari)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={90}
                              value={rule.default_due_days}
                              disabled={rule.action_mode === 'note_only'}
                              onChange={(e) => {
                                const next = [...(formState.adhoc_rules || [])];
                                next[rIdx] = {
                                  ...rule,
                                  default_due_days: Math.max(
                                    1,
                                    Math.min(90, Number(e.target.value) || 14)
                                  ),
                                };
                                setFormState({ ...formState, adhoc_rules: next });
                              }}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs tabular-nums disabled:opacity-50"
                            />
                          </div>

                          <div className="sm:col-span-1 flex justify-end pb-1">
                            <button
                              type="button"
                              onClick={() => {
                                const next = (formState.adhoc_rules || []).filter(
                                  (r) => r.id !== rule.id
                                );
                                setFormState({ ...formState, adhoc_rules: next });
                              }}
                              aria-label="Hapus aturan Ad-Hoc"
                              className="text-red-500 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer p-1"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {rule.action_mode === 'selected_components' && (
                          <div className="pt-1 flex flex-wrap items-center gap-3">
                            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                              Komponen sasaran:
                            </span>
                            {formState.components.map((comp) => {
                              const ag = db.assessment_groups.find(
                                (g) => g.id === comp.assessment_group_id
                              );
                              const checked = rule.target_component_ids.includes(comp.id);
                              return (
                                <label
                                  key={comp.id}
                                  className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const nextIds = e.target.checked
                                        ? [...rule.target_component_ids, comp.id]
                                        : rule.target_component_ids.filter(
                                            (id) => id !== comp.id
                                          );
                                      const next = [...(formState.adhoc_rules || [])];
                                      next[rIdx] = {
                                        ...rule,
                                        target_component_ids: nextIds,
                                      };
                                      setFormState({ ...formState, adhoc_rules: next });
                                    }}
                                    className="accent-orange-600"
                                  />
                                  <span>{ag?.name || comp.assessment_group_id}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Durasi Program (Bulan)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={formState.program_duration_months}
                    onChange={(e) => handleDurationChange(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Syarat Pemulihan (Periode Berturut)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={formState.recovery_consecutive_periods}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        recovery_consecutive_periods: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Skor Minimal Pemulihan
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={formState.recovery_min_score}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        recovery_min_score: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>

              {/* Roadmap Builder */}
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {formState.roadmap.map((rm, idx) => (
                  <div
                    key={rm.month_number}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-12 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs items-center"
                  >
                    <span className="sm:col-span-2 font-bold text-slate-800 dark:text-slate-200">
                      Bulan ke-{rm.month_number}
                    </span>
                    <input
                      type="text"
                      value={rm.activity_focus}
                      onChange={(e) => {
                        const next = [...formState.roadmap];
                        next[idx] = { ...rm, activity_focus: e.target.value };
                        setFormState({ ...formState, roadmap: next });
                      }}
                      placeholder="Fokus Aktivitas"
                      className="sm:col-span-4 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1"
                    />
                    <input
                      type="text"
                      value={rm.monthly_target}
                      onChange={(e) => {
                        const next = [...formState.roadmap];
                        next[idx] = { ...rm, monthly_target: e.target.value };
                        setFormState({ ...formState, roadmap: next });
                      }}
                      placeholder="Target Bulanan"
                      className="sm:col-span-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1"
                    />
                    <div className="sm:col-span-3">
                      <SearchableSelect
                        ariaLabel="Grup Pertanyaan Roadmap"
                        value={rm.question_group_id || ''}
                        onChange={(val) => {
                          const next = [...formState.roadmap];
                          next[idx] = { ...rm, question_group_id: val };
                          setFormState({ ...formState, roadmap: next });
                        }}
                        options={[
                          { value: '', label: 'Soal Sederhana' },
                          ...db.question_groups.map((qg) => ({
                            value: qg.id,
                            label: qg.name,
                          })),
                        ]}
                        searchPlaceholder="Cari grup pertanyaan..."
                        searchable={true}
                        compact={true}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                Simpan Grup Asesment
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={deleteTarget?.type === 'component' ? 'Hapus Komponen Penilaian' : 'Hapus Grup Asesment'}
        itemName={deleteTarget?.label}
      />
    </div>
  );
};
