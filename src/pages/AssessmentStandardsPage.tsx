import React, { useCallback, useMemo, useState } from 'react';
import { Award, Edit2, Plus, Trash2 } from 'lucide-react';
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

export const AssessmentStandardsPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<AssessmentStandard | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'standard' | 'interval';
    id: string;
    label: string;
  } | null>(null);

  const canEdit = currentUser?.role === 'SuperAdmin';

  const filterFields = useMemo<TableFilterField[]>(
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

  const filterFn = useCallback(
    (std: AssessmentStandard, searchLower: string, filters: Record<string, string>) => {
      if (
        filters.assessment_group_id &&
        std.assessment_group_id !== filters.assessment_group_id
      )
        return false;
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

  const table = useTableState(db.assessment_standards, { filterFn });

  const openCreate = () => {
    setEditingId(null);
    setFormState({
      id: newUuid(),
      assessment_group_id: db.assessment_groups[0]?.id || '',
      position_id: db.positions[0]?.id || '',
      year: 2026,
      mode: 'Batas Aman',
      passing_score: 75,
      intervals: [
        { id: newUuid(), min_score: 0, max_score: 69.99, label: 'Perlu Pembinaan', is_passing: false },
        { id: newUuid(), min_score: 70, max_score: 100, label: 'Memenuhi Standar', is_passing: true },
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
      return;
    }
    mutateDb((prev) => ({
      ...prev,
      assessment_standards: prev.assessment_standards.filter((s) => s.id !== deleteTarget.id),
    }));
    showToast('Dihapus', `Standar penilaian "${deleteTarget.label}" telah dihapus.`, 'info');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Standar Penilaian"
        subtitle="Tetapkan passing grade tunggal (Batas Aman) atau Matriks Interval predikat per Kelompok Penilaian, Posisi, dan Tahun."
        actions={
          canEdit && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Standar
            </button>
          )
        }
      />

      {db.assessment_standards.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title="Belum Ada Standar Penilaian"
          description="Tambahkan standar kelulusan agar hasil penilaian dapat diklasifikasikan otomatis."
          actionLabel={canEdit ? 'Tambah Standar' : undefined}
          onAction={canEdit ? openCreate : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Cari kelompok, posisi, tahun, ketentuan..."
            filterFields={filterFields}
            appliedFilters={table.appliedFilters}
            onApplyFilters={table.setAppliedFilters}
            onResetFilters={table.resetFilters}
          />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Kelompok Penilaian</th>
                  <th className="px-4 py-3 font-semibold">Posisi</th>
                  <th className="px-4 py-3 font-semibold text-center">Tahun</th>
                  <th className="px-4 py-3 font-semibold">Mode Standar</th>
                  <th className="px-4 py-3 font-semibold">Detail Ketentuan</th>
                  {canEdit && (
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={canEdit ? 6 : 5} onReset={table.resetAll} />
                ) : (
                  table.paginatedItems.map((std) => {
                    const ag = db.assessment_groups.find(
                      (g) => g.id === std.assessment_group_id
                    );
                    const pos = db.positions.find((p) => p.id === std.position_id);
                    return (
                      <tr key={std.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {ag?.name || std.assessment_group_id}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {pos ? formatPositionLabel(pos) : std.position_id}
                        </td>
                        <td className="px-4 py-3 text-center font-mono tabular-nums">
                          {std.year}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{std.mode}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {std.mode === 'Batas Aman'
                            ? `Nilai Batas Aman >= ${std.passing_score}`
                            : std.intervals
                                .map(
                                  (i) =>
                                    `${i.min_score}–${i.max_score}: ${i.label}`
                                )
                                .join(' · ')}
                        </td>
                        {canEdit && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEdit(std)}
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
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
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
        title={deleteTarget?.type === 'interval' ? 'Hapus Interval Skor' : 'Hapus Standar Penilaian'}
        itemName={deleteTarget?.label}
      />
    </div>
  );
};
