import React, { useMemo } from 'react';
import {
  AlertTriangle,
  GitBranch,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type {
  AppDatabaseState,
  Assessment,
  Employee,
  FollowUpAssessorScope,
} from '../types';
import { formatStoreLabel } from '../utils/formatters';
import {
  getEmployeeEffectiveAssessmentStoreId,
  isEmployeeCanAssess,
} from '../utils/scoringEngine';
import {
  getEmployeeParallelBadgeLabel,
  isEmployeeRefresh,
  pickFollowUpAssessors,
  wouldCreateFollowUpCycle,
} from '../utils/followUpEngine';
import { SearchableSelect } from './SearchableSelect';

export interface FollowUpTargetPreview {
  emp: Employee;
  storeId: string;
}

interface ScheduleFollowUpOverridePanelProps {
  db: AppDatabaseState;
  sourceAssessment: Assessment;
  targetEmployees: FollowUpTargetPreview[];
  assessmentIdOverride: string;
  stageLabelOverride: string;
  scopeOverride: FollowUpAssessorScope | '';
  assessorOverrides: Record<string, string[]>;
  onChangeAssessmentIdOverride: (val: string) => void;
  onChangeStageLabelOverride: (val: string) => void;
  onChangeScopeOverride: (val: FollowUpAssessorScope | '') => void;
  onChangeAssessorOverrides: (next: Record<string, string[]>) => void;
}

function getScopeDisplayLabel(scope: FollowUpAssessorScope): string {
  if (scope === 'handling_area') return 'Handling / Area';
  if (scope === 'all_locations') return 'Lintas Lokasi';
  return 'Lokasi Sama';
}

export const ScheduleFollowUpOverridePanel: React.FC<
  ScheduleFollowUpOverridePanelProps
> = ({
  db,
  sourceAssessment,
  targetEmployees,
  assessmentIdOverride,
  stageLabelOverride,
  scopeOverride,
  assessorOverrides,
  onChangeAssessmentIdOverride,
  onChangeStageLabelOverride,
  onChangeScopeOverride,
  onChangeAssessorOverrides,
}) => {
  const defaultTargetId = sourceAssessment.follow_up_assessment_id || '';
  const effectiveTargetId = assessmentIdOverride || defaultTargetId;
  const effectiveScope: FollowUpAssessorScope =
    scopeOverride || sourceAssessment.follow_up_assessor_scope || 'same_store';

  const candidateAssessments = useMemo(() => {
    return db.assessments.filter((a) => {
      if (!a.is_active) return false;
      if (a.id === sourceAssessment.id) return false;
      return !wouldCreateFollowUpCycle(
        db.assessments,
        sourceAssessment.id,
        a.id
      );
    });
  }, [db.assessments, sourceAssessment.id]);

  const effectiveTargetAssessment = useMemo(
    () => db.assessments.find((a) => a.id === effectiveTargetId),
    [db.assessments, effectiveTargetId]
  );

  const stageOptions = effectiveTargetAssessment?.stage_options || [];

  const manualAssessorPool = useMemo(() => {
    return db.employees
      .filter((e) => isEmployeeCanAssess(e))
      .sort((a, b) => {
        const refA = isEmployeeRefresh(a) ? 1 : 0;
        const refB = isEmployeeRefresh(b) ? 1 : 0;
        if (refA !== refB) return refA - refB;
        return a.name.localeCompare(b.name);
      });
  }, [db.employees]);

  const overrideCount = useMemo(
    () =>
      targetEmployees.filter(
        (t) => (assessorOverrides[t.emp.nip] || []).length > 0
      ).length,
    [targetEmployees, assessorOverrides]
  );

  const handleSetOverride = (targetNip: string, assessorNip: string) => {
    const next = { ...assessorOverrides };
    if (!assessorNip) {
      delete next[targetNip];
    } else {
      next[targetNip] = [assessorNip];
    }
    onChangeAssessorOverrides(next);
  };

  if (!defaultTargetId) return null;

  const masterScopeLabel = getScopeDisplayLabel(
    sourceAssessment.follow_up_assessor_scope || 'same_store'
  );

  return (
    <div className="rounded-xl border border-orange-200 dark:border-orange-800/70 bg-orange-50/40 dark:bg-orange-950/20 p-3.5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <GitBranch className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
            Konfigurasi Penilaian Lanjutan (Tahap 2)
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            Default mengikuti Master Penilaian. Sesuaikan instrumen, tahap, cakupan lokasi, atau tunjuk langsung pengoreksi per peserta jika diperlukan.
          </p>
        </div>
        {targetEmployees.length > 0 && (
          <span className="shrink-0 text-[11px] font-medium text-slate-600 dark:text-slate-400 tabular-nums">
            <strong className="text-amber-700 dark:text-amber-400">
              {overrideCount}
            </strong>{' '}
            override ·{' '}
            <strong className="text-emerald-700 dark:text-emerald-400">
              {targetEmployees.length - overrideCount}
            </strong>{' '}
            otomatis
          </span>
        )}
      </div>

      {/* Instrument, Scope, and Optional Stage */}
      <div
        className={`grid grid-cols-1 gap-2.5 ${
          stageOptions.length > 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
        }`}
      >
        <div className="min-w-0">
          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Instrumen Lanjutan
          </label>
          <SearchableSelect
            value={effectiveTargetId}
            onChange={(val) => {
              const nextVal = !val || val === defaultTargetId ? '' : val;
              onChangeAssessmentIdOverride(nextVal);
              onChangeStageLabelOverride('');
            }}
            searchable
            minPopoverWidth={0}
            ariaLabel="Instrumen penilaian lanjutan"
            placeholder="Pilih instrumen lanjutan..."
            options={candidateAssessments.map((a) => {
              const base = a.initial ? `${a.initial} - ${a.name}` : a.name;
              return {
                value: a.id,
                label: a.id === defaultTargetId ? `${base} (Default)` : base,
              };
            })}
          />
        </div>

        <div className="min-w-0">
          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
            Cakupan Lokasi Pengoreksi
          </label>
          <SearchableSelect
            value={scopeOverride || '__DEFAULT__'}
            onChange={(val) => {
              if (!val || val === '__DEFAULT__') {
                onChangeScopeOverride('');
              } else {
                onChangeScopeOverride(val as FollowUpAssessorScope);
              }
            }}
            minPopoverWidth={0}
            ariaLabel="Override cakupan lokasi pengoreksi"
            options={[
              {
                value: '__DEFAULT__',
                label: `Default Master (${masterScopeLabel})`,
              },
              { value: 'same_store', label: 'Lokasi Sama' },
              { value: 'handling_area', label: 'Handling / Area' },
              { value: 'all_locations', label: 'Lintas Lokasi' },
            ]}
          />
        </div>

        {stageOptions.length > 0 && (
          <div className="min-w-0">
            <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Tahap / Varian Lanjutan
            </label>
            <SearchableSelect
              value={stageLabelOverride || stageOptions[0]}
              onChange={(val) => onChangeStageLabelOverride(val)}
              minPopoverWidth={0}
              ariaLabel="Tahap penilaian lanjutan"
              options={stageOptions.map((st) => ({
                value: st,
                label: st,
              }))}
            />
          </div>
        )}
      </div>

      {/* Per-target reviewer confirmation & override */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            Konfirmasi Pengoreksi Tahap 2 per Peserta
          </div>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">
            Status Refresh dilewati otomatis · Magang/PLT aktif dipakai setelah definitif
          </span>
        </div>

        {targetEmployees.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
            Pilih minimal 1 peserta dinilai terlebih dahulu untuk melihat pratinjau dan mengatur pengoreksi Tahap 2.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
            {targetEmployees.map(({ emp, storeId }) => {
              const effStoreId =
                storeId || getEmployeeEffectiveAssessmentStoreId(emp) || '';
              const targetStore = db.stores.find((s) => s.id === effStoreId);
              const overrideNips = (assessorOverrides[emp.nip] || []).filter(
                Boolean
              );
              const hasOverride = overrideNips.length > 0;
              const selectedOverrideNip = overrideNips[0] || '';
              const overrideEmp = selectedOverrideNip
                ? db.employees.find((e) => e.nip === selectedOverrideNip)
                : undefined;

              const preview = pickFollowUpAssessors(
                db,
                sourceAssessment,
                emp,
                effStoreId,
                effectiveScope
              );

              const options = manualAssessorPool
                .filter((cand) => cand.nip !== emp.nip)
                .map((cand) => {
                  const pos = db.positions.find((p) => p.id === cand.position_id);
                  const st = db.stores.find(
                    (s) => s.id === getEmployeeEffectiveAssessmentStoreId(cand)
                  );
                  const parBadge = getEmployeeParallelBadgeLabel(
                    cand,
                    db.positions
                  );
                  const isRef = isEmployeeRefresh(cand);
                  const isSameStore =
                    Boolean(effStoreId) &&
                    getEmployeeEffectiveAssessmentStoreId(cand) === effStoreId;
                  const tags: string[] = [];
                  if (pos) tags.push(pos.code?.trim() || pos.name);
                  if (parBadge) tags.push(`Paralel: ${parBadge}`);
                  if (isRef) tags.push('Status Refresh');
                  return {
                    value: cand.nip,
                    label: cand.name,
                    secondaryLabel: isRef ? '(Refresh)' : undefined,
                    sublabel: `${cand.nip} · ${tags.join(' · ')}${
                      st ? ` · ${formatStoreLabel(st)}${isSameStore ? ' (Lokasi Sama)' : ''}` : ''
                    }`,
                    sortRank: isRef ? 2 : isSameStore ? 0 : 1,
                  };
                })
                .sort((a, b) => a.sortRank - b.sortRank);

              return (
                <div
                  key={emp.nip}
                  className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {emp.name}{' '}
                        <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                          {emp.nip}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {targetStore ? formatStoreLabel(targetStore) : 'Tanpa penempatan'}
                      </p>
                    </div>
                    {hasOverride && (
                      <button
                        type="button"
                        onClick={() => handleSetOverride(emp.nip, '')}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset Otomatis
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:items-center">
                    {/* Status / preview */}
                    <div className="min-w-0 text-[11px] leading-snug">
                      {hasOverride && overrideEmp ? (
                        <div className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
                          <UserCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>
                            <strong>Override Manual:</strong> {overrideEmp.name}
                            {getEmployeeParallelBadgeLabel(
                              overrideEmp,
                              db.positions
                            ) && (
                              <span className="ml-1 font-semibold text-amber-700 dark:text-amber-400">
                                ({getEmployeeParallelBadgeLabel(overrideEmp, db.positions)})
                              </span>
                            )}
                            {isEmployeeRefresh(overrideEmp) && (
                              <span className="ml-1 font-semibold text-rose-600 dark:text-rose-400">
                                · Status Refresh
                              </span>
                            )}
                          </span>
                        </div>
                      ) : preview.selectedAssessors.length > 0 ? (
                        <div className="space-y-0.5">
                          <div className="flex items-start gap-1.5 text-emerald-700 dark:text-emerald-400">
                            <UserCheck className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span>
                              <strong>Otomatis:</strong>{' '}
                              {preview.selectedAssessors
                                .map((a) => {
                                  const badge =
                                    preview.winningLayer === 'parallel'
                                      ? getEmployeeParallelBadgeLabel(
                                          a,
                                          db.positions
                                        )
                                      : null;
                                  return badge ? `${a.name} [${badge}]` : a.name;
                                })
                                .join(', ')}
                            </span>
                          </div>
                          {preview.skippedRefreshNames.length > 0 && (
                            <p className="pl-5 text-[10px] text-rose-600 dark:text-rose-400">
                              Melewati Refresh:{' '}
                              {preview.skippedRefreshNames.slice(0, 2).join(', ')}
                              {preview.skippedRefreshNames.length > 2
                                ? ` +${preview.skippedRefreshNames.length - 2}`
                                : ''}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span>
                              {preview.needsManualAssignment
                                ? 'Perlu pilih manual — tidak ada kandidat otomatis non-Refresh yang sesuai.'
                                : 'Menunggu penetapan manual.'}
                            </span>
                          </div>
                          {preview.skippedRefreshNames.length > 0 && (
                            <p className="pl-5 text-[10px] text-rose-600 dark:text-rose-400">
                              Dilewati (Refresh):{' '}
                              {preview.skippedRefreshNames.slice(0, 2).join(', ')}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Manual selector */}
                    <div className="min-w-0">
                      <SearchableSelect
                        value={selectedOverrideNip}
                        onChange={(val) => handleSetOverride(emp.nip, val)}
                        searchable
                        minPopoverWidth={0}
                        ariaLabel={`Override pengoreksi Tahap 2 untuk ${emp.name}`}
                        placeholder="Otomatis (ubah jika ingin tunjuk orang...)"
                        searchPlaceholder="Cari nama, NIP, posisi, Magang/PLT..."
                        options={options.map(({ sortRank: _, ...rest }) => rest)}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
