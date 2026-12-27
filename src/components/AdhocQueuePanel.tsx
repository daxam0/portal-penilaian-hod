import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Search, SkipForward } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import {
  addDaysToIsoDate,
  buildAdhocSchedulesAndAssignments,
  getTodayIsoDate,
  type AdhocQueueItem,
} from '../utils/adhocTriggerEngine';
import { Card, EmptyState, Modal } from './UIPrimitives';
import { SearchableSelect } from './SearchableSelect';
import {
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
} from './TableActions';

interface AdhocQueuePanelProps {
  items: AdhocQueueItem[];
}

export const AdhocQueuePanel: React.FC<AdhocQueuePanelProps> = ({ items }) => {
  const { currentUser, mutateDb } = useApp();
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [gaFilter, setGaFilter] = useState('ALL');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const [publishTargets, setPublishTargets] = useState<AdhocQueueItem[] | null>(
    null
  );
  const [startDate, setStartDate] = useState(getTodayIsoDate);
  const [endDate, setEndDate] = useState(() =>
    addDaysToIsoDate(getTodayIsoDate(), 14)
  );

  const [dismissTarget, setDismissTarget] = useState<AdhocQueueItem | null>(null);
  const [dismissReason, setDismissReason] = useState('');

  const gaOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      map.set(item.groupAssessment.id, item.groupAssessment.name);
    }
    return [
      { value: 'ALL', label: 'Semua Grup Asesmen' },
      ...Array.from(map.entries()).map(([id, name]) => ({
        value: id,
        label: name,
      })),
    ];
  }, [items]);

  const { sort, toggleSort } = useColumnSort<
    'employee' | 'group_period' | 'trigger' | 'components'
  >();

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = items.filter((item) => {
      if (gaFilter !== 'ALL' && item.groupAssessment.id !== gaFilter) return false;
      if (!q) return true;
      const hay = [
        item.employee.name,
        item.employee.nip,
        item.storeName,
        item.effectivePositionLabel,
        item.groupAssessment.name,
        item.periodLabel,
        item.matchedRule.label,
        ...item.triggerSourceNames,
        ...item.targets.map((t) => t.assessmentGroupName),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    return sortRowsByState(matched, sort, {
      employee: (item) => item.employee.name,
      group_period: (item) => `${item.groupAssessment.name} ${item.periodLabel}`,
      trigger: (item) => item.triggerCount,
      components: (item) => item.targets.length,
    });
  }, [items, search, gaFilter, sort]);

  const visibleSelectedKeys = useMemo(() => {
    const allowed = new Set(filteredItems.map((i) => i.key));
    return selectedKeys.filter((k) => allowed.has(k));
  }, [filteredItems, selectedKeys]);

  const allVisibleSelected =
    filteredItems.length > 0 &&
    visibleSelectedKeys.length === filteredItems.length;

  const toggleAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(filteredItems.map((i) => i.key));
    }
  };

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const openPublishModal = (targets: AdhocQueueItem[]) => {
    const today = getTodayIsoDate();
    const maxDueDays = Math.max(
      14,
      ...targets.map((t) => t.defaultDueDays || 14)
    );
    setStartDate(today);
    setEndDate(addDaysToIsoDate(today, maxDueDays));
    setPublishTargets(targets);
  };

  const handleConfirmPublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!publishTargets || !currentUser) return;
    if (!startDate || !endDate || endDate < startDate) {
      showToast(
        'Tanggal Tidak Valid',
        'Tenggat waktu tidak boleh lebih awal dari tanggal mulai.',
        'error'
      );
      return;
    }

    const {
      newSchedules,
      newAssignments,
      publishedComponents,
      skippedComponents,
    } = buildAdhocSchedulesAndAssignments(
      publishTargets,
      startDate,
      endDate,
      currentUser
    );

    if (newSchedules.length === 0) {
      showToast(
        'Tidak Ada Jadwal Siap Terbit',
        'Seluruh komponen yang dipilih masih memiliki kendala instrumen atau penilai. Periksa catatan pada pratinjau.',
        'warning'
      );
      return;
    }

    mutateDb((prev) => ({
      ...prev,
      scheduled_assessments: [...newSchedules, ...prev.scheduled_assessments],
      assessment_assignments: [...newAssignments, ...prev.assessment_assignments],
    }));

    const publishedKeys = new Set(publishTargets.map((t) => t.key));
    setSelectedKeys((prev) => prev.filter((k) => !publishedKeys.has(k)));
    setPublishTargets(null);

    showToast(
      'Penilaian Ad-Hoc Diterbitkan',
      skippedComponents > 0
        ? `${publishedComponents} komponen diterbitkan (${newAssignments.length} tugas penilai) · ${skippedComponents} dilewati karena kendala instrumen/penilai.`
        : `${publishedComponents} komponen diterbitkan (${newAssignments.length} tugas penilai) untuk periode terkait.`
    );
  };

  const handleConfirmDismiss = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dismissTarget || !currentUser) return;

    const record = {
      key: dismissTarget.key,
      dismissed_at: new Date().toISOString(),
      dismissed_by_nip: currentUser.nip,
      reason: dismissReason.trim() || undefined,
    };

    mutateDb((prev) => ({
      ...prev,
      group_assessments: prev.group_assessments.map((ga) => {
        if (ga.id !== dismissTarget.groupAssessment.id) return ga;
        const existing = ga.dismissed_adhoc_keys || [];
        if (existing.some((r) => r.key === record.key)) return ga;
        return {
          ...ga,
          dismissed_adhoc_keys: [...existing, record],
        };
      }),
    }));

    setSelectedKeys((prev) => prev.filter((k) => k !== dismissTarget.key));
    setDismissTarget(null);
    setDismissReason('');
    showToast(
      'Rekomendasi Dilewati',
      'Kandidat Ad-Hoc ini tidak akan muncul kembali pada periode tersebut.',
      'info'
    );
  };

  const publishSummary = useMemo(() => {
    if (!publishTargets) return { ready: 0, blocked: 0, totalAssignments: 0 };
    let ready = 0;
    let blocked = 0;
    let totalAssignments = 0;
    for (const item of publishTargets) {
      for (const target of item.targets) {
        if (target.blockerReason) {
          blocked += 1;
        } else {
          ready += 1;
          totalAssignments += target.assessors.length;
        }
      }
    }
    return { ready, blocked, totalAssignments };
  }, [publishTargets]);

  if (items.length === 0) {
    return (
      <Card className="p-6">
        <EmptyState
          icon={<CheckCircle2 className="h-6 w-6" />}
          title="Tidak Ada Antrean Ad-Hoc"
          description="Belum ada karyawan yang memenuhi aturan Trigger bertingkat dengan komponen triwulan yang belum dinilai. Periode yang seluruh komponennya sudah lengkap otomatis tidak memerlukan Ad-Hoc."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari karyawan, NIP, periode..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 pl-9 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
              />
            </div>
            {gaOptions.length > 2 && (
              <div className="w-full sm:w-56">
                <SearchableSelect
                  ariaLabel="Filter Grup Asesmen"
                  value={gaFilter}
                  onChange={setGaFilter}
                  options={gaOptions}
                  searchable={false}
                  compact={true}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
              {filteredItems.length} kandidat
            </span>
            <button
              type="button"
              disabled={visibleSelectedKeys.length === 0}
              onClick={() => {
                const chosen = filteredItems.filter((i) =>
                  visibleSelectedKeys.includes(i.key)
                );
                openPublishModal(chosen);
              }}
              className="inline-flex items-center justify-center rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              Terbitkan Terpilih ({visibleSelectedKeys.length})
            </button>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleAllVisible}
                    aria-label="Pilih semua kandidat"
                    className="accent-orange-600 cursor-pointer"
                  />
                </th>
                <SortableTh
                  label="Karyawan"
                  sortKey="employee"
                  sort={sort}
                  onToggle={toggleSort}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Grup & Periode"
                  sortKey="group_period"
                  sort={sort}
                  onToggle={toggleSort}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Alasan Trigger"
                  sortKey="trigger"
                  sort={sort}
                  onToggle={toggleSort}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Komponen Sasaran"
                  sortKey="components"
                  sort={sort}
                  onToggle={toggleSort}
                  className="px-4 py-3"
                />
                <th className="w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Tidak ada kandidat yang cocok dengan filter pencarian.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const checked = visibleSelectedKeys.includes(item.key);
                  return (
                    <tr
                      key={item.key}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="px-4 py-3 align-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleKey(item.key)}
                          aria-label={`Pilih ${item.employee.name}`}
                          className="accent-orange-600 cursor-pointer mt-0.5"
                        />
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.employee.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.employee.nip} · {item.storeName} ·{' '}
                          {item.effectivePositionLabel}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <p className="font-medium text-slate-900 dark:text-slate-100">
                          {item.groupAssessment.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.periodLabel} · {item.coveredComponentCount}/
                          {item.totalComponentCount} terisi
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-red-600 dark:text-red-400 tabular-nums">
                          {item.triggerSourceNames.join(', ')} ·{' '}
                          {item.triggerCount}x di bawah standar
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Skor pemicu {item.triggerPeriodScore} ·{' '}
                          {item.matchedRule.label}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <ul className="space-y-1">
                          {item.targets.map((t) => (
                            <li key={t.component.id} className="text-[11px]">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {t.assessmentGroupName}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {' '}
                                ({t.component.base_weight}%)
                              </span>
                              {t.blockerReason ? (
                                <p className="text-amber-700 dark:text-amber-400 inline-flex items-start gap-1 mt-0.5">
                                  <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                                  <span>{t.blockerReason}</span>
                                </p>
                              ) : (
                                <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                                  {t.instrument?.name} ·{' '}
                                  {t.assignedQuestionIds.length} soal ·{' '}
                                  {t.assessors.length} penilai
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end">
                          <RowActionMenu
                            ariaLabel={`Aksi untuk ${item.employee.name}`}
                            menuWidth={196}
                            items={[
                              {
                                key: 'publish',
                                label: 'Tinjau & Terbitkan',
                                icon: <Eye className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                onClick: () => openPublishModal([item]),
                              },
                              {
                                key: 'dismiss',
                                label: 'Lewati',
                                icon: <SkipForward className="h-3.5 w-3.5" />,
                                dividerBefore: true,
                                onClick: () => {
                                  setDismissTarget(item);
                                  setDismissReason('');
                                },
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

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {filteredItems.map((item) => {
            const checked = visibleSelectedKeys.includes(item.key);
            return (
              <div key={item.key} className="p-4 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleKey(item.key)}
                    aria-label={`Pilih ${item.employee.name}`}
                    className="accent-orange-600 cursor-pointer mt-1"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.employee.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.employee.nip} · {item.storeName} · {item.periodLabel}
                    </p>
                  </div>
                  <RowActionMenu
                    ariaLabel={`Aksi untuk ${item.employee.name}`}
                    menuWidth={196}
                    items={[
                      {
                        key: 'publish',
                        label: 'Tinjau & Terbitkan',
                        icon: <Eye className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                        onClick: () => openPublishModal([item]),
                      },
                      {
                        key: 'dismiss',
                        label: 'Lewati',
                        icon: <SkipForward className="h-3.5 w-3.5" />,
                        dividerBefore: true,
                        onClick: () => {
                          setDismissTarget(item);
                          setDismissReason('');
                        },
                      },
                    ]}
                  />
                </div>
                <p className="text-xs font-semibold text-red-600 dark:text-red-400 tabular-nums">
                  {item.triggerSourceNames.join(', ')} · {item.triggerCount}x di
                  bawah standar (skor {item.triggerPeriodScore})
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {item.groupAssessment.name} · {item.coveredComponentCount}/
                  {item.totalComponentCount} komponen terisi ·{' '}
                  {item.matchedRule.label}
                </p>
                <ul className="space-y-1 text-[11px]">
                  {item.targets.map((t) => (
                    <li
                      key={t.component.id}
                      className="text-slate-700 dark:text-slate-300"
                    >
                      <span className="font-medium">{t.assessmentGroupName}</span>{' '}
                      ({t.component.base_weight}%)
                      {t.blockerReason ? (
                        <span className="block text-amber-700 dark:text-amber-400">
                          {t.blockerReason}
                        </span>
                      ) : (
                        <span className="block text-slate-500 dark:text-slate-400 tabular-nums">
                          {t.instrument?.name} · {t.assignedQuestionIds.length}{' '}
                          soal · {t.assessors.length} penilai
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Modal Tinjau & Terbitkan */}
      <Modal
        open={Boolean(publishTargets)}
        onClose={() => setPublishTargets(null)}
        title="Konfirmasi Penerbitan Penilaian Ad-Hoc"
        subtitle={
          publishTargets
            ? `${publishTargets.length} karyawan · ${publishSummary.ready} komponen siap terbit (${publishSummary.totalAssignments} tugas penilai)`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {publishTargets && (
          <form onSubmit={handleConfirmPublish} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tanggal Mulai
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tenggat Waktu (Default +14 Hari)
                </label>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs tabular-nums"
                />
              </div>
            </div>

            {publishSummary.blocked > 0 && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-300">
                {publishSummary.blocked} komponen memiliki kendala instrumen atau
                kandidat penilai dan akan otomatis dilewati saat penerbitan.
              </div>
            )}

            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {publishTargets.map((item) => (
                <div key={item.key} className="p-3 space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.employee.name} · {item.employee.nip}
                    </p>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.groupAssessment.name} · {item.periodLabel}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {item.targets.map((t) => (
                      <div
                        key={t.component.id}
                        className="text-[11px] pl-3 border-b border-slate-100/80 dark:border-slate-800/80 last:border-b-0 pb-1.5 last:pb-0"
                      >
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {t.assessmentGroupName} ({t.component.base_weight}%)
                          {t.instrument ? ` · ${t.instrument.name}` : ''}
                        </p>
                        {t.blockerReason ? (
                          <p className="text-amber-700 dark:text-amber-400">
                            {t.blockerReason}
                          </p>
                        ) : (
                          <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {t.schedulingMode} · {t.assignedQuestionIds.length}{' '}
                            pertanyaan · Penilai:{' '}
                            {t.assessors.map((a) => a.name).join(', ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPublishTargets(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={publishSummary.ready === 0}
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Terbitkan Jadwal Ad-Hoc
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Lewati */}
      <Modal
        open={Boolean(dismissTarget)}
        onClose={() => setDismissTarget(null)}
        title="Lewati Rekomendasi Ad-Hoc?"
        subtitle={
          dismissTarget
            ? `${dismissTarget.employee.name} · ${dismissTarget.groupAssessment.name} · ${dismissTarget.periodLabel}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {dismissTarget && (
          <form onSubmit={handleConfirmDismiss} className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Rekomendasi ini tidak akan dimunculkan kembali untuk karyawan dan
              periode triwulan yang sama. Data keputusan disimpan pada
              konfigurasi Grup Asesmen.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Alasan (Opsional)
              </label>
              <input
                type="text"
                value={dismissReason}
                onChange={(e) => setDismissReason(e.target.value)}
                placeholder="Misal: Sudah ditangani evaluasi khusus..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDismissTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 cursor-pointer"
              >
                Simpan &amp; Lewati
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
