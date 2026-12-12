import React, { useCallback, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ClipboardCheck, Copy, Edit2, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
} from '../utils/formatters';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { stripHtmlToPlainText } from '../utils/richText';
import type {
  Assessment,
  AssessmentSchedulingMode,
  EmploymentStatus,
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
  EmptyTableRow,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';

export const AssessmentsPage: React.FC = () => {
  const { db, mutateDb } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Assessment | null>(null);
  const [stageDraft, setStageDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'assessment'; item: Assessment }
    | { kind: 'stage'; index: number; label: string }
    | { kind: 'block'; id: string; label: string }
    | { kind: 'rule'; id: string; label: string }
    | null
  >(null);

  const filterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'assessment_group_id',
        label: 'Kelompok Penilaian',
        options: db.assessment_groups.map((ag) => ({ value: ag.id, label: ag.name })),
      },
      {
        key: 'scheduling_mode',
        label: 'Tipe / Mode',
        options: [
          {
            value: 'Penilai Random sesuai Komposisi',
            label: 'Penilai Random sesuai Komposisi',
          },
          {
            value: 'Penilai Massal per Penempatan',
            label: 'Penilai Massal per Penempatan',
          },
          { value: 'Penilai Spesifik', label: 'Penilai Spesifik' },
          { value: 'Self Asesment', label: 'Self Asesment' },
        ],
      },
      {
        key: 'status',
        label: 'Status',
        options: [
          { value: 'active', label: 'Aktif' },
          { value: 'inactive', label: 'Draf / Non-Aktif' },
        ],
      },
    ],
    [db.assessment_groups]
  );

  const filterFn = useCallback(
    (asm: Assessment, searchLower: string, filters: Record<string, string>) => {
      if (
        filters.assessment_group_id &&
        asm.assessment_group_id !== filters.assessment_group_id
      )
        return false;
      if (filters.scheduling_mode && asm.scheduling_mode !== filters.scheduling_mode)
        return false;
      if (filters.status === 'active' && !asm.is_active) return false;
      if (filters.status === 'inactive' && asm.is_active) return false;
      if (!searchLower) return true;

      const agName =
        db.assessment_groups.find((g) => g.id === asm.assessment_group_id)?.name || '';
      return (
        asm.name.toLowerCase().includes(searchLower) ||
        asm.initial.toLowerCase().includes(searchLower) ||
        (asm.description || '').toLowerCase().includes(searchLower) ||
        agName.toLowerCase().includes(searchLower)
      );
    },
    [db.assessment_groups]
  );

  const table = useTableState(db.assessments, { filterFn });

  const openCreate = () => {
    const firstAg = db.assessment_groups[0]?.id || '';
    const firstQg = db.question_groups[0]?.id || '';
    const firstPos = db.positions[0]?.id || '';
    setEditingId(null);
    setFormState({
      id: newUuid(),
      assessment_group_id: firstAg,
      initial: '',
      name: '',
      description: '',
      scheduling_mode: 'Penilai Random sesuai Komposisi',
      assessor_quota: 2,
      is_active: true,
      allow_manual_add: false,
      allow_cross_placement_assessor: false,
      question_blocks: [
        {
          id: newUuid(),
          question_group_id: firstQg,
          position_id: firstPos,
          question_count: 2,
          is_random: true,
          selected_question_ids: [],
          easy_count: 0,
          medium_count: 0,
          hard_count: 0,
        },
      ],
      assessor_rules: [],
      stage_options: [],
      randomize_question_order: false,
    });
    setStageDraft('');
    setFormOpen(true);
  };

  const openEdit = (asm: Assessment) => {
    setEditingId(asm.id);
    const cloned = structuredClone(asm);
    cloned.stage_options = cloned.stage_options ? [...cloned.stage_options] : [];
    cloned.randomize_question_order = Boolean(cloned.randomize_question_order);
    setFormState(cloned);
    setStageDraft('');
    setFormOpen(true);
  };

  // Duplikasi (Clone) feature -> creates inactive draft copy
  const handleDuplicate = (asm: Assessment) => {
    const cloned: Assessment = {
      ...structuredClone(asm),
      id: newUuid(),
      initial: `${asm.initial}-COPY`,
      name: `${asm.name} (Salinan Draf)`,
      is_active: false,
    };
    mutateDb((prev) => ({
      ...prev,
      assessments: [cloned, ...prev.assessments],
    }));
    showToast(
      'Penilaian Diduplikasi',
      `Salinan draf "${cloned.name}" dibuat dalam status Non-Aktif untuk disesuaikan.`
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;

    if (!formState.name.trim() || !formState.initial.trim()) {
      showToast('Validasi', 'Inisial dan Nama Penilaian wajib diisi.', 'error');
      return;
    }

    // Validate Question Blocks
    for (const block of formState.question_blocks) {
      const qg = db.question_groups.find((g) => g.id === block.question_group_id);
      if (!block.is_random) {
        if (block.selected_question_ids.length !== block.question_count) {
          showToast(
            'Validasi Soal Manual',
            `Mode Tidak Random wajib memilih tepat ${block.question_count} butir soal untuk blok "${qg?.name}".`,
            'error'
          );
          return;
        }
      } else if (qg?.is_leveled) {
        const sumLevel = block.easy_count + block.medium_count + block.hard_count;
        if (sumLevel !== block.question_count) {
          showToast(
            'Validasi Distribusi Level',
            `Total Mudah + Sedang + Susah (${sumLevel}) harus sama dengan Jumlah Soal Ditampilkan (${block.question_count}) untuk "${qg.name}".`,
            'error'
          );
          return;
        }
      }
    }

    if (
      formState.scheduling_mode === 'Penilai Random sesuai Komposisi' &&
      formState.assessor_rules.some((r) => !r.assessor_employment_status.trim())
    ) {
      showToast(
        'Aturan Penilai Belum Lengkap',
        'Status Karyawan penilai wajib dipilih (tambahkan dulu di Konfigurasi -> Status Karyawan).',
        'error'
      );
      return;
    }

    const normalizedFormState: Assessment =
      formState.scheduling_mode === 'Self Asesment'
        ? {
            ...formState,
            assessor_quota: 1,
            allow_cross_placement_assessor: false,
            assessor_rules: [],
          }
        : formState;

    mutateDb((prev) => {
      if (editingId) {
        return {
          ...prev,
          assessments: prev.assessments.map((a) =>
            a.id === editingId ? normalizedFormState : a
          ),
        };
      }
      return {
        ...prev,
        assessments: [normalizedFormState, ...prev.assessments],
      };
    });

    setFormOpen(false);
    showToast(
      editingId ? 'Penilaian Diperbarui' : 'Penilaian Dibuat',
      `Instrumen "${normalizedFormState.name}" berhasil disimpan.`
    );
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;

    if (deleteTarget.kind === 'assessment') {
      const targetId = deleteTarget.item.id;
      mutateDb((prev) => ({
        ...prev,
        assessments: prev.assessments.filter((a) => a.id !== targetId),
      }));
      showToast(
        'Penilaian Dihapus',
        `Instrumen "${deleteTarget.item.name}" telah dihapus.`,
        'info'
      );
    } else if (deleteTarget.kind === 'stage' && formState) {
      setFormState({
        ...formState,
        stage_options: (formState.stage_options || []).filter(
          (_, i) => i !== deleteTarget.index
        ),
      });
    } else if (deleteTarget.kind === 'block' && formState) {
      setFormState({
        ...formState,
        question_blocks: formState.question_blocks.filter(
          (b) => b.id !== deleteTarget.id
        ),
      });
    } else if (deleteTarget.kind === 'rule' && formState) {
      setFormState({
        ...formState,
        assessor_rules: formState.assessor_rules.filter(
          (r) => r.id !== deleteTarget.id
        ),
      });
    }

    setDeleteTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Master Penilaian"
        subtitle="Kelola instrumen penilaian, blok kelompok pertanyaan (acak berlevel / pilihan manual), aturan penilai, serta fitur Duplikasi periode berikutnya."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Buat Penilaian
          </button>
        }
      />

      {db.assessments.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title="Belum Ada Instrumen Penilaian"
          description="Buat instrumen penilaian untuk mulai menjadwalkan evaluasi."
          actionLabel="Buat Penilaian Pertama"
          onAction={openCreate}
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Cari inisial, nama penilaian, kelompok..."
            filterFields={filterFields}
            appliedFilters={table.appliedFilters}
            onApplyFilters={table.setAppliedFilters}
            onResetFilters={table.resetFilters}
          />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Inisial & Nama Penilaian</th>
                  <th className="px-4 py-3 font-semibold">Kelompok Penilaian</th>
                  <th className="px-4 py-3 font-semibold">Tipe / Mode</th>
                  <th className="px-4 py-3 font-semibold text-right">Kuota Penilai</th>
                  <th className="px-4 py-3 font-semibold">Status & Flags</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={6} onReset={table.resetAll} />
                ) : (
                  table.paginatedItems.map((asm) => {
                    const ag = db.assessment_groups.find(
                      (g) => g.id === asm.assessment_group_id
                    );
                    return (
                      <tr key={asm.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{asm.name}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {asm.initial} · {asm.question_blocks.length} blok soal
                            {(asm.stage_options?.length || 0) > 0
                              ? ` · ${asm.stage_options!.length} tahap`
                              : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {ag?.name || asm.assessment_group_id}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {asm.scheduling_mode}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                          {asm.assessor_quota}
                        </td>
                        <td className="px-4 py-3">
                          <SemanticStatusText
                            tone={asm.is_active ? 'success' : 'neutral'}
                            label={asm.is_active ? 'Aktif' : 'Draf / Non-Aktif'}
                          />
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {asm.allow_manual_add ? 'Tambah Manual Ya' : 'Admin Only'} ·{' '}
                            {asm.scheduling_mode === 'Self Asesment'
                              ? 'Menilai Diri Sendiri'
                              : asm.allow_cross_placement_assessor
                                ? 'Lintas Toko Ya'
                                : 'Satu Toko'}
                            {asm.randomize_question_order ? ' · Acak Nomor' : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDuplicate(asm)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5 text-slate-500" />
                              Duplikasi
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(asm)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({ kind: 'assessment', item: asm })
                              }
                              title="Hapus instrumen penilaian"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </button>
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
          />
        </Card>
      )}

      {/* Modal 3-Card Form */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Ubah Master Penilaian' : 'Buat Master Penilaian'}
        subtitle="Susun Informasi Utama, Blok Kelompok Pertanyaan, dan Aturan Penilai."
        maxWidthClass="max-w-4xl"
      >
        {formState && (
          <form onSubmit={handleSave} className="space-y-6">
            {/* Card 1: Informasi Utama */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">1. Informasi Utama</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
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
                    Inisial
                  </label>
                  <input
                    type="text"
                    value={formState.initial}
                    onChange={(e) =>
                      setFormState({ ...formState, initial: e.target.value })
                    }
                    placeholder="Contoh: KPI-HOD"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nama Penilaian
                  </label>
                  <input
                    type="text"
                    value={formState.name}
                    onChange={(e) =>
                      setFormState({ ...formState, name: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tipe Penilaian
                  </label>
                  <select
                    value={formState.scheduling_mode}
                    onChange={(e) => {
                      const nextMode = e.target.value as AssessmentSchedulingMode;
                      setFormState({
                        ...formState,
                        scheduling_mode: nextMode,
                        assessor_quota:
                          nextMode === 'Self Asesment' ? 1 : formState.assessor_quota,
                        allow_cross_placement_assessor:
                          nextMode === 'Self Asesment'
                            ? false
                            : formState.allow_cross_placement_assessor,
                        assessor_rules:
                          nextMode === 'Self Asesment' ? [] : formState.assessor_rules,
                      });
                    }}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="Penilai Random sesuai Komposisi">Penilai Random</option>
                    <option value="Penilai Massal per Penempatan">
                      Penilai Massal per Penempatan
                    </option>
                    <option value="Penilai Spesifik">Penilai Spesifik</option>
                    <option value="Self Asesment">
                      Self Asesment (Menilai Diri Sendiri)
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Jumlah Penilai (Kuota)
                    {formState.scheduling_mode === 'Self Asesment' && (
                      <span className="ml-1.5 text-[11px] font-normal text-orange-700">
                        (Otomatis 1 untuk Self Asesment)
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={
                      formState.scheduling_mode === 'Self Asesment'
                        ? 1
                        : formState.assessor_quota
                    }
                    readOnly={formState.scheduling_mode === 'Self Asesment'}
                    disabled={formState.scheduling_mode === 'Self Asesment'}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        assessor_quota: Number(e.target.value),
                      })
                    }
                    className={`w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono ${
                      formState.scheduling_mode === 'Self Asesment'
                        ? 'bg-slate-100 text-slate-500 cursor-not-allowed'
                        : ''
                    }`}
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Deskripsi
                  </label>
                  <textarea
                    rows={2}
                    value={formState.description}
                    onChange={(e) =>
                      setFormState({ ...formState, description: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs font-semibold text-slate-700">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.is_active}
                    onChange={(e) =>
                      setFormState({ ...formState, is_active: e.target.checked })
                    }
                    className="accent-orange-600 h-4 w-4"
                  />
                  Aktif
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.allow_manual_add}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        allow_manual_add: e.target.checked,
                      })
                    }
                    className="accent-orange-600 h-4 w-4"
                  />
                  Tambah Manual (Tampil di SuperUser)
                </label>
                {formState.scheduling_mode !== 'Self Asesment' && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.allow_cross_placement_assessor}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          allow_cross_placement_assessor: e.target.checked,
                        })
                      }
                      className="accent-orange-600 h-4 w-4"
                    />
                    Penilai Lintas Jenis Penempatan
                  </label>
                )}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(formState.randomize_question_order)}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        randomize_question_order: e.target.checked,
                      })
                    }
                    className="accent-orange-600 h-4 w-4"
                  />
                  Acak Nomor / Urutan Soal (Berbeda tiap penilai/peserta)
                </label>
              </div>

              {/* Urutan / Tahap Penilaian (Opsional, misal Magang ke-1, ke-2) */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Urutan / Tahap Penilaian (Opsional)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Tambahkan tahapan berurutan jika instrumen ini dipakai berkala (misal Magang ke-1, ke-2, ke-3) agar muncul sebagai pilihan tahap di Penilaian Terjadwal &amp; filter Dashboard.
                    </p>
                  </div>
                  {(formState.stage_options?.length || 0) === 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setFormState({
                          ...formState,
                          stage_options: ['Magang ke-1', 'Magang ke-2', 'Magang ke-3'],
                        })
                      }
                      className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-50 cursor-pointer whitespace-nowrap"
                    >
                      + Template Magang (1–3)
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={stageDraft}
                    onChange={(e) => setStageDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const clean = stageDraft.trim();
                        if (!clean) return;
                        const current = formState.stage_options || [];
                        if (!current.includes(clean)) {
                          setFormState({
                            ...formState,
                            stage_options: [...current, clean],
                          });
                        }
                        setStageDraft('');
                      }
                    }}
                    placeholder="Contoh: Magang ke-1 atau Tahap Evaluasi Awal"
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = stageDraft.trim();
                      if (!clean) return;
                      const current = formState.stage_options || [];
                      if (!current.includes(clean)) {
                        setFormState({
                          ...formState,
                          stage_options: [...current, clean],
                        });
                      }
                      setStageDraft('');
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    + Tambah Tahap
                  </button>
                </div>

                {(formState.stage_options?.length || 0) > 0 && (
                  <div className="space-y-1.5">
                    {formState.stage_options!.map((stage, idx) => (
                      <div
                        key={`${stage}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-slate-800">
                          <span className="font-mono text-slate-400 mr-2">{idx + 1}.</span>
                          {stage}
                        </span>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const arr = [...(formState.stage_options || [])];
                              [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                              setFormState({ ...formState, stage_options: arr });
                            }}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            title="Geser ke atas"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === formState.stage_options!.length - 1}
                            onClick={() => {
                              const arr = [...(formState.stage_options || [])];
                              [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
                              setFormState({ ...formState, stage_options: arr });
                            }}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                            title="Geser ke bawah"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'stage',
                                index: idx,
                                label: stage,
                              })
                            }
                            className="rounded p-1 text-red-500 hover:bg-red-50 cursor-pointer"
                            title="Hapus tahap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Kelompok Pertanyaan Penilaian (Multi-blok) */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  2. Kelompok Pertanyaan Penilaian
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    setFormState({
                      ...formState,
                      question_blocks: [
                        ...formState.question_blocks,
                        {
                          id: newUuid(),
                          question_group_id: db.question_groups[0]?.id || '',
                          position_id: db.positions[0]?.id || '',
                          question_count: 1,
                          is_random: true,
                          selected_question_ids: [],
                          easy_count: 0,
                          medium_count: 0,
                          hard_count: 0,
                        },
                      ],
                    })
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  + Tambah Blok Soal
                </button>
              </div>

              {formState.question_blocks.map((block, idx) => {
                const qg = db.question_groups.find(
                  (g) => g.id === block.question_group_id
                );
                const groupQuestions = db.questions.filter(
                  (q) => q.question_group_id === block.question_group_id
                );

                return (
                  <div
                    key={block.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3 text-xs"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-center">
                      <select
                        value={block.question_group_id}
                        onChange={(e) => {
                          const next = [...formState.question_blocks];
                          next[idx] = {
                            ...block,
                            question_group_id: e.target.value,
                            selected_question_ids: [],
                          };
                          setFormState({ ...formState, question_blocks: next });
                        }}
                        className="sm:col-span-4 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                      >
                        {db.question_groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.is_leveled ? 'Berlevel' : 'Non-Level'})
                          </option>
                        ))}
                      </select>

                      <select
                        value={block.position_id}
                        onChange={(e) => {
                          const next = [...formState.question_blocks];
                          next[idx] = { ...block, position_id: e.target.value };
                          setFormState({ ...formState, question_blocks: next });
                        }}
                        className="sm:col-span-3 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                      >
                        {db.positions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {formatPositionLabel(p)}
                          </option>
                        ))}
                      </select>

                      <div className="sm:col-span-2 flex items-center gap-1">
                        <span className="text-slate-500">Jml:</span>
                        <input
                          type="number"
                          min={1}
                          value={block.question_count}
                          onChange={(e) => {
                            const next = [...formState.question_blocks];
                            next[idx] = {
                              ...block,
                              question_count: Number(e.target.value),
                            };
                            setFormState({ ...formState, question_blocks: next });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono"
                        />
                      </div>

                      <label className="sm:col-span-2 flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={block.is_random}
                          onChange={(e) => {
                            const next = [...formState.question_blocks];
                            next[idx] = { ...block, is_random: e.target.checked };
                            setFormState({ ...formState, question_blocks: next });
                          }}
                          className="accent-orange-600"
                        />
                        Random
                      </label>

                      {formState.question_blocks.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'block',
                              id: block.id,
                              label: `Blok Soal: ${qg?.name || block.question_group_id}`,
                            })
                          }
                          className="sm:col-span-1 text-red-500 hover:text-red-700 justify-self-end cursor-pointer"
                          title="Hapus blok soal"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {block.is_random && qg?.is_leveled && (
                      <div className="grid grid-cols-3 gap-2 rounded bg-white p-2.5 border border-slate-200">
                        <div>
                          <label className="block text-[11px] text-slate-500">
                            Mudah
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={block.easy_count}
                            onChange={(e) => {
                              const next = [...formState.question_blocks];
                              next[idx] = {
                                ...block,
                                easy_count: Number(e.target.value),
                              };
                              setFormState({ ...formState, question_blocks: next });
                            }}
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500">
                            Sedang
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={block.medium_count}
                            onChange={(e) => {
                              const next = [...formState.question_blocks];
                              next[idx] = {
                                ...block,
                                medium_count: Number(e.target.value),
                              };
                              setFormState({ ...formState, question_blocks: next });
                            }}
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500">
                            Susah
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={block.hard_count}
                            onChange={(e) => {
                              const next = [...formState.question_blocks];
                              next[idx] = {
                                ...block,
                                hard_count: Number(e.target.value),
                              };
                              setFormState({ ...formState, question_blocks: next });
                            }}
                            className="w-full rounded border border-slate-200 px-2 py-1 font-mono"
                          />
                        </div>
                      </div>
                    )}

                    {!block.is_random && (
                      <div className="rounded bg-white p-2.5 border border-slate-200 space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-600">
                          Pilih Manual ({block.selected_question_ids.length}/
                          {block.question_count} butir):
                        </p>
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {groupQuestions.map((q) => {
                            const selected = block.selected_question_ids.includes(q.id);
                            return (
                              <label
                                key={q.id}
                                className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={(e) => {
                                    const next = [...formState.question_blocks];
                                    next[idx] = {
                                      ...block,
                                      selected_question_ids: e.target.checked
                                        ? [...block.selected_question_ids, q.id]
                                        : block.selected_question_ids.filter(
                                            (id) => id !== q.id
                                          ),
                                    };
                                    setFormState({
                                      ...formState,
                                      question_blocks: next,
                                    });
                                  }}
                                  className="accent-orange-600"
                                />
                                <span>
                                  {stripHtmlToPlainText(q.title)} ({q.type})
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Card 3: Aturan Penilai (untuk Penilai Random sesuai Komposisi) */}
            {formState.scheduling_mode === 'Penilai Random sesuai Komposisi' && (
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    3. Aturan Komposisi Penilai
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState({
                        ...formState,
                        assessor_rules: [
                          ...formState.assessor_rules,
                          {
                            id: newUuid(),
                            assessor_employment_status:
                              getEmploymentStatusOptions(db)[0] || '',
                            assessor_store_id: 'ALL',
                            assessor_position_id: 'ALL',
                            target_position_ids: db.positions[0]?.id ? [db.positions[0].id] : [],
                          },
                        ],
                      })
                    }
                    className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    + Tambah Aturan Penilai
                  </button>
                </div>

                {formState.assessor_rules.map((rule, idx) => (
                  <div
                    key={rule.id}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-12 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs items-center"
                  >
                    <select
                      value={rule.assessor_employment_status}
                      onChange={(e) => {
                        const next = [...formState.assessor_rules];
                        next[idx] = {
                          ...rule,
                          assessor_employment_status: e.target.value as EmploymentStatus,
                        };
                        setFormState({ ...formState, assessor_rules: next });
                      }}
                      className="sm:col-span-3 rounded border border-slate-200 bg-white px-2 py-1.5"
                    >
                      {getEmploymentStatusOptions(db).length === 0 &&
                      !rule.assessor_employment_status ? (
                        <option value="">-- Belum ada Status Karyawan --</option>
                      ) : (
                        Array.from(
                          new Set([
                            ...getEmploymentStatusOptions(db),
                            ...(rule.assessor_employment_status
                              ? [rule.assessor_employment_status]
                              : []),
                          ])
                        ).map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))
                      )}
                    </select>

                    <select
                      value={rule.assessor_store_id}
                      onChange={(e) => {
                        const next = [...formState.assessor_rules];
                        next[idx] = { ...rule, assessor_store_id: e.target.value };
                        setFormState({ ...formState, assessor_rules: next });
                      }}
                      className="sm:col-span-4 rounded border border-slate-200 bg-white px-2 py-1.5"
                    >
                      <option value="ALL">Semua Toko</option>
                      {db.stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatStoreLabel(s)}
                        </option>
                      ))}
                    </select>

                    <select
                      value={rule.assessor_position_id}
                      onChange={(e) => {
                        const next = [...formState.assessor_rules];
                        next[idx] = { ...rule, assessor_position_id: e.target.value };
                        setFormState({ ...formState, assessor_rules: next });
                      }}
                      className="sm:col-span-4 rounded border border-slate-200 bg-white px-2 py-1.5"
                    >
                      <option value="ALL">Semua Jabatan</option>
                      {db.positions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatPositionLabel(p)}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          kind: 'rule',
                          id: rule.id,
                          label: `Aturan Penilai (${rule.assessor_employment_status || 'Baru'})`,
                        })
                      }
                      className="sm:col-span-1 text-red-500 hover:text-red-700 justify-self-end cursor-pointer"
                      title="Hapus aturan penilai"
                    >
                      <Trash2 className="h-4 w-4" />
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
                Simpan Penilaian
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
          deleteTarget?.kind === 'assessment'
            ? 'Hapus Master Penilaian?'
            : deleteTarget?.kind === 'stage'
              ? 'Hapus Tahap Penilaian?'
              : deleteTarget?.kind === 'block'
                ? 'Hapus Blok Soal?'
                : 'Hapus Aturan Penilai?'
        }
        itemName={
          deleteTarget
            ? deleteTarget.kind === 'assessment'
              ? `${deleteTarget.item.name} (${deleteTarget.item.initial})`
              : deleteTarget.label
            : undefined
        }
        description={
          deleteTarget?.kind === 'assessment'
            ? 'Instrumen penilaian yang dihapus tidak dapat dipulihkan lagi dari Master Penilaian.'
            : 'Item ini akan dihapus dari draf formulir instrumen penilaian.'
        }
      />
    </div>
  );
};
