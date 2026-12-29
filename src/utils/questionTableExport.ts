import * as XLSX from 'xlsx';
import type {
  AnswerOption,
  Position,
  Question,
  QuestionGroup,
} from '../types';
import { formatPositionCode, normalizeQuestionLevel } from './formatters';
import { stripHtmlToPlainText } from './richText';

const BASE_MAX_MANUAL_OPTIONS = 5;

export interface QuestionTemplateColumn {
  key: string;
  label: string;
  minWidthClass: string;
  align?: 'left' | 'center' | 'right';
  mono?: boolean;
  wrap?: boolean;
}

export interface QuestionTemplateTableData {
  columns: QuestionTemplateColumn[];
  headers: string[];
  rows: Array<{
    question: Question;
    cells: Array<string | number>;
  }>;
  maxOptions: number;
  hasSubCategories: boolean;
}

function getOptionLetter(index: number): string {
  return String.fromCharCode(65 + index); // 0 -> A, 1 -> B, ...
}

function computeColWidths(
  rows: Array<Array<string | number>>,
  minWidth = 14,
  maxWidth = 48
): XLSX.ColInfo[] {
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const widths: XLSX.ColInfo[] = [];
  for (let c = 0; c < colCount; c++) {
    let longest = minWidth;
    for (const r of rows) {
      const cell = r[c];
      const str = cell == null ? '' : String(cell);
      const maxLine = str
        .split(/\r?\n/)
        .reduce((m, line) => Math.max(m, line.length), 0);
      if (maxLine + 3 > longest) {
        longest = maxLine + 3;
      }
    }
    widths.push({ wch: Math.min(longest, maxWidth) });
  }
  return widths;
}

/**
 * Build headers and populated row values matching the exact "Import Soal" Excel template
 * so the inline table view and exported .xlsx are 100% consistent and re-importable.
 */
export function buildQuestionTemplateTableData(params: {
  group: Pick<
    QuestionGroup,
    'id' | 'name' | 'is_leveled' | 'enable_sub_categories' | 'sub_categories'
  >;
  questions: Question[];
  positions: Position[];
  answerOptions: AnswerOption[];
}): QuestionTemplateTableData {
  const { group, questions, positions, answerOptions } = params;
  const subCategories = group.sub_categories || [];
  const hasSubCategories =
    Boolean(group.enable_sub_categories) && subCategories.length > 0;

  const maxOptions = Math.max(
    BASE_MAX_MANUAL_OPTIONS,
    ...questions.map((q) => (q.custom_options || []).length)
  );

  const posMap = new Map(positions.map((p) => [p.id, p]));
  const answerOptMap = new Map(answerOptions.map((o) => [o.id, o]));
  const subCatMap = new Map(subCategories.map((sc) => [sc.id, sc]));

  const columns: QuestionTemplateColumn[] = [
    { key: 'title', label: 'Judul Pertanyaan *', minWidthClass: 'min-w-[210px] sm:min-w-[260px] max-w-[340px]', wrap: true },
    { key: 'description', label: 'Deskripsi / Instruksi', minWidthClass: 'min-w-[200px] sm:min-w-[240px] max-w-[340px]', wrap: true },
    { key: 'type', label: 'Tipe Pertanyaan *', minWidthClass: 'min-w-[130px]' },
    ...(hasSubCategories
      ? [{ key: 'sub_category', label: 'Sub-Kategori / Dimensi', minWidthClass: 'min-w-[140px]' }]
      : []),
    { key: 'essay_mode', label: 'Mode Essay', minWidthClass: 'min-w-[110px]', align: 'center' as const },
    { key: 'essay_sub', label: 'Sub-Pertanyaan Essay', minWidthClass: 'min-w-[240px] max-w-[340px]', wrap: true },
    { key: 'is_leveled', label: 'Leveling (Ya / Tidak)', minWidthClass: 'min-w-[120px]', align: 'center' as const },
    { key: 'level', label: 'Level Soal', minWidthClass: 'min-w-[120px]' },
    { key: 'positions', label: 'Jabatan Target (Kode)', minWidthClass: 'min-w-[150px]', mono: true },
    { key: 'notes', label: 'Catatan', minWidthClass: 'min-w-[180px] max-w-[260px]', wrap: true },
    { key: 'answer_source', label: 'Mode Sumber Jawaban', minWidthClass: 'min-w-[140px]', align: 'center' as const },
    { key: 'master_options', label: 'Master Pilihan Jawaban', minWidthClass: 'min-w-[220px] max-w-[320px]', wrap: true },
    { key: 'manual_mode', label: 'Metode Penilaian Manual', minWidthClass: 'min-w-[150px]' },
    { key: 'correct_score', label: 'Skor Jawaban Benar', minWidthClass: 'min-w-[120px]', align: 'right' as const, mono: true },
    { key: 'correct_keys', label: 'Kunci Jawaban Benar', minWidthClass: 'min-w-[130px]', align: 'center' as const, mono: true },
  ];

  for (let i = 1; i <= maxOptions; i++) {
    columns.push(
      { key: `opt_${i}`, label: `Opsi ${i}`, minWidthClass: 'min-w-[180px] max-w-[260px]', wrap: true },
      { key: `opt_score_${i}`, label: `Skor Opsi ${i}`, minWidthClass: 'min-w-[96px]', align: 'right', mono: true }
    );
  }

  const headers = columns.map((c) => c.label);

  const rows = questions.map((q) => {
    const plainTitle = stripHtmlToPlainText(q.title);
    const plainDesc = stripHtmlToPlainText(q.description);

    const subCat = q.sub_category_id ? subCatMap.get(q.sub_category_id) : undefined;
    const subCatCode = subCat ? subCat.code : '';

    const isEssay = q.type === 'Essay';
    const essayMode = isEssay
      ? q.essay_mode === 'case_study'
        ? 'Custom'
        : 'Default'
      : '';
    const essaySubQuestions =
      isEssay && q.essay_mode === 'case_study'
        ? (q.essay_sub_questions || [])
            .map((sq) => sq.prompt.trim())
            .filter(Boolean)
            .join(' || ')
        : '';

    const leveledLabel = q.is_leveled ? 'Ya' : 'Tidak';
    const normalizedLvl = q.is_leveled ? normalizeQuestionLevel(q.level) || '' : '';

    const posCodes =
      q.position_ids.length === 0 ||
      (positions.length > 1 && q.position_ids.length === positions.length)
        ? 'SEMUA'
        : q.position_ids
            .map((pid) => {
              const pos = posMap.get(pid);
              return pos ? formatPositionCode(pos, pid) : pid;
            })
            .filter(Boolean)
            .join(', ');

    const isCustom = !isEssay && q.answer_source === 'custom';
    const answerSourceLabel = isEssay ? '' : isCustom ? 'Manual' : 'Master';

    const masterOptionsText =
      !isEssay && !isCustom
        ? (q.answer_option_ids || [])
            .map((oid) => answerOptMap.get(oid)?.description?.trim() || '')
            .filter(Boolean)
            .join('; ')
        : '';

    const isKeyMode = isCustom && q.custom_scoring_mode === 'key';
    const manualModeLabel = isCustom
      ? isKeyMode
        ? 'Kunci Jawaban'
        : 'Skor Bertingkat'
      : '';
    const correctScore: string | number = isKeyMode
      ? q.custom_correct_score ?? 100
      : '';
    const customOpts = isCustom ? q.custom_options || [] : [];
    const correctKeys = isKeyMode
      ? customOpts
          .map((opt, idx) => (opt.is_correct ? getOptionLetter(idx) : ''))
          .filter(Boolean)
          .join(', ')
      : '';

    const cells: Array<string | number> = [
      plainTitle,
      plainDesc,
      q.type,
      ...(hasSubCategories ? [subCatCode] : []),
      essayMode,
      essaySubQuestions,
      leveledLabel,
      normalizedLvl,
      posCodes,
      q.notes || '',
      answerSourceLabel,
      masterOptionsText,
      manualModeLabel,
      correctScore,
      correctKeys,
    ];

    for (let i = 0; i < maxOptions; i++) {
      const opt = customOpts[i];
      if (opt) {
        cells.push(
          opt.label || '',
          isKeyMode ? '' : opt.score ?? ''
        );
      } else {
        cells.push('', '');
      }
    }

    return { question: q, cells };
  });

  return { columns, headers, rows, maxOptions, hasSubCategories };
}

/**
 * Download populated questions as an .xlsx file matching the "Template Soal" Import Soal format.
 */
export function exportQuestionsToExcel(params: {
  group: Pick<
    QuestionGroup,
    'id' | 'name' | 'is_leveled' | 'enable_sub_categories' | 'sub_categories'
  >;
  questions: Question[];
  positions: Position[];
  answerOptions: AnswerOption[];
}): string {
  const tableData = buildQuestionTemplateTableData(params);
  const aoa: Array<Array<string | number>> = [
    tableData.headers,
    ...tableData.rows.map((r) => r.cells),
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = computeColWidths(aoa, 14, 48);
  XLSX.utils.book_append_sheet(wb, ws, 'Template Soal');

  const safeName = params.group.name
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'Kelompok';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `Soal_${safeName}_${dateStamp}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
