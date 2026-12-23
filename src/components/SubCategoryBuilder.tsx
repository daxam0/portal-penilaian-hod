import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { QuestionSubCategory } from '../types';
import { newUuid } from '../utils/uuid';

interface SubCategoryBuilderProps {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  subCategories: QuestionSubCategory[];
  onChange: (next: QuestionSubCategory[]) => void;
}

const createEmptySubCategory = (index: number): QuestionSubCategory => {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const code = index < letters.length ? letters[index] : `D${index + 1}`;
  return {
    id: newUuid(),
    code,
    name: `Dimensi ${code}`,
    description: '',
    sort_order: index + 1,
  };
};

const PRESET_3_NEEDS: Array<Pick<QuestionSubCategory, 'code' | 'name' | 'description'>> = [
  {
    code: 'nAch',
    name: 'Need for Achievement',
    description: 'Motivasi berprestasi, ketelitian, target, dan tanggung jawab hasil.',
  },
  {
    code: 'nPow',
    name: 'Need for Power',
    description: 'Ketegasan mengambil keputusan, pengaruh, dan kendali prosedur.',
  },
  {
    code: 'nAff',
    name: 'Need for Affiliation',
    description: 'Kerja sama tim, komunikasi, dan keharmonisan hubungan kerja.',
  },
];

const PRESET_8_LEADERSHIP: Array<Pick<QuestionSubCategory, 'code' | 'name' | 'description'>> = [
  { code: 'TRF', name: 'Transformational', description: 'Inisiatif, menggerakkan perubahan, dan motivasi tim.' },
  { code: 'SRV', name: 'Servant Leader', description: 'Mendukung kebutuhan tim dan menghilangkan hambatan kerja.' },
  { code: 'COL', name: 'Collaborative', description: 'Melibatkan tim, menerima masukan, dan koordinasi lintas posisi.' },
  { code: 'AUT', name: 'Authoritative', description: 'Memberi arahan tegas, menetapkan prioritas, dan keputusan cepat.' },
  { code: 'TRS', name: 'Transactional', description: 'Menjaga target, SOP, disiplin, dan standar kerja secara konsisten.' },
  { code: 'EMP', name: 'Empathetic', description: 'Memahami kondisi dan kebutuhan staf secara objektif.' },
  { code: 'COA', name: 'Coaching', description: 'Membimbing staf, memberi umpan balik, dan mengembangkan kompetensi.' },
  { code: 'HOF', name: 'Hands-off / Laissez-faire', description: 'Memberi ruang kemandirian dan delegasi kepada staf kompeten.' },
];

export const SubCategoryBuilder: React.FC<SubCategoryBuilderProps> = ({
  enabled,
  onEnabledChange,
  subCategories,
  onChange,
}) => {
  const handleToggle = (checked: boolean) => {
    onEnabledChange(checked);
    if (checked && subCategories.length === 0) {
      onChange([createEmptySubCategory(0), createEmptySubCategory(1)]);
    }
  };

  const applyPreset = (
    preset: Array<Pick<QuestionSubCategory, 'code' | 'name' | 'description'>>
  ) => {
    onEnabledChange(true);
    onChange(
      preset.map((item, idx) => ({
        id: newUuid(),
        code: item.code,
        name: item.name,
        description: item.description || '',
        sort_order: idx + 1,
      }))
    );
  };

  const handleUpdate = (
    id: string,
    patch: Partial<Omit<QuestionSubCategory, 'id'>>
  ) => {
    onChange(
      subCategories.map((item, idx) =>
        item.id === id ? { ...item, ...patch, sort_order: idx + 1 } : item
      )
    );
  };

  const handleAdd = () => {
    onChange([...subCategories, createEmptySubCategory(subCategories.length)]);
  };

  const handleRemove = (id: string) => {
    const filtered = subCategories
      .filter((item) => item.id !== id)
      .map((item, idx) => ({ ...item, sort_order: idx + 1 }));
    onChange(filtered);
  };

  const handleMove = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= subCategories.length) return;
    const copy = [...subCategories];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    onChange(copy.map((item, idx) => ({ ...item, sort_order: idx + 1 })));
  };

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-3 text-xs">
      <div className="space-y-1">
        <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => handleToggle(e.target.checked)}
            className="accent-orange-600 h-4 w-4"
          />
          Aktifkan Sub-Kategori / Dimensi Soal (Mode Psikotest / SJT)
        </label>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-6">
          Kelompokkan soal ke sub-kategori dinamis (misal nAch/nPow/nAff, Gaya Kepemimpinan, atau dimensi A, B, C, dst.) agar terbaca otomatis di Standar Penilaian &amp; template Excel.
        </p>
      </div>

      {enabled && (
        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 tabular-nums">
              Total {subCategories.length} sub-kategori (bebas ditambah/ubah sesuai kebutuhan)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset(PRESET_3_NEEDS)}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-orange-300 dark:hover:border-orange-700 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer"
              >
                Isi Contoh 3 Needs
              </button>
              <button
                type="button"
                onClick={() => applyPreset(PRESET_8_LEADERSHIP)}
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:border-orange-300 dark:hover:border-orange-700 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer"
              >
                Isi Contoh 8 Leadership
              </button>
            </div>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {subCategories.map((sc, idx) => (
              <div
                key={sc.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-2"
              >
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <span className="w-5 text-center font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                    {idx + 1}.
                  </span>
                  <input
                    type="text"
                    value={sc.code}
                    onChange={(e) =>
                      handleUpdate(sc.id, { code: e.target.value })
                    }
                    placeholder="Kode (cth: nAch / A)"
                    className="w-28 shrink-0 rounded-md border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100"
                    required
                  />
                  <input
                    type="text"
                    value={sc.name}
                    onChange={(e) =>
                      handleUpdate(sc.id, { name: e.target.value })
                    }
                    placeholder="Nama sub-kategori / dimensi *"
                    className="min-w-0 flex-1 rounded-md border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    required
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, 'up')}
                      title="Naikkan"
                      className="rounded border border-slate-200 dark:border-slate-800 p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === subCategories.length - 1}
                      onClick={() => handleMove(idx, 'down')}
                      title="Turunkan"
                      className="rounded border border-slate-200 dark:border-slate-800 p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(sc.id)}
                      title="Hapus sub-kategori"
                      className="rounded border border-slate-200 dark:border-slate-800 p-1 text-slate-400 dark:text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={sc.description || ''}
                  onChange={(e) =>
                    handleUpdate(sc.id, { description: e.target.value })
                  }
                  placeholder="Keterangan singkat perilaku / aspek yang diukur (opsional)..."
                  className="w-full rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-2.5 py-1 text-[11px] text-slate-700 dark:text-slate-300"
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 dark:border-orange-800/70 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Sub-Kategori
          </button>
        </div>
      )}
    </div>
  );
};
