import React, { useCallback, useMemo, useState } from 'react';
import { Edit2, HelpCircle, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { formatPositionLabel } from '../utils/formatters';
import { sanitizeRichTextHtml, stripHtmlToPlainText } from '../utils/richText';
import { RichTextEditor } from '../components/RichText';
import type {
  CustomOptionScoringMode,
  Question,
  QuestionAnswerSource,
  QuestionLevel,
  QuestionType,
} from '../types';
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

export const QuestionsPage: React.FC = () => {
  const { db, mutateDb } = useApp();
  const { showToast } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Question | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'question'; question: Question }
    | { kind: 'custom-option'; id: string; label: string }
    | null
  >(null);

  const filterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'question_group_id',
        label: 'Grup Pertanyaan',
        options: db.question_groups.map((qg) => ({ value: qg.id, label: qg.name })),
      },
      {
        key: 'type',
        label: 'Tipe Pertanyaan',
        options: [
          { value: 'Pilihan Ganda', label: 'Pilihan Ganda' },
          { value: 'Essay', label: 'Essay' },
          { value: 'Kuesioner (4)', label: 'Kuesioner (4)' },
          { value: 'Kuesioner (5)', label: 'Kuesioner (5)' },
        ],
      },
      {
        key: 'level',
        label: 'Level Soal',
        options: [
          { value: 'Mudah', label: 'Mudah' },
          { value: 'Sedang', label: 'Sedang' },
          { value: 'Susah', label: 'Susah' },
          { value: 'NONE', label: 'Tanpa Level' },
        ],
      },
    ],
    [db.question_groups]
  );

  const filterFn = useCallback(
    (q: Question, searchLower: string, filters: Record<string, string>) => {
      if (
        filters.question_group_id &&
        q.question_group_id !== filters.question_group_id
      )
        return false;
      if (filters.type && q.type !== filters.type) return false;
      if (filters.level) {
        if (filters.level === 'NONE') {
          if (q.is_leveled && q.level) return false;
        } else if (!q.is_leveled || q.level !== filters.level) {
          return false;
        }
      }
      if (!searchLower) return true;

      const groupName =
        db.question_groups.find((g) => g.id === q.question_group_id)?.name || '';
      const posNames = q.position_ids
        .map((pid) => {
          const pos = db.positions.find((p) => p.id === pid);
          return pos ? formatPositionLabel(pos) : pid;
        })
        .join(' ');

      const plainTitle = stripHtmlToPlainText(q.title).toLowerCase();
      const plainDesc = stripHtmlToPlainText(q.description).toLowerCase();

      return (
        plainTitle.includes(searchLower) ||
        plainDesc.includes(searchLower) ||
        (q.notes || '').toLowerCase().includes(searchLower) ||
        groupName.toLowerCase().includes(searchLower) ||
        posNames.toLowerCase().includes(searchLower)
      );
    },
    [db.question_groups, db.positions]
  );

  const table = useTableState(db.questions, { filterFn });

  const openCreate = () => {
    const firstGroup = db.question_groups[0];
    setEditingId(null);
    setFormState({
      id: newUuid(),
      question_group_id: firstGroup?.id || '',
      title: '',
      description: '',
      type: 'Kuesioner (4)',
      is_leveled: firstGroup?.is_leveled ?? false,
      level: firstGroup?.is_leveled ? 'Mudah' : undefined,
      notes: '',
      answer_source: 'master',
      custom_scoring_mode: 'score',
      custom_correct_score: 100,
      custom_options: [],
      answer_option_ids: [],
      position_ids: db.positions[0]?.id ? [db.positions[0].id] : [],
    });
    setFormOpen(true);
  };

  const openEdit = (q: Question) => {
    setEditingId(q.id);
    const cloned = structuredClone(q);
    cloned.answer_source = cloned.answer_source || 'master';
    cloned.custom_scoring_mode = cloned.custom_scoring_mode || 'score';
    cloned.custom_correct_score = cloned.custom_correct_score ?? 100;
    cloned.custom_options = cloned.custom_options ? [...cloned.custom_options] : [];
    setFormState(cloned);
    setFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;
    const plainTitle = stripHtmlToPlainText(formState.title);
    if (!plainTitle) {
      showToast('Validasi', 'Judul pertanyaan wajib diisi.', 'error');
      return;
    }

    const answerSource: QuestionAnswerSource =
      formState.type === 'Essay' ? 'master' : formState.answer_source || 'master';
    const customScoringMode: CustomOptionScoringMode =
      formState.custom_scoring_mode || 'score';
    const correctScoreVal = Number(formState.custom_correct_score ?? 100);

    let sanitizedCustomOptions = formState.custom_options || [];
    if (formState.type !== 'Essay' && answerSource === 'custom') {
      sanitizedCustomOptions = sanitizedCustomOptions
        .map((opt) => ({
          ...opt,
          label: opt.label.trim(),
          score: Number(opt.score ?? 0),
        }))
        .filter((opt) => opt.label.length > 0);

      if (sanitizedCustomOptions.length < 2) {
        showToast(
          'Opsi Manual Belum Lengkap',
          'Mode Set Jawaban per Item membutuhkan minimal 2 opsi jawaban yang terisi teksnya.',
          'error'
        );
        return;
      }

      if (customScoringMode === 'key') {
        if (!Number.isFinite(correctScoreVal) || correctScoreVal <= 0) {
          showToast(
            'Skor Kunci Jawaban Invalid',
            'Skor untuk jawaban benar harus lebih besar dari 0.',
            'error'
          );
          return;
        }
        if (!sanitizedCustomOptions.some((opt) => opt.is_correct)) {
          showToast(
            'Kunci Jawaban Belum Dipilih',
            'Tandai minimal 1 opsi sebagai jawaban Benar.',
            'error'
          );
          return;
        }
        sanitizedCustomOptions = sanitizedCustomOptions.map((opt) => ({
          ...opt,
          score: opt.is_correct ? correctScoreVal : 0,
        }));
      }
    }

    // Consistency Rule: if 1 question in the group is non-leveled, entire group is non-leveled;
    // or sync group leveling flag consistently across all questions in the group.
    const groupLeveled = formState.is_leveled;

    mutateDb((prev) => {
      const updatedGroups = prev.question_groups.map((qg) =>
        qg.id === formState.question_group_id
          ? { ...qg, is_leveled: groupLeveled }
          : qg
      );

      const syncedQuestion: Question = {
        ...formState,
        title: sanitizeRichTextHtml(formState.title),
        description: sanitizeRichTextHtml(formState.description),
        is_leveled: groupLeveled,
        level: groupLeveled ? formState.level || 'Mudah' : undefined,
        answer_source: answerSource,
        custom_scoring_mode: answerSource === 'custom' ? customScoringMode : undefined,
        custom_correct_score:
          answerSource === 'custom' && customScoringMode === 'key'
            ? correctScoreVal
            : undefined,
        custom_options: answerSource === 'custom' ? sanitizedCustomOptions : [],
        answer_option_ids:
          formState.type === 'Essay' || answerSource === 'custom'
            ? []
            : formState.answer_option_ids,
      };

      const baseQuestions = editingId
        ? prev.questions.map((q) => (q.id === editingId ? syncedQuestion : q))
        : [...prev.questions, syncedQuestion];

      const updatedQuestions = baseQuestions.map((q) =>
        q.question_group_id === formState.question_group_id
          ? {
              ...q,
              is_leveled: groupLeveled,
              level: groupLeveled ? q.level || 'Mudah' : undefined,
            }
          : q
      );

      return {
        ...prev,
        question_groups: updatedGroups,
        questions: updatedQuestions,
      };
    });

    setFormOpen(false);
    showToast(
      'Pertanyaan Disimpan',
      'Aturan konsistensi level pada grup pertanyaan ikut diselaraskan.'
    );
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'question') {
      const targetId = deleteTarget.question.id;
      mutateDb((prev) => ({
        ...prev,
        questions: prev.questions.filter((q) => q.id !== targetId),
      }));
      showToast('Dihapus', 'Butir pertanyaan telah dihapus.', 'info');
    } else if (deleteTarget.kind === 'custom-option' && formState) {
      setFormState({
        ...formState,
        custom_options: (formState.custom_options || []).filter(
          (o) => o.id !== deleteTarget.id
        ),
      });
    }
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Pertanyaan"
        subtitle="Daftar pertanyaan dikelompokkan berdasarkan Grup Pertanyaan dengan dukungan Pilihan Ganda, Essay, Kuesioner (4), dan Kuesioner (5)."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Pertanyaan
          </button>
        }
      />

      {db.question_groups.length === 0 ? (
        <EmptyState
          icon={<HelpCircle className="h-6 w-6" />}
          title="Belum Ada Grup Pertanyaan"
          description="Buat Grup Pertanyaan terlebih dahulu sebelum menambahkan butir soal."
        />
      ) : (
        <Card className="overflow-hidden">
          <TableToolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Cari judul soal, grup, posisi..."
            filterFields={filterFields}
            appliedFilters={table.appliedFilters}
            onApplyFilters={table.setAppliedFilters}
            onResetFilters={table.resetFilters}
          />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Judul &amp; Deskripsi Soal</th>
                  <th className="px-4 py-3 font-semibold">Grup Pertanyaan</th>
                  <th className="px-4 py-3 font-semibold">Tipe &amp; Level</th>
                  <th className="px-4 py-3 font-semibold">Jabatan Target</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {table.paginatedItems.length === 0 ? (
                  <EmptyTableRow
                    colSpan={5}
                    message={
                      db.questions.length === 0
                        ? 'Belum ada soal di bank pertanyaan. Klik Tambah Pertanyaan untuk memulai.'
                        : 'Tidak ada soal yang cocok dengan pencarian atau filter.'
                    }
                    onReset={db.questions.length > 0 ? table.resetAll : undefined}
                  />
                ) : (
                  table.paginatedItems.map((q) => {
                    const qg = db.question_groups.find(
                      (g) => g.id === q.question_group_id
                    );
                    const posText = q.position_ids
                      .map((pid) => {
                        const pos = db.positions.find((p) => p.id === pid);
                        return pos ? formatPositionLabel(pos) : pid;
                      })
                      .join(', ');

                    const plainTitle = stripHtmlToPlainText(q.title);
                    const plainDescription = stripHtmlToPlainText(q.description);

                    return (
                      <tr key={q.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 max-w-md">
                          <p className="font-semibold text-slate-900">{plainTitle}</p>
                          {plainDescription && (
                            <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">
                              {plainDescription}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800">
                          {qg?.name || q.question_group_id}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-semibold text-orange-700">{q.type}</p>
                          <p className="text-[11px] text-slate-500">
                            {q.is_leveled && q.level ? `Level ${q.level}` : 'Tanpa Level'}
                            {q.type !== 'Essay' &&
                              ` · ${
                                q.answer_source === 'custom'
                                  ? `Manual (${q.custom_options?.length || 0} opsi)`
                                  : `Master (${q.answer_option_ids.length} opsi)`
                              }`}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{posText || '-'}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(q)}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5 text-orange-600" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({ kind: 'question', question: q })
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
        title={editingId ? 'Ubah Pertanyaan' : 'Tambah Pertanyaan'}
        maxWidthClass="max-w-2xl"
      >
        {formState && (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Grup Pertanyaan
                </label>
                <select
                  value={formState.question_group_id}
                  onChange={(e) => {
                    const grp = db.question_groups.find(
                      (g) => g.id === e.target.value
                    );
                    setFormState({
                      ...formState,
                      question_group_id: e.target.value,
                      is_leveled: grp?.is_leveled ?? false,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  {db.question_groups.map((qg) => (
                    <option key={qg.id} value={qg.id}>
                      {qg.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tipe Pertanyaan
                </label>
                <select
                  value={formState.type}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      type: e.target.value as QuestionType,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="Pilihan Ganda">Pilihan Ganda</option>
                  <option value="Essay">Essay</option>
                  <option value="Kuesioner (4)">Kuesioner (4)</option>
                  <option value="Kuesioner (5)">Kuesioner (5)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Judul Pertanyaan *
              </label>
              <RichTextEditor
                value={formState.title}
                onChange={(html) => setFormState({ ...formState, title: html })}
                placeholder="Tulis judul atau pokok pertanyaan..."
                minHeightClass="min-h-[68px]"
                ariaLabel="Judul Pertanyaan"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Deskripsi / Instruksi
              </label>
              <RichTextEditor
                value={formState.description}
                onChange={(html) =>
                  setFormState({ ...formState, description: html })
                }
                placeholder="Tambahkan deskripsi, poin instruksi, atau tautan panduan (opsional)..."
                minHeightClass="min-h-[108px]"
                ariaLabel="Deskripsi atau Instruksi Pertanyaan"
              />
            </div>

            {/* Leveling rule */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
              <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formState.is_leveled}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      is_leveled: e.target.checked,
                      level: e.target.checked ? formState.level || 'Mudah' : undefined,
                    })
                  }
                  className="accent-orange-600 h-4 w-4"
                />
                Aktifkan Level Pertanyaan (Berlaku konsisten untuk seluruh soal dalam grup ini)
              </label>

              {formState.is_leveled && (
                <div className="flex items-center gap-3 pt-1">
                  <span className="text-slate-600">Pilih Level:</span>
                  {(['Mudah', 'Sedang', 'Susah'] as QuestionLevel[]).map((lvl) => (
                    <label
                      key={lvl}
                      className="flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="q_level"
                        checked={formState.level === lvl}
                        onChange={() => setFormState({ ...formState, level: lvl })}
                        className="accent-orange-600"
                      />
                      <span>{lvl}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {formState.type !== 'Essay' && (
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Mode Sumber Jawaban
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFormState({
                          ...formState,
                          answer_source: 'master',
                        })
                      }
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        (formState.answer_source || 'master') === 'master'
                          ? 'border-orange-500 bg-orange-50 text-orange-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-semibold">Dari Master Pilihan Jawaban</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Gunakan skala jawaban global yang sudah tersimpan di master.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const existingCustom = formState.custom_options || [];
                        setFormState({
                          ...formState,
                          answer_source: 'custom',
                          custom_scoring_mode: formState.custom_scoring_mode || 'score',
                          custom_correct_score: formState.custom_correct_score ?? 100,
                          custom_options:
                            existingCustom.length > 0
                              ? existingCustom
                              : [
                                  { id: newUuid(), label: '', score: 100, is_correct: true },
                                  { id: newUuid(), label: '', score: 0, is_correct: false },
                                ],
                        });
                      }}
                      className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        formState.answer_source === 'custom'
                          ? 'border-orange-500 bg-orange-50 text-orange-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-semibold">Set Jawaban per Item (Manual)</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Tulis opsi jawaban khusus untuk soal ini (misal studi kasus A/B/C/D).
                      </p>
                    </button>
                  </div>
                </div>

                {(formState.answer_source || 'master') === 'master' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Pilihan Jawaban (Multi-Select dari Master)
                    </label>
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 p-2.5 space-y-1.5">
                      {db.answer_options.map((opt) => {
                        const checked = formState.answer_option_ids.includes(opt.id);
                        return (
                          <label
                            key={opt.id}
                            className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setFormState({
                                    ...formState,
                                    answer_option_ids: e.target.checked
                                      ? [...formState.answer_option_ids, opt.id]
                                      : formState.answer_option_ids.filter(
                                          (id) => id !== opt.id
                                        ),
                                  })
                                }
                                className="accent-orange-600"
                              />
                              {opt.description}
                            </span>
                            <span className="font-mono text-slate-500">
                              Nilai {opt.score}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Metode Penilaian Opsi
                        </label>
                        <select
                          value={formState.custom_scoring_mode || 'score'}
                          onChange={(e) =>
                            setFormState({
                              ...formState,
                              custom_scoring_mode: e.target
                                .value as CustomOptionScoringMode,
                              custom_correct_score:
                                formState.custom_correct_score ?? 100,
                            })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="score">Skor Bertingkat per Opsi</option>
                          <option value="key">Kunci Jawaban (Benar / Salah)</option>
                        </select>
                      </div>

                      {(formState.custom_scoring_mode || 'score') === 'key' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Skor Jawaban Benar
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={formState.custom_correct_score ?? 100}
                            onChange={(e) =>
                              setFormState({
                                ...formState,
                                custom_correct_score: Number(e.target.value),
                              })
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono"
                          />
                        </div>
                      )}
                    </div>

                    {(formState.custom_scoring_mode || 'score') === 'key' && (
                      <p className="text-[11px] text-slate-500">
                        Peserta memilih 1 opsi (radio button) saat mengerjakan penilaian. Opsi yang dicentang <strong>Benar</strong> akan otomatis mendapat skor penuh (jawaban salah mendapat skor 0).
                      </p>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Daftar Opsi Jawaban ({formState.custom_options?.length || 0})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setFormState({
                              ...formState,
                              custom_options: [
                                ...(formState.custom_options || []),
                                {
                                  id: newUuid(),
                                  label: '',
                                  score: 0,
                                  is_correct: false,
                                },
                              ],
                            })
                          }
                          className="rounded-lg border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-50 cursor-pointer"
                        >
                          + Tambah Opsi
                        </button>
                      </div>

                      {(formState.custom_options || []).map((opt, idx) => (
                        <div
                          key={opt.id}
                          className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-xs"
                        >
                          <span className="w-5 text-center font-mono text-slate-400">
                            {idx + 1}.
                          </span>
                          <input
                            type="text"
                            value={opt.label}
                            onChange={(e) => {
                              const next = [...(formState.custom_options || [])];
                              next[idx] = { ...opt, label: e.target.value };
                              setFormState({ ...formState, custom_options: next });
                            }}
                            placeholder={`Teks opsi jawaban ${idx + 1}...`}
                            className="flex-1 min-w-[160px] rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                          />

                          {(formState.custom_scoring_mode || 'score') === 'key' ? (
                            <label className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={Boolean(opt.is_correct)}
                                onChange={(e) => {
                                  const next = [...(formState.custom_options || [])];
                                  next[idx] = {
                                    ...opt,
                                    is_correct: e.target.checked,
                                  };
                                  setFormState({ ...formState, custom_options: next });
                                }}
                                className="accent-orange-600"
                              />
                              Benar
                            </label>
                          ) : (
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="text-[11px] text-slate-500">Skor:</span>
                              <input
                                type="number"
                                min={0}
                                value={opt.score}
                                onChange={(e) => {
                                  const next = [...(formState.custom_options || [])];
                                  next[idx] = {
                                    ...opt,
                                    score: Number(e.target.value),
                                  };
                                  setFormState({ ...formState, custom_options: next });
                                }}
                                className="w-20 rounded border border-slate-200 px-2 py-1 text-xs font-mono"
                              />
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'custom-option',
                                id: opt.id,
                                label: opt.label.trim() || `Opsi #${idx + 1}`,
                              })
                            }
                            className="rounded p-1.5 text-red-500 hover:bg-red-50 cursor-pointer shrink-0"
                            title="Hapus opsi"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Diterapkan ke Jabatan
              </label>
              <div className="flex flex-wrap gap-2">
                {db.positions.map((pos) => {
                  const checked = formState.position_ids.includes(pos.id);
                  return (
                    <label
                      key={pos.id}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs cursor-pointer ${
                        checked
                          ? 'border-orange-500 bg-orange-50 text-orange-700 font-semibold'
                          : 'border-slate-200 bg-white text-slate-700'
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

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Catatan
              </label>
              <input
                type="text"
                value={formState.notes || ''}
                onChange={(e) =>
                  setFormState({ ...formState, notes: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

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
                Simpan Pertanyaan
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
          deleteTarget?.kind === 'question'
            ? 'Hapus Butir Pertanyaan?'
            : 'Hapus Opsi Jawaban Manual?'
        }
        itemName={
          deleteTarget
            ? deleteTarget.kind === 'question'
              ? stripHtmlToPlainText(deleteTarget.question.title)
              : deleteTarget.label
            : undefined
        }
        description={
          deleteTarget?.kind === 'question'
            ? 'Pertanyaan yang dihapus tidak akan muncul pada penjadwalan baru.'
            : 'Opsi jawaban ini akan dihapus dari daftar opsi manual soal.'
        }
      />
    </div>
  );
};
