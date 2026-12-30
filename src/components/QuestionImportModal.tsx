import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Type,
  Upload,
} from 'lucide-react';
import type { AnswerOption, Position, Question, QuestionGroup } from '../types';
import { Modal } from './UIPrimitives';
import { RichTextContent } from './RichText';
import {
  downloadQuestionBulkReplaceTemplate,
  downloadQuestionImportTemplate,
  parseQuestionImportWorkbook,
  validateBulkReplaceQuestionRows,
  validateImportedQuestionRows,
  type ParsedWorkbookResult,
} from '../utils/questionImport';

interface QuestionImportModalProps {
  open: boolean;
  onClose: () => void;
  group: Pick<
    QuestionGroup,
    'id' | 'name' | 'is_leveled' | 'enable_sub_categories' | 'sub_categories'
  > | null;
  positions: Position[];
  answerOptions: AnswerOption[];
  existingQuestionsInGroup: Question[];
  onTemplateDownloaded?: (filename: string) => void;
  onConfirmImport: (payload: {
    questions: Question[];
    isLeveled: boolean;
    skippedErrorCount: number;
  }) => void | Promise<void>;
  onConfirmBulkReplace?: (payload: {
    updatedQuestions: Question[];
    isLeveled: boolean;
    unchangedCount: number;
    skippedCount: number;
    errorCount: number;
  }) => void | Promise<void>;
}

type ModalMode = 'import' | 'replace';
type PreviewFilter = 'all' | 'valid' | 'error';
type ReplacePreviewFilter = 'all' | 'update' | 'unchanged' | 'skipped' | 'error';

export const QuestionImportModal: React.FC<QuestionImportModalProps> = ({
  open,
  onClose,
  group,
  positions,
  answerOptions,
  existingQuestionsInGroup,
  onTemplateDownloaded,
  onConfirmImport,
  onConfirmBulkReplace,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<ModalMode>('import');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [parsedWorkbook, setParsedWorkbook] =
    useState<ParsedWorkbookResult | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [replaceFilter, setReplaceFilter] = useState<ReplacePreviewFilter>('all');
  const [showRichTextGuide, setShowRichTextGuide] = useState(false);

  useEffect(() => {
    if (open && group) {
      setMode('import');
      setSelectedFileName('');
      setParsedWorkbook(null);
      setFileError(null);
      setIsDragging(false);
      setIsReading(false);
      setIsSubmitting(false);
      setPreviewFilter('all');
      setReplaceFilter('all');
      setShowRichTextGuide(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }, [open, group]);

  const switchMode = (nextMode: ModalMode) => {
    if (nextMode === mode || isSubmitting) return;
    setMode(nextMode);
    setSelectedFileName('');
    setParsedWorkbook(null);
    setFileError(null);
    setPreviewFilter('all');
    setReplaceFilter('all');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const validationResult = useMemo(() => {
    if (
      mode !== 'import' ||
      !group ||
      !parsedWorkbook ||
      parsedWorkbook.rawRows.length === 0
    ) {
      return {
        rows: [],
        resolvedGroupIsLeveled: Boolean(group?.is_leveled),
        hasLevelingConflict: false,
      };
    }
    return validateImportedQuestionRows({
      rawRows: parsedWorkbook.rawRows,
      groupId: group.id,
      defaultIsLeveled: Boolean(group.is_leveled),
      enableSubCategories: Boolean(group.enable_sub_categories),
      subCategories: group.sub_categories || [],
      positions,
      answerOptions,
      existingQuestionsInGroup,
    });
  }, [
    mode,
    group,
    parsedWorkbook,
    positions,
    answerOptions,
    existingQuestionsInGroup,
  ]);

  const replaceValidationResult = useMemo(() => {
    if (
      mode !== 'replace' ||
      !group ||
      !parsedWorkbook ||
      parsedWorkbook.rawRows.length === 0
    ) {
      return {
        rows: [],
        resolvedGroupIsLeveled: Boolean(group?.is_leveled),
        hasLevelingConflict: false,
        updateCount: 0,
        unchangedCount: 0,
        skippedCount: 0,
        errorCount: 0,
      };
    }
    return validateBulkReplaceQuestionRows({
      rawRows: parsedWorkbook.rawRows,
      groupId: group.id,
      defaultIsLeveled: Boolean(group.is_leveled),
      enableSubCategories: Boolean(group.enable_sub_categories),
      subCategories: group.sub_categories || [],
      positions,
      answerOptions,
      existingQuestionsInGroup,
    });
  }, [
    mode,
    group,
    parsedWorkbook,
    positions,
    answerOptions,
    existingQuestionsInGroup,
  ]);

  const validatedRows = validationResult.rows;
  const resolvedGroupIsLeveled =
    mode === 'replace'
      ? replaceValidationResult.resolvedGroupIsLeveled
      : validationResult.resolvedGroupIsLeveled;

  const validRows = useMemo(
    () => validatedRows.filter((r) => r.isValid && r.question !== null),
    [validatedRows]
  );
  const errorRows = useMemo(
    () => validatedRows.filter((r) => !r.isValid),
    [validatedRows]
  );

  const visibleRows = useMemo(() => {
    if (previewFilter === 'valid') return validRows;
    if (previewFilter === 'error') return errorRows;
    return validatedRows;
  }, [previewFilter, validatedRows, validRows, errorRows]);

  const visibleReplaceRows = useMemo(() => {
    if (replaceFilter === 'all') return replaceValidationResult.rows;
    return replaceValidationResult.rows.filter((r) => r.status === replaceFilter);
  }, [replaceFilter, replaceValidationResult.rows]);

  const handleDownloadTemplate = () => {
    if (!group) return;
    if (mode === 'replace') {
      const filename = downloadQuestionBulkReplaceTemplate({
        group,
        positions,
        answerOptions,
        existingQuestions: existingQuestionsInGroup,
      });
      onTemplateDownloaded?.(filename);
      return;
    }
    const filename = downloadQuestionImportTemplate({
      group,
      positions,
      answerOptions,
      existingQuestions: existingQuestionsInGroup,
    });
    onTemplateDownloaded?.(filename);
  };

  const resetUploadedFile = () => {
    setSelectedFileName('');
    setParsedWorkbook(null);
    setFileError(null);
    setPreviewFilter('all');
    setReplaceFilter('all');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const processFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext !== 'xlsx' && ext !== 'xls') {
      setSelectedFileName(file.name);
      setParsedWorkbook(null);
      setFileError(
        'Format file tidak didukung. Gunakan file Excel (.xlsx atau .xls) dari template yang disediakan.'
      );
      return;
    }

    setIsReading(true);
    setFileError(null);
    setSelectedFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const result = parseQuestionImportWorkbook(buffer);
      if (result.error) {
        setParsedWorkbook(null);
        setFileError(result.error);
      } else if (mode === 'replace' && !result.isBulkReplaceFormat) {
        setParsedWorkbook(null);
        setFileError(
          'File ini tidak menggunakan format Ganti Soal Massal (kolom "Judul Pertanyaan Sebelumnya (Aktual)" & "Judul Pertanyaan Pengganti (Baru)"). Silakan unduh template dari tab ini.'
        );
      } else if (mode === 'import' && result.isBulkReplaceFormat) {
        setParsedWorkbook(null);
        setFileError(
          'File ini menggunakan format Ganti Soal Massal. Silakan beralih ke tab "Ganti / Update Soal Massal" untuk mengunggahnya.'
        );
      } else {
        setParsedWorkbook(result);
        setPreviewFilter('all');
        setReplaceFilter('all');
      }
    } catch {
      setParsedWorkbook(null);
      setFileError('Terjadi kendala saat membaca file Excel. Silakan coba lagi.');
    } finally {
      setIsReading(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleConfirm = async () => {
    if (!group || isSubmitting) return;
    if (mode === 'replace') {
      const updatedQuestions = replaceValidationResult.rows
        .filter((r) => r.status === 'update' && r.updatedQuestion !== null)
        .map((r) => r.updatedQuestion)
        .filter((q): q is Question => q !== null);
      if (updatedQuestions.length === 0 || !onConfirmBulkReplace) return;
      setIsSubmitting(true);
      try {
        await onConfirmBulkReplace({
          updatedQuestions,
          isLeveled: replaceValidationResult.resolvedGroupIsLeveled,
          unchangedCount: replaceValidationResult.unchangedCount,
          skippedCount: replaceValidationResult.skippedCount,
          errorCount: replaceValidationResult.errorCount,
        });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (validRows.length === 0) return;
    const questionsToImport = validRows
      .map((r) => r.question)
      .filter((q): q is Question => q !== null);
    setIsSubmitting(true);
    try {
      await onConfirmImport({
        questions: questionsToImport,
        isLeveled: resolvedGroupIsLeveled,
        skippedErrorCount: errorRows.length,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const levelingChangedFromGroup =
    mode === 'replace'
      ? Boolean(group && parsedWorkbook && replaceValidationResult.updateCount > 0) &&
        replaceValidationResult.resolvedGroupIsLeveled !== Boolean(group?.is_leveled)
      : Boolean(group && parsedWorkbook && validRows.length > 0) &&
        resolvedGroupIsLeveled !== Boolean(group?.is_leveled);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={group ? `Import Soal — ${group.name}` : 'Import Soal'}
      subtitle={
        mode === 'replace'
          ? 'Perbarui sebagian atau seluruh soal yang sudah ada di kelompok ini menggunakan Excel tanpa menambah duplikat.'
          : 'Unduh template Excel yang sudah disesuaikan dengan kelompok ini, isi soal, lalu unggah untuk pratinjau validasi.'
      }
      maxWidthClass="max-w-5xl"
    >
      {group && (
        <div className="space-y-4">
          {/* Mode Toggle Tabs */}
          {onConfirmBulkReplace && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => switchMode('import')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'import'
                    ? 'bg-orange-600 text-white'
                    : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Tambah Soal Baru
              </button>
              <button
                type="button"
                onClick={() => switchMode('replace')}
                disabled={existingQuestionsInGroup.length === 0}
                title={
                  existingQuestionsInGroup.length === 0
                    ? 'Kelompok ini belum memiliki soal untuk diganti'
                    : 'Ganti atau perbarui sebagian soal yang sudah ada secara massal'
                }
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  mode === 'replace'
                    ? 'bg-orange-600 text-white'
                    : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Ganti / Update Soal Massal
              </button>
            </div>
          )}

          {/* Unduh Template & Panduan Rich-Text */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 flex-1 min-w-[260px]">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {mode === 'replace'
                    ? '1. Unduh Template Ganti Soal Massal (.xlsx)'
                    : '1. Unduh Template Excel (.xlsx)'}
                </p>
                {mode === 'replace' ? (
                  <>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      File berisi <strong>{existingQuestionsInGroup.length} soal aktual</strong> kelompok ini. <strong>Kolom A</strong> berisi judul sebelumnya (jangan diubah), dan <strong>Kolom B</strong> kosong — isi Kolom B <strong>hanya</strong> pada baris soal yang ingin diganti.
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Jika Kolom B kosong, soal otomatis dilewati (<strong>Tidak Diubah</strong>). Jika Kolom B terisi, judul serta kolom lain yang ikut diisi/diubah pada baris tersebut akan diperbarui. Baris yang Kolom A-nya tidak cocok akan dilewati dengan peringatan.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Template mencakup 3 sheet: <strong>Template Soal</strong> (dilengkapi kolom <strong>Leveling (Ya / Tidak)</strong>, <strong>Level Soal</strong>, <strong>Mode Essay</strong> &amp; <strong>Sub-Pertanyaan Essay</strong>, serta dukungan Master, Manual Skor Bertingkat, Manual Kunci Jawaban hingga 5 opsi, Essay Default &amp; Essay Custom Studi Kasus), <strong>Panduan Pengisian</strong>, dan <strong>Referensi Master</strong>.
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {existingQuestionsInGroup.length > 0 ? (
                        <>
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            Berisi {existingQuestionsInGroup.length} soal aktual
                          </strong>{' '}
                          kelompok ini sebagai contoh pengisian (hapus baris soal lama sebelum mengunggah kembali agar tidak terduplikasi).{' '}
                        </>
                      ) : null}
                      Status kelompok saat ini:{' '}
                      <strong className="text-slate-700 dark:text-slate-300">
                        {group.is_leveled ? 'Berlevel (Ya)' : 'Tanpa Level (Tidak)'}
                      </strong>
                      {group.enable_sub_categories && (group.sub_categories?.length || 0) > 0 && (
                        <>
                          {' · '}
                          <strong className="text-orange-700 dark:text-orange-400">
                            {group.sub_categories?.length} Sub-Kategori (
                            {group.sub_categories?.map((s) => s.code).join(', ')})
                          </strong>
                        </>
                      )}{' '}
                      · Anda dapat mengatur kolom <strong>Leveling (Ya / Tidak)</strong> langsung di file Excel secara konsisten untuk seluruh baris dalam kelompok ini.
                    </p>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-orange-200 dark:border-orange-800/70 bg-white dark:bg-slate-900 px-3.5 text-xs font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {mode === 'replace'
                  ? 'Unduh Template Ganti Massal (.xlsx)'
                  : 'Unduh Template Excel (.xlsx)'}
              </button>
            </div>

            {/* Panduan Format Rich-Text (Collapse/Expand) */}
            <div className="border-t border-slate-200/80 dark:border-slate-800/80 pt-3">
              <button
                type="button"
                onClick={() => setShowRichTextGuide((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-orange-700 dark:hover:text-orange-300 cursor-pointer"
              >
                <Type className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                <span>
                  Panduan Format Rich-Text untuk Judul &amp; Deskripsi (Bold, Italic, Underline, List, Link)
                </span>
                {showRichTextGuide ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                )}
              </button>

              {showRichTextGuide && (
                <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <table className="w-full min-w-[620px] border-collapse text-left text-[11px]">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-semibold w-36">Fitur Portal</th>
                        <th className="px-3 py-2 font-semibold">Simbol Ringkas di Excel</th>
                        <th className="px-3 py-2 font-semibold">Tag HTML / Format Excel</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-300">
                      <tr>
                        <td className="px-3 py-1.5 font-semibold">Tebal (Bold)</td>
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">**teks tebal**</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                          <code className="font-mono">&lt;b&gt;teks&lt;/b&gt;</code> · atau Ctrl+B pada kata di sel Excel
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-1.5 font-semibold">Miring (Italic)</td>
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">*teks miring*</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                          <code className="font-mono">&lt;i&gt;teks&lt;/i&gt;</code> · atau Ctrl+I pada kata di sel Excel
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-1.5 font-semibold">Garis Bawah</td>
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">__teks garis bawah__</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                          <code className="font-mono">&lt;u&gt;teks&lt;/u&gt;</code> · atau Ctrl+U (underscore tunggal seperti SOP_TOKO aman)
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-1.5 font-semibold">Bullet List</td>
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">- Poin 1 (Alt+Enter) - Poin 2</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                          <code className="font-mono">&lt;ul&gt;&lt;li&gt;Poin 1&lt;/li&gt;&lt;/ul&gt;</code> · juga mendukung awalan <code className="font-mono">• </code>
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-1.5 font-semibold">Numbered List</td>
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">1. Langkah 1 (Alt+Enter) 2. Langkah 2</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                          <code className="font-mono">&lt;ol&gt;&lt;li&gt;Langkah 1&lt;/li&gt;&lt;/ol&gt;</code>
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-1.5 font-semibold">Link / Tautan</td>
                        <td className="px-3 py-1.5 font-mono text-slate-800 dark:text-slate-200">[Buka SOP](https://...)</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                          URL langsung <code className="font-mono">https://...</code> · tag <code className="font-mono">&lt;a href="..."&gt;</code> · atau Hyperlink sel Excel
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-1.5 font-semibold">Ganti Baris</td>
                        <td className="px-3 py-1.5 text-slate-700 dark:text-slate-300">Alt+Enter (Windows) / Option+Enter (Mac)</td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                          <code className="font-mono">&lt;br&gt;</code> · baris kosong memisahkan paragraf
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Area Unggah File atau Ringkasan File Terunggah */}
          {!parsedWorkbook ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                2. Unggah File Excel (.xlsx) untuk Pratinjau &amp; Validasi
              </p>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? 'border-orange-500 bg-orange-50/70 dark:bg-orange-950/40'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-orange-400 dark:hover:border-orange-600 hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  onChange={handleFileInputChange}
                  className="hidden"
                />
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 mb-2.5">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {isReading
                    ? 'Membaca file Excel...'
                    : 'Klik untuk pilih file Excel atau seret & lepas di sini'}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Format didukung: .xlsx atau .xls · Baris valid akan ditampilkan di pratinjau sebelum disimpan.
                </p>
              </div>

              {fileError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      {selectedFileName ? `Gagal memproses "${selectedFileName}"` : 'File tidak dapat diproses'}
                    </p>
                    <p className="text-[11px] mt-0.5">{fileError}</p>
                  </div>
                </div>
              )}
            </div>
          ) : mode === 'replace' ? (
            <div className="space-y-3">
              {/* Bar Info File & Filter Tab (Bulk Replace) */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {selectedFileName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{replaceValidationResult.rows.length} baris</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {replaceValidationResult.updateCount} diperbarui
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{replaceValidationResult.unchangedCount} tetap</span>
                      <span aria-hidden="true"> · </span>
                      <span
                        className={
                          replaceValidationResult.skippedCount > 0
                            ? 'font-semibold text-amber-700 dark:text-amber-400'
                            : ''
                        }
                      >
                        {replaceValidationResult.skippedCount} dilewati
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span
                        className={
                          replaceValidationResult.errorCount > 0
                            ? 'font-semibold text-red-700 dark:text-red-400'
                            : ''
                        }
                      >
                        {replaceValidationResult.errorCount} error
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
                    {(
                      [
                        ['all', 'Semua', replaceValidationResult.rows.length, 'text-slate-900 dark:text-slate-100'],
                        ['update', 'Akan Diperbarui', replaceValidationResult.updateCount, 'text-emerald-700 dark:text-emerald-400'],
                        ['unchanged', 'Tidak Diubah', replaceValidationResult.unchangedCount, 'text-slate-700 dark:text-slate-300'],
                        ['skipped', 'Dilewati', replaceValidationResult.skippedCount, 'text-amber-700 dark:text-amber-400'],
                        ['error', 'Error', replaceValidationResult.errorCount, 'text-red-700 dark:text-red-400'],
                      ] as const
                    ).map(([key, label, count, activeColor]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setReplaceFilter(key)}
                        className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                          replaceFilter === key
                            ? `bg-white dark:bg-slate-900 shadow-xs ${activeColor}`
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {label} ({count})
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={resetUploadedFile}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Ganti File
                  </button>
                </div>
              </div>

              {replaceValidationResult.hasLevelingConflict && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <p>
                    Terdapat perbedaan nilai kolom <strong>Leveling (Ya / Tidak)</strong> antar baris yang akan diperbarui. Dalam 1 Kelompok Pertanyaan, seluruh soal harus seragam.
                  </p>
                </div>
              )}

              {levelingChangedFromGroup && (
                <div className="flex items-start gap-2 rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/70 dark:bg-orange-950/40 px-3.5 py-2.5 text-xs text-orange-900 dark:text-orange-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-orange-600 dark:text-orange-400" />
                  <p>
                    Baris yang diperbarui menggunakan mode{' '}
                    <strong>
                      {replaceValidationResult.resolvedGroupIsLeveled
                        ? 'Leveling = Ya (Berlevel)'
                        : 'Leveling = Tidak (Tanpa Level)'}
                    </strong>
                    . Pengaturan leveling kelompok &ldquo;{group.name}&rdquo; beserta seluruh soal di dalamnya akan diselaraskan secara konsisten.
                  </p>
                </div>
              )}

              <div className="overflow-x-auto max-h-[380px] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full min-w-[880px] border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="w-14 px-3 py-2.5 font-semibold text-center whitespace-nowrap">
                        Baris
                      </th>
                      <th className="min-w-[300px] px-3 py-2.5 font-semibold">
                        Perubahan Judul (Lama → Baru)
                      </th>
                      <th className="w-36 px-3 py-2.5 font-semibold whitespace-nowrap">
                        Tipe &amp; Level
                      </th>
                      <th className="min-w-[165px] px-3 py-2.5 font-semibold">
                        Kolom Berubah
                      </th>
                      <th className="min-w-[190px] px-3 py-2.5 font-semibold">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {visibleReplaceRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                        >
                          Tidak ada baris pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      visibleReplaceRows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={`align-top ${
                            row.status === 'error'
                              ? 'bg-red-50/35 dark:bg-red-950/30'
                              : row.status === 'skipped'
                                ? 'bg-amber-50/35 dark:bg-amber-950/25'
                                : row.status === 'update'
                                  ? 'bg-emerald-50/20 dark:bg-emerald-950/15'
                                  : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="px-3 py-2.5 text-center font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {row.rowNumber}
                          </td>
                          <td className="px-3 py-2.5 space-y-1.5">
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 break-words">
                              <span className="font-semibold text-slate-500 dark:text-slate-400">
                                Lama:{' '}
                              </span>
                              {row.oldTitle || <span className="italic">(Kosong)</span>}
                            </p>
                            {row.newTitleHtml && (
                              <div className="rounded-md border border-emerald-200/70 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/25 px-2.5 py-1.5">
                                <span className="block text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-0.5">
                                  Baru
                                </span>
                                <RichTextContent
                                  html={row.newTitleHtml}
                                  className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug"
                                />
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <p className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.rawType}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.rowIsLeveled ? row.rawLevel : 'Tanpa Level'}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-700 dark:text-slate-300">
                            {row.status === 'update' ? (
                              row.changedFields.length > 0 ? (
                                row.changedFields.join(', ')
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500">
                                  Disimpan ulang (isi sama)
                                </span>
                              )
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">-</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 space-y-1">
                            {row.status === 'update' && (
                              <div className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>Akan Diperbarui</span>
                              </div>
                            )}
                            {row.status === 'unchanged' && (
                              <p className="font-medium text-slate-500 dark:text-slate-400">
                                Tidak Diubah
                              </p>
                            )}
                            {row.status === 'skipped' && (
                              <div className="space-y-0.5 text-amber-700 dark:text-amber-400">
                                <div className="inline-flex items-center gap-1.5 font-semibold">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                  <span>Dilewati</span>
                                </div>
                                {row.warnings.map((w, i) => (
                                  <p key={i} className="text-[11px] leading-snug">
                                    {w}
                                  </p>
                                ))}
                              </div>
                            )}
                            {row.status === 'error' && (
                              <div className="space-y-0.5 text-red-700 dark:text-red-400">
                                <div className="inline-flex items-center gap-1.5 font-semibold">
                                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                  <span>Error</span>
                                </div>
                                {row.errors.map((err, i) => (
                                  <p key={i} className="text-[11px] leading-snug">
                                    {err}
                                  </p>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Bar Info File & Filter Tab */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {selectedFileName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>Sheet: {parsedWorkbook.sheetName}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{validatedRows.length} baris terbaca</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {validRows.length} valid
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span
                        className={
                          errorRows.length > 0
                            ? 'font-semibold text-red-700 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {errorRows.length} error dilewati
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('all')}
                      className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        previewFilter === 'all'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Semua ({validatedRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('valid')}
                      className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        previewFilter === 'valid'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Valid ({validRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('error')}
                      className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        previewFilter === 'error'
                          ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Error ({errorRows.length})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={resetUploadedFile}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Ganti File
                  </button>
                </div>
              </div>

              {validationResult.hasLevelingConflict && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <p>
                    Terdapat perbedaan nilai kolom <strong>Leveling (Ya / Tidak)</strong> antar baris di file Excel. Dalam 1 Kelompok Pertanyaan, seluruh soal harus seragam (semua <strong>Ya</strong> atau semua <strong>Tidak</strong>) — baris yang berbeda otomatis ditandai Error.
                  </p>
                </div>
              )}

              {levelingChangedFromGroup && (
                <div className="flex items-start gap-2 rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/70 dark:bg-orange-950/40 px-3.5 py-2.5 text-xs text-orange-900 dark:text-orange-200">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-orange-600 dark:text-orange-400" />
                  <p>
                    File Excel menggunakan mode{' '}
                    <strong>
                      {resolvedGroupIsLeveled
                        ? 'Leveling = Ya (Berlevel)'
                        : 'Leveling = Tidak (Tanpa Level)'}
                    </strong>
                    . Saat impor dikonfirmasi, pengaturan leveling kelompok &ldquo;{group.name}&rdquo; beserta seluruh soal di dalamnya akan otomatis diselaraskan secara konsisten.
                  </p>
                </div>
              )}

              {/* Tabel Pratinjau */}
              <div className="overflow-x-auto max-h-[380px] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="w-14 px-3 py-2.5 font-semibold text-center whitespace-nowrap">
                        Baris
                      </th>
                      <th className="min-w-[300px] px-3 py-2.5 font-semibold">
                        Judul &amp; Deskripsi (Pratinjau Rich-Text)
                      </th>
                      <th className="w-36 px-3 py-2.5 font-semibold whitespace-nowrap">
                        Tipe &amp; Level
                      </th>
                      <th className="min-w-[175px] px-3 py-2.5 font-semibold">
                        Mode &amp; Opsi Jawaban
                      </th>
                      <th className="w-24 px-3 py-2.5 font-semibold whitespace-nowrap">
                        Jabatan
                      </th>
                      <th className="min-w-[190px] px-3 py-2.5 font-semibold">
                        Status Validasi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                        >
                          Tidak ada baris pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      visibleRows.map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={`align-top ${
                            row.isValid
                              ? 'hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                              : 'bg-red-50/35 dark:bg-red-950/30 hover:bg-red-50/55 dark:hover:bg-red-950/45'
                          }`}
                        >
                          <td className="px-3 py-2.5 text-center font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {row.rowNumber}
                          </td>
                          <td className="px-3 py-2.5 space-y-1">
                            {row.titleHtml ? (
                              <RichTextContent
                                html={row.titleHtml}
                                className="font-semibold text-slate-900 dark:text-slate-100 text-xs leading-snug"
                              />
                            ) : (
                              <p className="italic text-slate-400 dark:text-slate-500">(Judul kosong)</p>
                            )}
                            {row.descriptionHtml && (
                              <RichTextContent
                                html={row.descriptionHtml}
                                className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400"
                              />
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <p className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.rawType}
                            </p>
                            {row.subCategorySummary && (
                              <p className="text-[11px] font-medium text-orange-700 dark:text-orange-400">
                                Dimensi: {row.subCategorySummary}
                              </p>
                            )}
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.rowIsLeveled
                                ? `Leveling: Ya · ${row.rawLevel}`
                                : 'Leveling: Tidak · Tanpa Level'}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                            <p className="break-words">{row.answerSummary}</p>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            {row.positionsSummary}
                          </td>
                          <td className="px-3 py-2.5 space-y-1">
                            {row.isValid ? (
                              <div className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>Valid</span>
                              </div>
                            ) : (
                              <div className="space-y-0.5 text-red-700 dark:text-red-400">
                                <div className="inline-flex items-center gap-1.5 font-semibold">
                                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                  <span>Error (Akan Dilewati)</span>
                                </div>
                                {row.errors.map((err, i) => (
                                  <p
                                    key={i}
                                    className="text-[11px] leading-snug text-red-600 dark:text-red-400"
                                  >
                                    {err}
                                  </p>
                                ))}
                              </div>
                            )}
                            {row.warnings.map((warn, i) => (
                              <p
                                key={i}
                                className="flex items-start gap-1 text-[11px] leading-snug text-amber-700 dark:text-amber-400"
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                                <span>{warn}</span>
                              </p>
                            ))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Footer Aksi */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 pt-3">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {mode === 'replace'
                ? parsedWorkbook
                  ? replaceValidationResult.updateCount > 0
                    ? `${replaceValidationResult.updateCount} soal akan diperbarui di "${group.name}" (${replaceValidationResult.unchangedCount} tetap, ${replaceValidationResult.skippedCount} dilewati, ${replaceValidationResult.errorCount} error).`
                    : 'Isi Kolom B minimal pada 1 baris yang cocok untuk memperbarui soal.'
                  : 'Soal yang Kolom B-nya dikosongkan tidak akan diubah.'
                : parsedWorkbook
                  ? errorRows.length > 0 && validRows.length > 0
                    ? `${validRows.length} baris valid akan ditambahkan ke "${group.name}", sedangkan ${errorRows.length} baris error akan dilewati otomatis.`
                    : validRows.length > 0
                      ? `Seluruh ${validRows.length} baris siap ditambahkan ke "${group.name}".`
                      : 'Perbaiki baris error di Excel lalu unggah ulang untuk melanjutkan impor.'
                  : 'Semua soal yang diimpor otomatis masuk ke kelompok ini.'}
            </p>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  isSubmitting ||
                  (mode === 'replace'
                    ? replaceValidationResult.updateCount === 0
                    : validRows.length === 0)
                }
                onClick={() => void handleConfirm()}
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-45 disabled:hover:bg-orange-600 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap tabular-nums"
              >
                {isSubmitting
                  ? 'Menyimpan...'
                  : mode === 'replace'
                    ? replaceValidationResult.updateCount > 0
                      ? `Perbarui ${replaceValidationResult.updateCount} Soal`
                      : 'Perbarui Soal'
                    : validRows.length > 0
                      ? `Impor ${validRows.length} Soal Valid`
                      : 'Impor Soal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
