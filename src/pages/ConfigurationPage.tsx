import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Edit2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import {
  formatAreaLabel,
  formatPositionLabel,
  formatStoreLabel,
} from '../utils/formatters';
import type {
  Area,
  AssessmentGroup,
  EmploymentStatusConfig,
  Position,
  PresenceRubric,
  PresenceScoreScale,
  Store,
} from '../types';
import { getRubricScale, normalizePresenceScore } from '../utils/scoringEngine';
import { softDeleteMainEntity } from '../utils/trashVault';
import { SUPABASE_SQL_SCHEMA } from '../data/supabaseSchema';
import {
  Card,
  ConfirmDeleteModal,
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

import type { ConfigTab } from '../utils/routes';

export const ConfigurationPage: React.FC = () => {
  const {
    db,
    currentUser,
    mutateDb,
    connectionMode,
    missingTables,
    tableErrors,
    refreshFromSupabase,
    activeConfigTab: activeTab,
    setActiveConfigTab: setActiveTab,
  } = useApp();
  const { showToast } = useToast();

  const [copiedSql, setCopiedSql] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'area' | 'store' | 'position' | 'employment_status' | 'presence_rubric';
    id: string;
    label: string;
  } | null>(null);

  // Simple CRUD Modal State for Area / Store / Position / Rubric
  const [simpleModalOpen, setSimpleModalOpen] = useState(false);
  const [simpleEditingId, setSimpleEditingId] = useState<string | null>(null);
  const [fieldCode, setFieldCode] = useState('');
  const [fieldName, setFieldName] = useState('');
  const [fieldAreaId, setFieldAreaId] = useState('');
  const [fieldDesc, setFieldDesc] = useState('');
  const simpleTopInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (simpleModalOpen) {
      const timer = window.setTimeout(() => {
        simpleTopInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [simpleModalOpen, activeTab]);

  // Presence Rubric Modal
  const [rubricOpen, setRubricOpen] = useState(false);
  const [editingRubricId, setEditingRubricId] = useState<string | null>(null);
  const [rubricState, setRubricState] = useState<PresenceRubric>({
    id: '',
    name: '',
    max_late_count: 0,
    max_unexcused_absence: 0,
    month_range_label: '3 Bulan (Triwulan)',
    score: 100,
    score_scale: '0-100',
    notes: '',
  });

  // --- AREA / STORE / POSITION HANDLERS ---
  const openSimpleCreate = () => {
    setSimpleEditingId(null);
    setFieldCode('');
    setFieldName('');
    setFieldAreaId(db.areas[0]?.id || '');
    setFieldDesc('');
    setSimpleModalOpen(true);
  };

  const openSimpleEdit = (
    id: string,
    name: string,
    desc: string,
    areaId?: string,
    code?: string
  ) => {
    setSimpleEditingId(id);
    if (
      (activeTab === 'areas' || activeTab === 'stores' || activeTab === 'positions') &&
      !code &&
      name.includes(' - ')
    ) {
      const [prefix, ...rest] = name.split(' - ');
      setFieldCode(prefix.trim());
      setFieldName(rest.join(' - ').trim());
    } else {
      setFieldCode(code || '');
      setFieldName(name);
    }
    setFieldDesc(desc);
    setFieldAreaId(areaId || db.areas[0]?.id || '');
    setSimpleModalOpen(true);
  };

  const handleSaveSimple = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fieldName.trim()) return;
    if (
      (activeTab === 'areas' || activeTab === 'stores' || activeTab === 'positions') &&
      !fieldCode.trim()
    ) {
      return;
    }

    if (activeTab === 'areas') {
      mutateDb((prev) => ({
        ...prev,
        areas: simpleEditingId
          ? prev.areas.map((a) =>
              a.id === simpleEditingId
                ? {
                    ...a,
                    code: fieldCode.trim(),
                    name: fieldName.trim(),
                    description: fieldDesc.trim(),
                  }
                : a
            )
          : [
              ...prev.areas,
              {
                id: newUuid(),
                code: fieldCode.trim(),
                name: fieldName.trim(),
                description: fieldDesc.trim(),
              },
            ],
      }));
    } else if (activeTab === 'stores') {
      mutateDb((prev) => ({
        ...prev,
        stores: simpleEditingId
          ? prev.stores.map((s) =>
              s.id === simpleEditingId
                ? {
                    ...s,
                    code: fieldCode.trim(),
                    name: fieldName.trim(),
                    area_id: fieldAreaId,
                    description: fieldDesc.trim(),
                  }
                : s
            )
          : [
              ...prev.stores,
              {
                id: newUuid(),
                code: fieldCode.trim(),
                name: fieldName.trim(),
                area_id: fieldAreaId,
                description: fieldDesc.trim(),
              },
            ],
      }));
    } else if (activeTab === 'positions') {
      mutateDb((prev) => ({
        ...prev,
        positions: simpleEditingId
          ? prev.positions.map((p) =>
              p.id === simpleEditingId
                ? {
                    ...p,
                    code: fieldCode.trim(),
                    name: fieldName.trim(),
                    description: fieldDesc.trim(),
                  }
                : p
            )
          : [
              ...prev.positions,
              {
                id: newUuid(),
                code: fieldCode.trim(),
                name: fieldName.trim(),
                description: fieldDesc.trim(),
              },
            ],
      }));
    } else if (activeTab === 'employment-statuses') {
      const normalizedNewName = fieldName.trim().toLowerCase();
      const duplicate = db.employment_statuses.some(
        (es) => es.id !== simpleEditingId && es.name.trim().toLowerCase() === normalizedNewName
      );
      if (duplicate) {
        showToast(
          'Nama Status Sudah Ada',
          `Status Karyawan "${fieldName.trim()}" sudah terdaftar.`,
          'error'
        );
        return;
      }
      mutateDb((prev) => ({
        ...prev,
        employment_statuses: simpleEditingId
          ? prev.employment_statuses.map((es) =>
              es.id === simpleEditingId
                ? { ...es, name: fieldName.trim(), description: fieldDesc.trim() }
                : es
            )
          : [
              ...prev.employment_statuses,
              {
                id: newUuid(),
                name: fieldName.trim(),
                description: fieldDesc.trim(),
              },
            ],
      }));
    }

    setSimpleModalOpen(false);
    showToast('Data Disimpan', 'Perubahan konfigurasi master berhasil disimpan.');
  };

  // --- TABLE SEARCH / FILTER / PAGINATION HOOKS ---
  const areaFilterFn = useCallback((a: Area, searchLower: string) => {
    if (!searchLower) return true;
    return (
      formatAreaLabel(a).toLowerCase().includes(searchLower) ||
      (a.description || '').toLowerCase().includes(searchLower)
    );
  }, []);
  const areasTable = useTableState(db.areas, { filterFn: areaFilterFn });

  const storeFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'area_id',
        label: 'Area',
        options: db.areas.map((a) => ({ value: a.id, label: formatAreaLabel(a) })),
      },
    ],
    [db.areas]
  );
  const storeFilterFn = useCallback(
    (s: Store, searchLower: string, filters: Record<string, string>) => {
      if (filters.area_id && s.area_id !== filters.area_id) return false;
      if (!searchLower) return true;
      const areaObj = db.areas.find((a) => a.id === s.area_id);
      const areaText = areaObj ? formatAreaLabel(areaObj) : s.area_id;
      return (
        formatStoreLabel(s).toLowerCase().includes(searchLower) ||
        areaText.toLowerCase().includes(searchLower) ||
        (s.description || '').toLowerCase().includes(searchLower)
      );
    },
    [db.areas]
  );
  const storesTable = useTableState(db.stores, { filterFn: storeFilterFn });

  const positionFilterFn = useCallback((pos: Position, searchLower: string) => {
    if (!searchLower) return true;
    return (
      formatPositionLabel(pos).toLowerCase().includes(searchLower) ||
      (pos.description || '').toLowerCase().includes(searchLower)
    );
  }, []);
  const positionsTable = useTableState(db.positions, { filterFn: positionFilterFn });

  const empStatusFilterFn = useCallback(
    (es: EmploymentStatusConfig, searchLower: string) => {
      if (!searchLower) return true;
      return (
        es.name.toLowerCase().includes(searchLower) ||
        (es.description || '').toLowerCase().includes(searchLower)
      );
    },
    []
  );
  const empStatusesTable = useTableState(db.employment_statuses, {
    filterFn: empStatusFilterFn,
  });

  const rubricFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'score_scale',
        label: 'Skala Skor',
        options: [
          { value: '0-100', label: 'Skala 0–100' },
          { value: '1-4', label: 'Skala 1–4' },
        ],
      },
    ],
    []
  );
  const rubricFilterFn = useCallback(
    (r: PresenceRubric, searchLower: string, filters: Record<string, string>) => {
      const scale = getRubricScale(r);
      if (filters.score_scale && scale !== filters.score_scale) return false;
      if (!searchLower) return true;
      return (
        r.name.toLowerCase().includes(searchLower) ||
        (r.notes || '').toLowerCase().includes(searchLower) ||
        (r.month_range_label || '').toLowerCase().includes(searchLower) ||
        scale.toLowerCase().includes(searchLower)
      );
    },
    []
  );
  const rubricsTable = useTableState(db.presence_rubrics, { filterFn: rubricFilterFn });

  const accessGroupFilterFn = useCallback(
    (ag: AssessmentGroup, searchLower: string) => {
      if (!searchLower) return true;
      return (
        ag.name.toLowerCase().includes(searchLower) ||
        (ag.notes || '').toLowerCase().includes(searchLower)
      );
    },
    []
  );
  const accessGroupsTable = useTableState(db.assessment_groups, {
    filterFn: accessGroupFilterFn,
  });

  // --- PRESENCE RUBRIC HANDLERS ---
  const openRubricCreate = () => {
    setEditingRubricId(null);
    setRubricState({
      id: newUuid(),
      name: '',
      max_late_count: 0,
      max_unexcused_absence: 0,
      month_range_label: '3 Bulan (Triwulan)',
      score: 100,
      score_scale: '0-100',
      notes: '',
    });
    setRubricOpen(true);
  };

  const handleRubricScaleChange = (nextScale: PresenceScoreScale) => {
    const currentScale = getRubricScale(rubricState);
    if (currentScale === nextScale) return;

    let convertedScore = rubricState.score;
    if (nextScale === '1-4') {
      const ratio = Math.max(0, Math.min(100, Number(rubricState.score) || 0)) / 100;
      convertedScore = Math.max(1, Math.min(4, Number((ratio * 4).toFixed(2))));
    } else {
      const bounded = Math.max(1, Math.min(4, Number(rubricState.score) || 4));
      convertedScore = Math.max(0, Math.min(100, Number(((bounded / 4) * 100).toFixed(2))));
    }

    setRubricState({
      ...rubricState,
      score_scale: nextScale,
      score: convertedScore,
    });
  };

  const handleSaveRubric = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rubricState.name.trim()) return;
    const scale = getRubricScale(rubricState);
    const numericScore = Number(rubricState.score);
    if (
      Number.isNaN(numericScore) ||
      (scale === '1-4' && (numericScore < 1 || numericScore > 4)) ||
      (scale === '0-100' && (numericScore < 0 || numericScore > 100))
    ) {
      showToast(
        'Skor Tidak Valid',
        scale === '1-4'
          ? 'Untuk Skala 1–4, nilai skor harus berada di antara 1 sampai 4.'
          : 'Untuk Skala 0–100, nilai skor harus berada di antara 0 sampai 100.',
        'error'
      );
      return;
    }

    const payload: PresenceRubric = {
      ...rubricState,
      name: rubricState.name.trim(),
      score_scale: scale,
      score: numericScore,
    };

    mutateDb((prev) => ({
      ...prev,
      presence_rubrics: editingRubricId
        ? prev.presence_rubrics.map((r) =>
            r.id === editingRubricId ? payload : r
          )
        : [...prev.presence_rubrics, payload],
    }));
    setRubricOpen(false);
    showToast('Rubrik Presensi Disimpan', `"${payload.name}" berhasil diperbarui.`);
  };

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
      setCopiedSql(true);
      showToast('SQL Disalin', 'Skrip migrasi Supabase SQL siap dijalankan di SQL Editor.');
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      showToast('Gagal Menyalin', 'Salin manual dari kotak SQL di bawah.', 'warning');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Konfigurasi Sistem"
        subtitle="Pengaturan master Area, Toko, Posisi, Status Karyawan, Rubrik Nilai Presensi, Hak Akses Penilai, serta Skema Supabase."
      />

      {/* 6 Sub-Tabs */}
      <div className="flex flex-wrap lg:flex-nowrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 w-full">
        {[
          { id: 'areas', label: 'Area' },
          { id: 'stores', label: 'Toko' },
          { id: 'positions', label: 'Posisi' },
          { id: 'employment-statuses', label: 'Status Karyawan' },
          { id: 'presence-rubrics', label: 'Nilai Presensi' },
          { id: 'assessor-access', label: 'Hak Akses Penilai & Supabase' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as ConfigTab)}
            className={`flex-auto text-center rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === t.id
                ? 'bg-orange-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: AREA */}
      {activeTab === 'areas' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSimpleCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Area
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={<h2 className="text-sm font-bold text-slate-900">Daftar Area</h2>}
              search={areasTable.search}
              onSearchChange={areasTable.setSearch}
              searchPlaceholder="Cari kode, nama area, keterangan..."
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[260px] px-4 py-3 font-semibold">Area</th>
                  <th className="min-w-[200px] w-[33%] px-4 py-3 font-semibold">Keterangan</th>
                  <th className="min-w-[100px] w-24 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {areasTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={3}
                    message={
                      db.areas.length === 0
                        ? 'Belum ada data Area.'
                        : 'Tidak ada Area yang cocok dengan pencarian.'
                    }
                    onReset={db.areas.length > 0 ? areasTable.resetAll : undefined}
                  />
                ) : (
                  areasTable.paginatedItems.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 break-words">
                        {formatAreaLabel(a)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 break-words">
                        {a.description}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              openSimpleEdit(a.id, a.name, a.description, undefined, a.code)
                            }
                            className="rounded-lg border border-slate-200 p-1.5 cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'area',
                                id: a.id,
                                label: formatAreaLabel(a),
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePaginationFooter
            page={areasTable.page}
            pageSize={areasTable.pageSize}
            totalItems={areasTable.totalItems}
            onPageChange={areasTable.setPage}
            onPageSizeChange={areasTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 2: TOKO */}
      {activeTab === 'stores' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSimpleCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Toko
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={<h2 className="text-sm font-bold text-slate-900">Daftar Toko</h2>}
              search={storesTable.search}
              onSearchChange={storesTable.setSearch}
              searchPlaceholder="Cari kode, nama toko, area..."
              filterFields={storeFilterFields}
              appliedFilters={storesTable.appliedFilters}
              onApplyFilters={storesTable.setAppliedFilters}
              onResetFilters={storesTable.resetFilters}
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[230px] px-4 py-3 font-semibold">Toko</th>
                  <th className="min-w-[160px] w-[22%] px-4 py-3 font-semibold">Area</th>
                  <th className="min-w-[190px] w-[28%] px-4 py-3 font-semibold">Keterangan</th>
                  <th className="min-w-[100px] w-24 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {storesTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={4}
                    message={
                      db.stores.length === 0
                        ? 'Belum ada data Toko.'
                        : 'Tidak ada Toko yang cocok dengan pencarian atau filter.'
                    }
                    onReset={db.stores.length > 0 ? storesTable.resetAll : undefined}
                  />
                ) : (
                  storesTable.paginatedItems.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 break-words">
                        {formatStoreLabel(s)}
                      </td>
                      <td className="px-4 py-3 text-slate-700 break-words">
                        {(() => {
                          const area = db.areas.find((a) => a.id === s.area_id);
                          return area ? formatAreaLabel(area) : s.area_id;
                        })()}
                      </td>
                      <td className="px-4 py-3 text-slate-600 break-words">
                        {s.description}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              openSimpleEdit(s.id, s.name, s.description, s.area_id, s.code)
                            }
                            className="rounded-lg border border-slate-200 p-1.5 cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'store',
                                id: s.id,
                                label: formatStoreLabel(s),
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePaginationFooter
            page={storesTable.page}
            pageSize={storesTable.pageSize}
            totalItems={storesTable.totalItems}
            onPageChange={storesTable.setPage}
            onPageSizeChange={storesTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 3: POSISI */}
      {activeTab === 'positions' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSimpleCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Posisi
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <h2 className="text-sm font-bold text-slate-900">Daftar Posisi / Jabatan</h2>
              }
              search={positionsTable.search}
              onSearchChange={positionsTable.setSearch}
              searchPlaceholder="Cari kode, posisi, keterangan..."
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[260px] px-4 py-3 font-semibold">Posisi</th>
                  <th className="min-w-[200px] w-[33%] px-4 py-3 font-semibold">Keterangan</th>
                  <th className="min-w-[100px] w-24 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {positionsTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={3}
                    message={
                      db.positions.length === 0
                        ? 'Belum ada data Posisi.'
                        : 'Tidak ada Posisi yang cocok dengan pencarian.'
                    }
                    onReset={db.positions.length > 0 ? positionsTable.resetAll : undefined}
                  />
                ) : (
                  positionsTable.paginatedItems.map((pos) => (
                    <tr key={pos.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 break-words">
                        {formatPositionLabel(pos)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 break-words">
                        {pos.description}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              openSimpleEdit(
                                pos.id,
                                pos.name,
                                pos.description,
                                undefined,
                                pos.code
                              )
                            }
                            className="rounded-lg border border-slate-200 p-1.5 cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'position',
                                id: pos.id,
                                label: formatPositionLabel(pos),
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePaginationFooter
            page={positionsTable.page}
            pageSize={positionsTable.pageSize}
            totalItems={positionsTable.totalItems}
            onPageChange={positionsTable.setPage}
            onPageSizeChange={positionsTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 3b: STATUS KARYAWAN */}
      {activeTab === 'employment-statuses' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSimpleCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Status
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <h2 className="text-sm font-bold text-slate-900">Daftar Status Karyawan</h2>
              }
              search={empStatusesTable.search}
              onSearchChange={empStatusesTable.setSearch}
              searchPlaceholder="Cari status karyawan atau keterangan..."
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[260px] px-4 py-3 font-semibold">Status Karyawan</th>
                  <th className="min-w-[200px] w-[33%] px-4 py-3 font-semibold">Keterangan</th>
                  <th className="min-w-[100px] w-24 px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.employment_statuses.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                      Belum ada data di tabel <code className="font-mono">employment_statuses</code>. Klik{' '}
                      <strong>Tambah Status</strong> atau jalankan skrip SQL di tab{' '}
                      <strong>Hak Akses Penilai &amp; Supabase</strong>.
                    </td>
                  </tr>
                ) : empStatusesTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow colSpan={3} onReset={empStatusesTable.resetAll} />
                ) : (
                  empStatusesTable.paginatedItems.map((es) => (
                    <tr key={es.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 font-semibold text-slate-900 break-words">
                        {es.name}
                      </td>
                      <td className="px-4 py-3 text-slate-600 break-words">
                        {es.description}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => openSimpleEdit(es.id, es.name, es.description)}
                            className="rounded-lg border border-slate-200 p-1.5 cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'employment_status',
                                id: es.id,
                                label: es.name,
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePaginationFooter
            page={empStatusesTable.page}
            pageSize={empStatusesTable.pageSize}
            totalItems={empStatusesTable.totalItems}
            onPageChange={empStatusesTable.setPage}
            onPageSizeChange={empStatusesTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 4: NILAI PRESENSI */}
      {activeTab === 'presence-rubrics' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openRubricCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Rubrik
            </button>
          </div>
          <Card className="overflow-hidden">
            <TableToolbar
              leftContent={
                <h2 className="text-sm font-bold text-slate-900">
                  Rubrik Skor Nilai Presensi
                </h2>
              }
              search={rubricsTable.search}
              onSearchChange={rubricsTable.setSearch}
              searchPlaceholder="Cari nama rubrik, rentang bulan, catatan..."
              filterFields={rubricFilterFields}
              appliedFilters={rubricsTable.appliedFilters}
              onApplyFilters={rubricsTable.setAppliedFilters}
              onResetFilters={rubricsTable.resetFilters}
            />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="min-w-[230px] px-4 py-3 font-semibold">Nama Rubrik</th>
                  <th className="min-w-[115px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Maks. Terlambat
                  </th>
                  <th className="min-w-[135px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Maks. Tanpa Kabar
                  </th>
                  <th className="min-w-[130px] px-4 py-3 font-semibold">Rentang Bulan</th>
                  <th className="min-w-[80px] px-4 py-3 font-semibold text-center whitespace-nowrap">
                    Skala
                  </th>
                  <th className="min-w-[80px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Skor
                  </th>
                  <th className="min-w-[100px] px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rubricsTable.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={7}
                    message={
                      db.presence_rubrics.length === 0
                        ? 'Belum ada rubrik presensi.'
                        : 'Tidak ada rubrik presensi yang cocok dengan pencarian.'
                    }
                    onReset={db.presence_rubrics.length > 0 ? rubricsTable.resetAll : undefined}
                  />
                ) : (
                  rubricsTable.paginatedItems.map((r) => {
                    const scale = getRubricScale(r);
                    return (
                    <tr key={r.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3 whitespace-normal break-words">
                        <p className="font-semibold text-slate-900">{r.name}</p>
                        <p className="text-[11px] text-slate-500">{r.notes}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {r.max_late_count}x
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {r.max_unexcused_absence}x
                      </td>
                      <td className="px-4 py-3 text-slate-600">{r.month_range_label}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-block rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                          {scale === '1-4' ? '1–4' : '0–100'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <span className="font-bold text-orange-600">{r.score}</span>
                        {scale === '1-4' && (
                          <span className="block text-[10px] text-slate-400">
                            ({normalizePresenceScore(r.score, '1-4')}/100)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRubricId(r.id);
                              setRubricState({
                                ...structuredClone(r),
                                score_scale: getRubricScale(r),
                              });
                              setRubricOpen(true);
                            }}
                            className="rounded-lg border border-slate-200 p-1.5 cursor-pointer"
                          >
                            <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'presence_rubric',
                                id: r.id,
                                label: r.name,
                              })
                            }
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
            page={rubricsTable.page}
            pageSize={rubricsTable.pageSize}
            totalItems={rubricsTable.totalItems}
            onPageChange={rubricsTable.setPage}
            onPageSizeChange={rubricsTable.setPageSize}
          />
          </Card>
        </div>
      )}

      {/* TAB 6: HAK AKSES PENILAI & SUPABASE */}
      {activeTab === 'assessor-access' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="lg:col-span-6 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Hak Akses Penilai per Kelompok Penilaian
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Pengaturan berlaku otomatis untuk seluruh periode di bawah Kelompok Penilaian terkait (misal TW1/TW2/TW3). Jika tidak diizinkan, nama penilai disamarkan menjadi Penilai 1, Penilai 2 (Anonim).
              </p>
            </div>

            {db.assessment_groups.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                Belum ada Kelompok Penilaian. Tambahkan terlebih dahulu di menu Kelompok Penilaian.
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <TableToolbar
                  search={accessGroupsTable.search}
                  onSearchChange={accessGroupsTable.setSearch}
                  searchPlaceholder="Cari kelompok penilaian..."
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="min-w-[200px] px-3.5 py-2.5 font-semibold">
                          Kelompok Penilaian
                        </th>
                        <th className="min-w-[140px] px-3 py-2.5 font-semibold text-center whitespace-nowrap">
                          SuperUser Lihat Penilai
                        </th>
                        <th className="min-w-[130px] px-3 py-2.5 font-semibold text-center whitespace-nowrap">
                          Admin Lihat Penilai
                        </th>
                        <th className="min-w-[130px] px-3 py-2.5 font-semibold text-center whitespace-nowrap">
                          Admin Akses Skor
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {accessGroupsTable.paginatedItems.length === 0 ? (
                        <EmptyTableRow colSpan={4} onReset={accessGroupsTable.resetAll} />
                      ) : (
                        accessGroupsTable.paginatedItems.map((ag) => {
                          const suCanView = (
                            db.assessor_visibility_configs
                              .superuser_allowed_assessor_group_ids || []
                          ).includes(ag.id);
                          const adminCanView = (
                            db.assessor_visibility_configs
                              .admin_allowed_assessor_group_ids || []
                          ).includes(ag.id);
                          const adminCanAccessGroup = (
                            db.assessor_visibility_configs
                              .admin_allowed_assessment_group_ids || []
                          ).includes(ag.id);

                          const toggleGroupId = (
                            field:
                              | 'superuser_allowed_assessor_group_ids'
                              | 'admin_allowed_assessor_group_ids'
                              | 'admin_allowed_assessment_group_ids',
                            enabled: boolean,
                            label: string
                          ) => {
                            mutateDb((prev) => {
                              const currentList =
                                prev.assessor_visibility_configs[field] || [];
                              const nextIds = enabled
                                ? Array.from(new Set([...currentList, ag.id]))
                                : currentList.filter((id) => id !== ag.id);
                              return {
                                ...prev,
                                assessor_visibility_configs: {
                                  ...prev.assessor_visibility_configs,
                                  [field]: nextIds,
                                },
                              };
                            });
                            showToast(
                              'Hak Akses Diperbarui',
                              `${ag.name}: ${label} ${enabled ? 'diizinkan' : 'disamarkan / dibatasi'}.`
                            );
                          };

                          return (
                            <tr key={ag.id} className="hover:bg-slate-50/70">
                              <td className="px-3.5 py-2.5">
                                <p className="font-semibold text-slate-900">{ag.name}</p>
                                {ag.notes && (
                                  <p className="text-[11px] text-slate-500 line-clamp-1">
                                    {ag.notes}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`SuperUser lihat penilai ${ag.name}`}
                                  checked={suCanView}
                                  onChange={(e) =>
                                    toggleGroupId(
                                      'superuser_allowed_assessor_group_ids',
                                      e.target.checked,
                                      'SuperUser lihat penilai'
                                    )
                                  }
                                  className="h-4 w-4 accent-orange-600 cursor-pointer"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Admin lihat penilai ${ag.name}`}
                                  checked={adminCanView}
                                  onChange={(e) =>
                                    toggleGroupId(
                                      'admin_allowed_assessor_group_ids',
                                      e.target.checked,
                                      'Admin lihat penilai'
                                    )
                                  }
                                  className="h-4 w-4 accent-orange-600 cursor-pointer"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Admin akses skor ${ag.name}`}
                                  checked={adminCanAccessGroup}
                                  onChange={(e) =>
                                    toggleGroupId(
                                      'admin_allowed_assessment_group_ids',
                                      e.target.checked,
                                      'Akses skor Admin'
                                    )
                                  }
                                  className="h-4 w-4 accent-orange-600 cursor-pointer"
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter
                  page={accessGroupsTable.page}
                  pageSize={accessGroupsTable.pageSize}
                  totalItems={accessGroupsTable.totalItems}
                  onPageChange={accessGroupsTable.setPage}
                  onPageSizeChange={accessGroupsTable.setPageSize}
                />
              </div>
            )}

            <div className="border-t border-slate-100 pt-4 flex items-center justify-between gap-3">
              <div className="text-xs">
                <p className="font-semibold text-slate-800">Sinkronisasi Database Supabase</p>
                <p className="text-slate-500">
                  Muat ulang seluruh data terbaru langsung dari server Supabase.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await refreshFromSupabase();
                  showToast('Sinkronisasi Selesai', 'Data terbaru berhasil dimuat dari Supabase.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5 text-orange-600" />
                Muat Ulang
              </button>
            </div>
          </Card>

          <Card className="lg:col-span-6 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-orange-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Integrasi Supabase & Skema SQL
                </h2>
              </div>
              <SemanticStatusText
                tone={connectionMode === 'supabase' ? 'success' : 'danger'}
                label={
                  connectionMode === 'supabase'
                    ? 'Terhubung Supabase'
                    : 'Belum Terkonfigurasi'
                }
              />
            </div>

            {missingTables.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 space-y-1">
                <p className="font-bold">Tabel Supabase Belum Dibuat ({missingTables.length} tabel):</p>
                <p className="font-mono text-[11px] break-all">{missingTables.join(', ')}</p>
                <p>
                  Salin skrip SQL di bawah lalu jalankan di <strong>Supabase SQL Editor</strong> agar seluruh data dapat disimpan dan dimuat penuh.
                </p>
              </div>
            )}

            {missingTables.length === 0 && tableErrors.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 space-y-1">
                <p className="font-bold">Catatan Akses Supabase:</p>
                <p className="text-[11px]">{tableErrors[0]}</p>
                <p>Pastikan kebijakan RLS pada skrip SQL di bawah sudah dijalankan di Supabase SQL Editor.</p>
              </div>
            )}

            {missingTables.length === 0 && tableErrors.length === 0 && connectionMode === 'supabase' && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                Seluruh tabel Supabase siap digunakan. Semua perubahan data otomatis tersinkronisasi langsung ke Supabase.
              </div>
            )}

            <p className="text-xs text-slate-600 leading-relaxed">
              Isi variabel lingkungan{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> dan{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> pada Environment Variables
              (termasuk di Vercel) untuk mengaktifkan autentikasi & PostgreSQL Supabase langsung dari browser.
            </p>

            <div className="rounded-lg border border-orange-200 bg-orange-50/70 p-3 text-xs text-slate-700 space-y-1">
              <p className="font-bold text-slate-900">Pengaturan Akun Master (Non-Karyawan):</p>
              <p>
                Buat user di <strong>Supabase Authentication → Users</strong> lalu isi{' '}
                <strong>User Metadata / App Metadata</strong> dengan{' '}
                <code className="font-mono">{`{"role":"SuperAdmin","is_master":true}`}</code> agar dapat masuk sebagai{' '}
                <strong>SuperAdmin</strong> tanpa masuk tabel karyawan.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={copySql}
                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                {copiedSql ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedSql ? 'Skrip SQL Tersalin' : 'Salin Skrip SQL Migrasi'}
              </button>
            </div>

            <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3 text-[11px] font-mono text-slate-100">
              {SUPABASE_SQL_SCHEMA}
            </pre>
          </Card>
        </div>
      )}

      {/* Modal: Area / Toko / Posisi / Status Karyawan */}
      <Modal
        open={simpleModalOpen}
        onClose={() => setSimpleModalOpen(false)}
        title={
          activeTab === 'areas'
            ? 'Konfigurasi Area'
            : activeTab === 'stores'
              ? 'Konfigurasi Toko'
              : activeTab === 'positions'
                ? 'Konfigurasi Posisi'
                : 'Konfigurasi Status Karyawan'
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveSimple} className="space-y-4">
          {(activeTab === 'areas' ||
            activeTab === 'stores' ||
            activeTab === 'positions') && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kode *
              </label>
              <input
                ref={simpleTopInputRef}
                autoFocus
                type="text"
                value={fieldCode}
                onChange={(e) => setFieldCode(e.target.value)}
                placeholder={
                  activeTab === 'areas'
                    ? 'Contoh: PW'
                    : activeTab === 'stores'
                      ? 'Contoh: DPK'
                      : 'Contoh: SA'
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                required
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {activeTab === 'areas'
                ? 'Nama Area *'
                : activeTab === 'stores'
                  ? 'Nama Toko *'
                  : activeTab === 'positions'
                    ? 'Nama Posisi *'
                    : 'Nama Status *'}
            </label>
            <input
              ref={
                activeTab !== 'areas' &&
                activeTab !== 'stores' &&
                activeTab !== 'positions'
                  ? simpleTopInputRef
                  : undefined
              }
              autoFocus={
                activeTab !== 'areas' &&
                activeTab !== 'stores' &&
                activeTab !== 'positions'
              }
              type="text"
              value={fieldName}
              onChange={(e) => setFieldName(e.target.value)}
              placeholder={
                activeTab === 'areas'
                  ? 'Contoh: Pak Wawan'
                  : activeTab === 'stores'
                    ? 'Contoh: Donatello Depok'
                    : activeTab === 'positions'
                      ? 'Contoh: Sales Associate'
                      : 'Contoh: Training'
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
              required
            />
          </div>
          {activeTab === 'stores' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Area
              </label>
              <select
                value={fieldAreaId}
                onChange={(e) => setFieldAreaId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                {db.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatAreaLabel(a)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Keterangan
            </label>
            <textarea
              rows={2}
              value={fieldDesc}
              onChange={(e) => setFieldDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSimpleModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Simpan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Rubrik Presensi */}
      <Modal
        open={rubricOpen}
        onClose={() => setRubricOpen(false)}
        title={editingRubricId ? 'Ubah Rubrik Presensi' : 'Tambah Rubrik Presensi'}
        maxWidthClass="max-w-md"
      >
        {(() => {
          const activeScale = getRubricScale(rubricState);
          return (
            <form onSubmit={handleSaveRubric} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Rubrik *
                </label>
                <input
                  type="text"
                  value={rubricState.name}
                  onChange={(e) =>
                    setRubricState({ ...rubricState, name: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Skala Skor
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRubricScaleChange('0-100')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      activeScale === '0-100'
                        ? 'border-orange-500 bg-orange-50 text-orange-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Skala 0–100
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRubricScaleChange('1-4')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      activeScale === '1-4'
                        ? 'border-orange-500 bg-orange-50 text-orange-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Skala 1–4
                  </button>
                </div>
              </div>

              <div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Maks Terlambat
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={rubricState.max_late_count}
                      onChange={(e) =>
                        setRubricState({
                          ...rubricState,
                          max_late_count: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Maks Alpa
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={rubricState.max_unexcused_absence}
                      onChange={(e) =>
                        setRubricState({
                          ...rubricState,
                          max_unexcused_absence: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {activeScale === '1-4' ? 'Skor (1–4)' : 'Skor (0–100)'}
                    </label>
                    <input
                      type="number"
                      min={activeScale === '1-4' ? 1 : 0}
                      max={activeScale === '1-4' ? 4 : 100}
                      step="0.01"
                      value={rubricState.score}
                      onChange={(e) =>
                        setRubricState({
                          ...rubricState,
                          score: Number(e.target.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
                {activeScale === '1-4' && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Setara{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      {normalizePresenceScore(rubricState.score, '1-4')}/100
                    </span>{' '}
                    pada kalkulasi nilai akhir (80% kuesioner + 20% presensi).
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Rentang Bulan
                </label>
                <input
                  type="text"
                  value={rubricState.month_range_label}
                  onChange={(e) =>
                    setRubricState({
                      ...rubricState,
                      month_range_label: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan
                </label>
                <input
                  type="text"
                  value={rubricState.notes}
                  onChange={(e) =>
                    setRubricState({ ...rubricState, notes: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRubricOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                >
                  Simpan Rubrik
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>
      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          const target = deleteTarget;
          mutateDb((prev) =>
            softDeleteMainEntity(prev, target.type, target.id, currentUser)
          );
          showToast(
            'Dipindahkan ke Data Terhapus',
            `"${target.label}" dipindah ke Data Terhapus (Riwayat Perubahan).`,
            'info'
          );
        }}
        itemName={deleteTarget?.label}
      />
    </div>
  );
};
