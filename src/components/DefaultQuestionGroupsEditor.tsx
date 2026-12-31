import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { QuestionGroup } from '../types';
import { SearchableSelect } from './SearchableSelect';

interface DefaultQuestionGroupsEditorProps {
  value: string[];
  questionGroups: QuestionGroup[];
  onChange: (nextIds: string[]) => void;
  helperText?: string;
}

export const DefaultQuestionGroupsEditor: React.FC<
  DefaultQuestionGroupsEditorProps
> = ({ value, questionGroups, onChange, helperText }) => {
  const usedSet = new Set(value.filter(Boolean));
  const nextAvailable = questionGroups.find((qg) => !usedSet.has(qg.id));

  const handleAdd = () => {
    if (!nextAvailable) return;
    onChange([...value, nextAvailable.id]);
  };

  const handleChangeAt = (idx: number, nextId: string) => {
    if (!nextId) return;
    if (value.some((id, i) => i !== idx && id === nextId)) return;
    const next = [...value];
    next[idx] = nextId;
    onChange(next);
  };

  const handleRemoveAt = (idx: number) => {
    onChange(value.filter((_, i) => i !== idx));
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    onChange(next);
  };

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          Kelompok Pertanyaan Acuan (Default Blok Soal)
        </label>
        <button
          type="button"
          onClick={handleAdd}
          disabled={!nextAvailable}
          className="inline-flex items-center gap-1 rounded-md border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3 w-3" />
          Tambah Kelompok Soal
        </button>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {helperText ||
          'Daftar ini otomatis mengisi blok soal saat membuat Master Penilaian baru dan menjadi acuan awal Standar Penilaian turunan (A1, A2, A3).'}
      </p>

      {value.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
          Belum ada kelompok pertanyaan acuan. Anda bisa mengaturnya di sini atau
          langsung dari form Standar Penilaian.
        </p>
      ) : (
        <div className="space-y-1.5">
          {value.map((gid, idx) => {
            const options = questionGroups
              .filter((qg) => qg.id === gid || !usedSet.has(qg.id))
              .map((qg) => ({ value: qg.id, label: qg.name }));
            return (
              <div
                key={`${gid}_${idx}`}
                className="flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5"
              >
                <span className="w-7 text-center font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                  A{idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <SearchableSelect
                    ariaLabel={`Kelompok Pertanyaan Acuan A${idx + 1}`}
                    value={gid}
                    onChange={(nextId) => handleChangeAt(idx, nextId)}
                    options={options}
                    searchPlaceholder="Cari kelompok pertanyaan..."
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleMove(idx, -1)}
                  disabled={idx === 0}
                  title="Geser ke atas"
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleMove(idx, 1)}
                  disabled={idx === value.length - 1}
                  title="Geser ke bawah"
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveAt(idx)}
                  title="Hapus dari acuan"
                  className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
