import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GitBranch,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  Assessment,
  FollowUpAssessorScope,
  FollowUpSelectionStrategy,
  Position,
} from '../types';
import {
  formatFollowUpRulePreview,
  wouldCreateFollowUpCycle,
} from '../utils/followUpEngine';
import { SearchableSelect } from './SearchableSelect';

interface FollowUpConfigSectionProps {
  formState: Assessment;
  editingId: string | null;
  allAssessments: Assessment[];
  positions: Position[];
  onChange: (next: Assessment) => void;
}

export const FollowUpConfigSection: React.FC<FollowUpConfigSectionProps> = ({
  formState,
  editingId,
  allAssessments,
  positions,
  onChange,
}) => {
  const [posDraft, setPosDraft] = useState('');
  const enabled = Boolean(formState.follow_up_assessment_id);
  const currentId = editingId || formState.id || '';

  const candidateAssessments = useMemo(() => {
    return allAssessments.filter((a) => {
      if (!a.is_active) return false;
      if (a.id === currentId) return false;
      return !wouldCreateFollowUpCycle(allAssessments, currentId, a.id);
    });
  }, [allAssessments, currentId]);

  const targetAssessment = useMemo(
    () =>
      allAssessments.find((a) => a.id === formState.follow_up_assessment_id),
    [allAssessments, formState.follow_up_assessment_id]
  );

  const priorityPositions = formState.follow_up_assessor_position_ids || [];

  const availablePositions = useMemo(
    () => positions.filter((p) => !priorityPositions.includes(p.id)),
    [positions, priorityPositions]
  );

  const rulePreview = useMemo(
    () => formatFollowUpRulePreview(formState, targetAssessment, positions),
    [formState, targetAssessment, positions]
  );

  const handleToggleEnabled = () => {
    if (enabled) {
      onChange({
        ...formState,
        follow_up_assessment_id: undefined,
      });
    } else {
      const firstCandidate = candidateAssessments[0];
      onChange({
        ...formState,
        follow_up_assessment_id: firstCandidate?.id || '__SELECT__',
        follow_up_due_days:
          formState.follow_up_due_days && formState.follow_up_due_days >= 1
            ? formState.follow_up_due_days
            : 7,
        follow_up_assessor_scope:
          formState.follow_up_assessor_scope || 'same_store',
        follow_up_assessor_quota:
          formState.follow_up_assessor_quota &&
          formState.follow_up_assessor_quota >= 1
            ? formState.follow_up_assessor_quota
            : 1,
        follow_up_selection_strategy:
          formState.follow_up_selection_strategy || 'priority',
        follow_up_show_parent_answers:
          formState.follow_up_show_parent_answers !== false,
      });
    }
  };

  const handleAddPriorityPosition = () => {
    if (!posDraft || priorityPositions.includes(posDraft)) return;
    onChange({
      ...formState,
      follow_up_assessor_position_ids: [...priorityPositions, posDraft],
    });
    setPosDraft('');
  };

  const handleMovePosition = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= priorityPositions.length) return;
    const next = [...priorityPositions];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    onChange({
      ...formState,
      follow_up_assessor_position_ids: next,
    });
  };

  const handleRemovePosition = (posId: string) => {
    onChange({
      ...formState,
      follow_up_assessor_position_ids: priorityPositions.filter(
        (id) => id !== posId
      ),
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/35 p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
            <GitBranch className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
            Penilaian Tindak Lanjut / Konfirmasi (Berantai)
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Hubungkan penilaian ini ke penilaian berikutnya secara dinamis (misal Self-Test → Konfirmasi Leader / Observasi). Jadwal lanjutan dibuat otomatis saat tahap ini selesai disubmit.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Aktifkan Penilaian Tindak Lanjut"
          onClick={handleToggleEnabled}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            enabled ? 'bg-orange-600' : 'bg-slate-300 dark:bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-3">
          {candidateAssessments.length === 0 ? (
            <p className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
              Belum ada instrumen penilaian aktif lain yang bisa dihubungkan tanpa membentuk siklus melingkar.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Penilaian Lanjutan (Tahap Berikutnya)
                  </label>
                  <SearchableSelect
                    value={
                      formState.follow_up_assessment_id === '__SELECT__'
                        ? ''
                        : formState.follow_up_assessment_id || ''
                    }
                    onChange={(val) =>
                      onChange({
                        ...formState,
                        follow_up_assessment_id: val || undefined,
                      })
                    }
                    searchable
                    minPopoverWidth={0}
                    placeholder="Pilih penilaian tujuan..."
                    ariaLabel="Pilih penilaian lanjutan"
                    options={candidateAssessments.map((a) => ({
                      value: a.id,
                      label: a.initial ? `${a.initial} - ${a.name}` : a.name,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Label Hubungan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={formState.follow_up_label || ''}
                    onChange={(e) =>
                      onChange({
                        ...formState,
                        follow_up_label: e.target.value,
                      })
                    }
                    placeholder="Contoh: Konfirmasi Leader / Observasi"
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-800 dark:text-slate-200"
                  />
                </div>
              </div>

              {/* Anti-conflict reviewer configuration */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  Konfigurasi Pengisi &amp; Anti-Bentrok Tahap Lanjutan
                </div>

                {/* Ordered Position Priority */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Prioritas Jabatan Pengoreksi (Urutan #1 diutamakan, tidak bentrok)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                      <SearchableSelect
                        value={posDraft}
                        onChange={setPosDraft}
                        searchable
                        minPopoverWidth={0}
                        placeholder="Pilih jabatan untuk ditambahkan ke urutan prioritas..."
                        ariaLabel="Tambah jabatan prioritas pengoreksi"
                        options={availablePositions.map((p) => ({
                          value: p.id,
                          label: p.code?.trim()
                            ? `${p.code.trim()} - ${p.name}`
                            : p.name,
                        }))}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!posDraft}
                      onClick={handleAddPriorityPosition}
                      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-orange-600 px-3 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah
                    </button>
                  </div>

                  {priorityPositions.length === 0 ? (
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      Kosong = siapa pun yang aktif &amp; berizin menilai dalam cakupan lokasi dapat terpilih. Tambahkan jabatan (mis. <strong>#1 SPV</strong>, lalu <strong>#2 JS</strong>) agar tidak bentrok.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {priorityPositions.map((posId, idx) => {
                        const pos = positions.find((p) => p.id === posId);
                        return (
                          <div
                            key={posId}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 px-2.5 py-1.5 text-xs"
                          >
                            <span className="min-w-0 truncate text-slate-800 dark:text-slate-200">
                              <strong className="font-mono text-orange-700 dark:text-orange-400 tabular-nums mr-1.5">
                                #{idx + 1}
                              </strong>
                              {pos?.code?.trim()
                                ? `${pos.code.trim()} - ${pos.name}`
                                : pos?.name || posId}
                            </span>
                            <div className="inline-flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMovePosition(idx, -1)}
                                title="Naikkan prioritas"
                                className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === priorityPositions.length - 1}
                                onClick={() => handleMovePosition(idx, 1)}
                                title="Turunkan prioritas"
                                className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemovePosition(posId)}
                                title="Hapus dari prioritas"
                                className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Scope, Strategy, Quota, Due Days */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Cakupan Lokasi
                    </label>
                    <SearchableSelect
                      value={formState.follow_up_assessor_scope || 'same_store'}
                      onChange={(val) =>
                        onChange({
                          ...formState,
                          follow_up_assessor_scope: val as FollowUpAssessorScope,
                        })
                      }
                      minPopoverWidth={0}
                      ariaLabel="Cakupan lokasi pengoreksi"
                      options={[
                        { value: 'same_store', label: 'Lokasi Sama' },
                        { value: 'handling_area', label: 'Handling / Area' },
                        { value: 'all_locations', label: 'Lintas Lokasi' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Strategi Pemilihan
                    </label>
                    <SearchableSelect
                      value={
                        formState.follow_up_selection_strategy || 'priority'
                      }
                      onChange={(val) =>
                        onChange({
                          ...formState,
                          follow_up_selection_strategy:
                            val as FollowUpSelectionStrategy,
                        })
                      }
                      minPopoverWidth={0}
                      ariaLabel="Strategi pemilihan pengoreksi"
                      options={[
                        { value: 'priority', label: 'Prioritas' },
                        { value: 'random', label: 'Acak' },
                        { value: 'manual', label: 'Pilih Manual' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Kuota Pengoreksi
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={formState.follow_up_assessor_quota ?? 1}
                      onChange={(e) =>
                        onChange({
                          ...formState,
                          follow_up_assessor_quota: Math.max(
                            1,
                            Number(e.target.value) || 1
                          ),
                        })
                      }
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Tenggat (Hari)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={formState.follow_up_due_days ?? 7}
                      onChange={(e) =>
                        onChange({
                          ...formState,
                          follow_up_due_days: Math.max(
                            1,
                            Number(e.target.value) || 7
                          ),
                        })
                      }
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>

                {/* Show Parent Answers Checkbox */}
                <label className="flex items-start gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.follow_up_show_parent_answers !== false}
                    onChange={(e) =>
                      onChange({
                        ...formState,
                        follow_up_show_parent_answers: e.target.checked,
                      })
                    }
                    className="accent-orange-600 h-4 w-4 mt-0.5 shrink-0"
                  />
                  <span className="text-[11px] text-slate-700 dark:text-slate-300">
                    Tampilkan hasil &amp; jawaban tahap ini sebagai referensi saat pengoreksi mengisi penilaian lanjutan.
                  </span>
                </label>
              </div>

              {rulePreview && (
                <div className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/50 dark:bg-orange-950/25 px-3 py-2 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  <strong className="text-orange-800 dark:text-orange-300">
                    Ringkasan Aturan:{' '}
                  </strong>
                  {rulePreview}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
