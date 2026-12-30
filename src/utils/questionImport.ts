import * as XLSX from 'xlsx';
import type {
  AnswerOption,
  CustomOptionScoringMode,
  EssayMode,
  EssaySubQuestion,
  Position,
  Question,
  QuestionAnswerSource,
  QuestionCustomOption,
  QuestionGroup,
  QuestionLevel,
  QuestionSubCategory,
  QuestionType,
} from '../types';
import {
  formatPositionCode,
  formatPositionLabel,
  normalizeQuestionLevel,
} from './formatters';
import { stripHtmlToPlainText } from './richText';
import {
  convertExcelRichTextToSafeHtml,
  extractRawRichContentFromCell,
} from './excelRichText';
import { parseEssaySubQuestionsText } from './essayHelpers';
import { buildQuestionTemplateTableData } from './questionTableExport';
import { newUuid } from './uuid';

export interface RawImportRow {
  rowNumber: number;
  cells: Record<string, string>;
  richCells: Record<string, string>;
}

export interface ParsedWorkbookResult {
  sheetName: string;
  hasLevelColumn: boolean;
  isBulkReplaceFormat?: boolean;
  rawRows: RawImportRow[];
  error?: string;
}

export interface ParsedQuestionImportRow {
  rowNumber: number;
  rawTitle: string;
  titleHtml: string;
  descriptionHtml: string;
  rawType: string;
  subCategorySummary?: string;
  rowIsLeveled: boolean;
  rawLevel: string;
  rawAnswerSource: string;
  answerSummary: string;
  positionsSummary: string;
  question: Question | null;
  errors: string[];
  warnings: string[];
  isValid: boolean;
}

export interface QuestionImportValidationResult {
  rows: ParsedQuestionImportRow[];
  resolvedGroupIsLeveled: boolean;
  hasLevelingConflict: boolean;
}

const MAX_MANUAL_OPTIONS = 5;

const RICH_TEXT_HEADER_KEYS = new Set([
  'judul pertanyaan',
  'judul soal',
  'pertanyaan',
  'judul pertanyaan sebelumnya (aktual)',
  'judul pertanyaan sebelumnya',
  'pertanyaan sebelumnya',
  'pertanyaan lama',
  'judul pertanyaan pengganti (baru)',
  'judul pertanyaan pengganti',
  'pertanyaan pengganti',
  'pertanyaan baru',
  'deskripsi / instruksi',
  'deskripsi',
  'instruksi',
]);

const OLD_TITLE_ALIASES = [
  'judul pertanyaan sebelumnya (aktual)',
  'judul pertanyaan sebelumnya',
  'pertanyaan sebelumnya',
  'pertanyaan lama',
];

const NEW_TITLE_ALIASES = [
  'judul pertanyaan pengganti (baru)',
  'judul pertanyaan pengganti',
  'pertanyaan pengganti',
  'pertanyaan baru',
];

function sanitizeFilenameSegment(raw: string): string {
  const cleaned = (raw || 'Kelompok')
    .trim()
    .replace(/[^a-zA-Z0-9\s_-]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 40);
  return cleaned || 'Kelompok';
}

function normalizeHeaderKey(raw: string): string {
  return String(raw || '')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeQuestionType(raw: string): QuestionType | null {
  const clean = (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!clean) return null;
  if (
    clean === 'pilihan ganda' ||
    clean === 'pg' ||
    clean === 'multiple choice'
  ) {
    return 'Pilihan Ganda';
  }
  if (clean === 'essay' || clean === 'esai' || clean === 'uraian') {
    return 'Essay';
  }
  if (
    clean === 'kuesioner (4)' ||
    clean === 'kuesioner 4' ||
    clean === 'kuesioner4' ||
    clean === 'skala 4'
  ) {
    return 'Kuesioner (4)';
  }
  if (
    clean === 'kuesioner (5)' ||
    clean === 'kuesioner 5' ||
    clean === 'kuesioner5' ||
    clean === 'skala 5'
  ) {
    return 'Kuesioner (5)';
  }
  return null;
}

function parseEssayMode(raw: string): EssayMode | null {
  const clean = (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!clean) return null;
  if (clean === 'default' || clean === 'essay default' || clean === 'standar' || clean === 'biasa') {
    return 'default';
  }
  if (
    clean === 'custom' ||
    clean === 'essay custom' ||
    clean === 'case_study' ||
    clean === 'case study' ||
    clean.includes('studi kasus') ||
    clean.includes('kasus')
  ) {
    return 'case_study';
  }
  return null;
}

function parseAnswerSource(raw: string): QuestionAnswerSource | null {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return null;
  if (
    clean === 'master' ||
    clean.includes('master')
  ) {
    return 'master';
  }
  if (
    clean === 'manual' ||
    clean === 'custom' ||
    clean.includes('manual') ||
    clean.includes('per item')
  ) {
    return 'custom';
  }
  return null;
}

function parseManualScoringMode(raw: string): CustomOptionScoringMode | null {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return null;
  if (
    clean === 'key' ||
    clean.includes('kunci') ||
    clean.includes('benar')
  ) {
    return 'key';
  }
  if (
    clean === 'score' ||
    clean.includes('skor') ||
    clean.includes('bertingkat')
  ) {
    return 'score';
  }
  return null;
}

function parseFlexibleNumber(raw: string): number | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return num;
}

function parseYesNoBoolean(raw: string): boolean | null {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return null;
  if (
    clean === 'ya' ||
    clean === 'y' ||
    clean === 'yes' ||
    clean === 'true' ||
    clean === '1' ||
    clean === 'aktif' ||
    clean === 'berlevel'
  ) {
    return true;
  }
  if (
    clean === 'tidak' ||
    clean === 'tdk' ||
    clean === 't' ||
    clean === 'no' ||
    clean === 'n' ||
    clean === 'false' ||
    clean === '0' ||
    clean === 'nonaktif' ||
    clean === 'tanpa level'
  ) {
    return false;
  }
  return null;
}

function parseKeyTokenToSlot(token: string): number | null {
  const clean = token
    .trim()
    .toUpperCase()
    .replace(/^OPSI\s*/i, '')
    .replace(/^PILIHAN\s*/i, '')
    .trim();
  if (!clean) return null;
  if (/^[1-5]$/.test(clean)) {
    return Number(clean);
  }
  const letterMap: Record<string, number> = {
    A: 1,
    B: 2,
    C: 3,
    D: 4,
    E: 5,
  };
  return letterMap[clean] ?? null;
}

function getCellValue(cells: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = cells[alias];
    if (val !== undefined && val !== '') {
      return val;
    }
  }
  return '';
}

function computeColWidths(rows: unknown[][], minWidth = 14, maxWidth = 52): XLSX.ColInfo[] {
  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const widths: XLSX.ColInfo[] = [];
  for (let c = 0; c < colCount; c++) {
    let longest = minWidth;
    for (const r of rows) {
      const cell = r[c];
      const str = cell == null ? '' : String(cell);
      const firstLineLen = str
        .split(/\r?\n/)
        .reduce((m, line) => Math.max(m, line.length), 0);
      if (firstLineLen + 3 > longest) {
        longest = firstLineLen + 3;
      }
    }
    widths.push({ wch: Math.min(longest, maxWidth) });
  }
  return widths;
}

export function downloadQuestionImportTemplate(params: {
  group: Pick<
    QuestionGroup,
    'id' | 'name' | 'is_leveled' | 'enable_sub_categories' | 'sub_categories'
  >;
  positions: Position[];
  answerOptions: AnswerOption[];
  existingQuestions?: Question[];
}): string {
  const { group, positions, answerOptions, existingQuestions = [] } = params;
  const defaultIsLeveled = Boolean(group.is_leveled);
  const hasExistingQuestions = existingQuestions.length > 0;
  const subCategories = group.sub_categories || [];
  const hasSubCategories =
    Boolean(group.enable_sub_categories) && subCategories.length > 0;

  const samplePosCodes =
    positions.length > 0
      ? positions
          .slice(0, Math.min(3, positions.length))
          .map((p) => formatPositionCode(p))
          .filter(Boolean)
          .join(', ')
      : 'SEMUA';

  const sampleMasterOptions =
    answerOptions.length > 0
      ? answerOptions
          .slice(0, Math.min(4, answerOptions.length))
          .map((o) => o.description.trim())
          .filter(Boolean)
          .join('; ')
      : 'Sangat Kurang; Kurang; Baik; Sangat Baik';

  const headers: string[] = [
    'Judul Pertanyaan *',
    'Deskripsi / Instruksi',
    'Tipe Pertanyaan *',
    ...(hasSubCategories ? ['Sub-Kategori / Dimensi'] : []),
    'Mode Essay',
    'Sub-Pertanyaan Essay',
    'Leveling (Ya / Tidak)',
    'Level Soal',
    'Jabatan Target (Kode)',
    'Catatan',
    'Mode Sumber Jawaban',
    'Master Pilihan Jawaban',
    'Metode Penilaian Manual',
    'Skor Jawaban Benar',
    'Kunci Jawaban Benar',
    'Opsi 1',
    'Skor Opsi 1',
    'Opsi 2',
    'Skor Opsi 2',
    'Opsi 3',
    'Skor Opsi 3',
    'Opsi 4',
    'Skor Opsi 4',
    'Opsi 5',
    'Skor Opsi 5',
  ];

  const buildRow = (data: {
    title: string;
    description: string;
    type: QuestionType;
    subCategoryCode?: string;
    essayMode?: string;
    essaySubQuestions?: string;
    level: QuestionLevel;
    positions: string;
    notes: string;
    answerSource: string;
    masterOptions: string;
    manualMode: string;
    correctScore: string | number;
    correctKeys: string;
    options: Array<{ text: string; score: string | number }>;
  }): Array<string | number> => {
    const row: Array<string | number> = [
      data.title,
      data.description,
      data.type,
      ...(hasSubCategories ? [data.subCategoryCode || ''] : []),
      data.essayMode || '',
      data.essaySubQuestions || '',
      defaultIsLeveled ? 'Ya' : 'Tidak',
      defaultIsLeveled ? data.level : '',
      data.positions,
      data.notes,
      data.answerSource,
      data.masterOptions,
      data.manualMode,
      data.correctScore,
      data.correctKeys,
    ];
    for (let i = 0; i < MAX_MANUAL_OPTIONS; i++) {
      const opt = data.options[i];
      row.push(opt ? opt.text : '', opt ? opt.score : '');
    }
    return row;
  };

  const sampleSub1 = subCategories[0]?.code || '';
  const sampleSub2 = subCategories[1]?.code || sampleSub1;
  const sampleSub3 = subCategories[2]?.code || sampleSub1;

  const actualTableData = hasExistingQuestions
    ? buildQuestionTemplateTableData({
        group,
        questions: existingQuestions,
        positions,
        answerOptions,
      })
    : null;

  const templateSheetRows: Array<Array<string | number>> = actualTableData
    ? [actualTableData.headers, ...actualTableData.rows.map((r) => r.cells)]
    : [
    headers,
    buildRow({
      title: '[CONTOH] **Penanganan Komplain Pelanggan** di Area Toko',
      description:
        'Pelanggan mengeluhkan __ukuran produk tidak sesuai__ setelah transaksi selesai.\nPerhatikan alur berikut (*sesuai SOP Layanan*):\n1. Dengarkan keluhan pelanggan dengan tenang\n2. Cek struk pembelian dan ketersediaan stok\n3. Tawarkan solusi sesuai [Panduan SOP Toko](https://donatello.co.id)',
      type: 'Pilihan Ganda',
      subCategoryCode: sampleSub1,
      level: 'Menengah',
      positions: samplePosCodes,
      notes: 'Contoh Manual Kunci Jawaban + Rich-Text (Bold, Underline, Italic, Numbered List, Link)',
      answerSource: 'Manual',
      masterOptions: '',
      manualMode: 'Kunci Jawaban',
      correctScore: 100,
      correctKeys: 'B',
      options: [
        { text: 'Menyalahkan pelanggan karena tidak memeriksa struk', score: '' },
        { text: 'Mendengarkan dengan tenang, meminta maaf, lalu mengecek struk dan ketersediaan stok sesuai SOP', score: '' },
        { text: 'Meminta pelanggan datang kembali keesokan harinya tanpa mencatat keluhan', score: '' },
        { text: 'Mengabaikan keluhan dan melanjutkan merapikan display', score: '' },
      ],
    }),
    buildRow({
      title: '[CONTOH] **Tingkat Inisiatif** Menjaga Kebersihan Area Kerja',
      description:
        'Pilih deskripsi perilaku yang paling mencerminkan kebiasaan kerja sehari-hari:\n- Area display selalu **rapi dan bebas debu**\n- Area kasir & gudang tertata *sesuai standar*\n- Konsisten melaksanakan jadwal piket',
      type: 'Kuesioner (4)',
      subCategoryCode: sampleSub2,
      level: 'Menengah-Sulit',
      positions: 'SEMUA',
      notes: 'Contoh Manual Skor Bertingkat + Rich-Text (Bold, Italic, Bullet List)',
      answerSource: 'Manual',
      masterOptions: '',
      manualMode: 'Skor Bertingkat',
      correctScore: '',
      correctKeys: '',
      options: [
        { text: 'Tidak pernah merapikan area kerja meski sudah diingatkan', score: 1 },
        { text: 'Merapikan area kerja hanya ketika diminta atasan', score: 2 },
        { text: 'Rutin merapikan area kerja sesuai jadwal piket', score: 3 },
        { text: 'Proaktif menjaga kebersihan area kerja dan mengajak rekan tim disiplin', score: 4 },
      ],
    }),
    buildRow({
      title: '[CONTOH] **Ketelitian Pengecekan Stok** dan Dokumen Harian',
      description:
        'Nilai ketelitian karyawan saat mencocokkan fisik barang dengan laporan harian (*skala dari Master Pilihan Jawaban*).',
      type: 'Kuesioner (4)',
      subCategoryCode: sampleSub3,
      level: 'Sulit',
      positions: 'SEMUA',
      notes: 'Contoh soal menggunakan Master Pilihan Jawaban',
      answerSource: 'Master',
      masterOptions: sampleMasterOptions,
      manualMode: '',
      correctScore: '',
      correctKeys: '',
      options: [],
    }),
    buildRow({
      title: '[CONTOH] Usulan Perbaikan __Layanan Pelanggan__ di Toko',
      description:
        'Tuliskan minimal **2 langkah konkret** yang dapat meningkatkan kenyamanan pelanggan:\n- Fokus pada kecepatan layanan\n- Fokus pada kerapihan dan keramahan tim',
      type: 'Essay',
      subCategoryCode: '',
      essayMode: 'Default',
      essaySubQuestions: '',
      level: 'Menengah',
      positions: 'SEMUA',
      notes: 'Contoh Essay Default (1 narasi + 1 kolom jawaban)',
      answerSource: '',
      masterOptions: '',
      manualMode: '',
      correctScore: '',
      correctKeys: '',
      options: [],
    }),
    buildRow({
      title: '[CONTOH] **Case Study** – Operational Crisis & Leadership Under Pressure',
      description:
        '**Situasi:**\nPada hari Sabtu toko sedang ramai karena program promosi. Di waktu bersamaan kasir mengalami kendala sistem POS, gudang menemukan selisih barang, dan pelanggan mengeluh di media sosial.',
      type: 'Essay',
      subCategoryCode: sampleSub1,
      essayMode: 'Custom',
      essaySubQuestions:
        'Bagaimana Anda mengidentifikasi tingkat kepentingan setiap masalah? || Masalah mana yang harus ditangani langsung dan mana yang didelegasikan? || Bagaimana Anda menjaga operasional tetap berjalan?',
      level: 'Sulit',
      positions: 'SEMUA',
      notes: 'Contoh Essay Custom (Studi Kasus): 1 narasi + sub-pertanyaan dipisah tanda || atau baris baru (Alt+Enter)',
      answerSource: '',
      masterOptions: '',
      manualMode: '',
      correctScore: '',
      correctKeys: '',
      options: [],
    }),
  ];

  const guideRows: Array<Array<string>> = [
    ['PANDUAN PENGISIAN TEMPLATE IMPORT SOAL'],
    ['Kelompok Pertanyaan', group.name],
    [
      'Mode Leveling Grup Saat Ini',
      defaultIsLeveled
        ? 'Berlevel (Ya) — contoh terisi "Ya" & Level Soal'
        : 'Tanpa Level (Tidak) — contoh terisi "Tidak" & Level Soal kosong (ubah ke "Ya" jika ingin mengaktifkan leveling grup ini)',
    ],
    [
      'Catatan Penting',
      hasExistingQuestions
        ? `Sheet "Template Soal" sudah berisi ${existingQuestions.length} soal aktual dari kelompok ini sebagai contoh pengisian. Hapus baris soal yang sudah ada sebelum mengunggah file agar tidak terimpor ganda.`
        : 'Hapus atau timpa 5 baris [CONTOH] pada sheet "Template Soal" sebelum mengunggah file.',
    ],
    [],
    ['A. ATURAN KOLOM TEMPLATE SOAL'],
    ['Nama Kolom', 'Wajib / Opsional', 'Nilai Valid & Aturan Pengisian'],
    [
      'Judul Pertanyaan *',
      'Wajib',
      'Teks pokok pertanyaan. Mendukung format Rich-Text (lihat Bagian B di bawah). Tidak boleh kosong.',
    ],
    [
      'Deskripsi / Instruksi',
      'Opsional',
      'Penjelasan tambahan, studi kasus, atau poin instruksi. Mendukung penuh format Rich-Text (lihat Bagian B di bawah).',
    ],
    [
      'Tipe Pertanyaan *',
      'Wajib',
      'Salah satu dari: Pilihan Ganda | Essay | Kuesioner (4) | Kuesioner (5)',
    ],
    ...(hasSubCategories
      ? [
          [
            'Sub-Kategori / Dimensi',
            'Opsional / Disarankan untuk Psikotest',
            `Isi Kode atau Nama Dimensi dari sheet "Referensi Master" (contoh: ${subCategories.map((s) => s.code).join(', ')}). Boleh dikosongkan untuk soal Essay/Studi Kasus yang dinilai terpisah.`,
          ],
        ]
      : []),
    [
      'Mode Essay',
      'Opsional (khusus Tipe = Essay)',
      'Isi "Default" (1 soal + 1 kolom jawaban) atau "Custom" / "Studi Kasus" (1 narasi + beberapa sub-pertanyaan). Kosongkan bila bukan Essay atau memakai template lama.',
    ],
    [
      'Sub-Pertanyaan Essay',
      'Wajib jika Mode Essay = Custom',
      'Tulis seluruh sub-pertanyaan dalam 1 sel baris yang sama, dipisahkan tanda "||" atau baris baru (Alt+Enter). Contoh: Pertanyaan 1? || Pertanyaan 2? || Pertanyaan 3?. Minimal 2 sub-pertanyaan.',
    ],
    [
      'Leveling (Ya / Tidak)',
      'Opsional (default ikut grup)',
      'Isi "Ya" jika kelompok soal ini memakai Level, atau "Tidak" jika Tanpa Level. Wajib konsisten untuk seluruh baris dalam 1 file (Ya semua atau Tidak semua) karena berlaku seragam untuk 1 Kelompok Pertanyaan.',
    ],
    [
      'Level Soal',
      'Wajib jika Leveling = Ya',
      'Salah satu dari: Menengah | Menengah-Sulit | Sulit. Kosongkan jika Leveling = Tidak.',
    ],
    [
      'Jabatan Target (Kode)',
      'Opsional',
      'Kode jabatan dipisah koma (mis. SA, GUD, KAS). Ketik SEMUA atau biarkan kosong agar berlaku untuk semua jabatan. Lihat daftar kode di sheet "Referensi Master".',
    ],
    [
      'Catatan',
      'Opsional',
      'Catatan internal admin (tidak memengaruhi skor).',
    ],
    [
      'Mode Sumber Jawaban',
      'Wajib (kecuali Essay)',
      'Isi "Master" (ambil dari Master Pilihan Jawaban) atau "Manual" (Set Jawaban per Item). Kosongkan jika Tipe = Essay.',
    ],
    [
      'Master Pilihan Jawaban',
      'Wajib jika Mode = Master',
      'Salin teks deskripsi opsi dari sheet "Referensi Master", pisahkan antar opsi dengan tanda titik koma (;). Contoh: 1 - Kurang; 2 - Cukup; 3 - Baik; 4 - Sangat Baik',
    ],
    [
      'Metode Penilaian Manual',
      'Wajib jika Mode = Manual',
      'Isi "Skor Bertingkat" (tiap opsi punya skor sendiri) atau "Kunci Jawaban" (opsi benar mendapat Skor Jawaban Benar, opsi salah mendapat 0).',
    ],
    [
      'Skor Jawaban Benar',
      'Khusus Manual - Kunci Jawaban',
      'Angka lebih dari 0 (default 100 jika dikosongkan).',
    ],
    [
      'Kunci Jawaban Benar',
      'Wajib jika Manual - Kunci Jawaban',
      'Tulis nomor opsi (1-5) atau huruf (A-E). Jika lebih dari satu kunci benar, pisahkan dengan koma (mis. 1, 3 atau A, C).',
    ],
    [
      'Opsi 1 s.d. Opsi 5',
      'Wajib min. 2 opsi jika Mode = Manual',
      'Isi teks jawaban untuk tiap opsi (minimal 2 opsi, maksimal 5 opsi). Opsi yang tidak dipakai dibiarkan kosong.',
    ],
    [
      'Skor Opsi 1 s.d. Skor Opsi 5',
      'Wajib jika Manual - Skor Bertingkat',
      'Isi angka skor untuk setiap opsi yang terisi. Pada mode "Kunci Jawaban", kolom skor opsi boleh dikosongkan karena skor diisi otomatis.',
    ],
    [],
    ['B. PANDUAN FORMAT RICH-TEXT (BERLAKU UNTUK "JUDUL PERTANYAAN" & "DESKRIPSI / INSTRUKSI")'],
    [
      'Fitur Rich-Text Portal',
      'Cara 1: Simbol Ringkas (Disarankan)',
      'Cara 2: Tag HTML & Format Asli Excel',
    ],
    [
      'Tebal (Bold)',
      '**teks tebal**',
      'HTML: <b>teks tebal</b>  |  Excel: blok kata di dalam sel lalu tekan Ctrl+B',
    ],
    [
      'Miring (Italic)',
      '*teks miring*',
      'HTML: <i>teks miring</i>  |  Excel: blok kata di dalam sel lalu tekan Ctrl+I',
    ],
    [
      'Garis Bawah (Underline)',
      '__teks garis bawah__ (garis bawah ganda; underscore tunggal seperti SOP_TOKO aman tidak berubah)',
      'HTML: <u>teks garis bawah</u>  |  Excel: blok kata di dalam sel lalu tekan Ctrl+U',
    ],
    [
      'Bullet List (Daftar Poin)',
      'Awali tiap baris dengan "- " atau "• " (gunakan Alt+Enter di Excel untuk baris baru di dalam sel yang sama)',
      'HTML: <ul><li>Poin 1</li><li>Poin 2</li></ul>',
    ],
    [
      'Numbered List (Daftar Bernomor)',
      'Awali tiap baris dengan "1. ", "2. ", dst. (gunakan Alt+Enter di Excel untuk baris baru di dalam sel yang sama)',
      'HTML: <ol><li>Langkah 1</li><li>Langkah 2</li></ol>',
    ],
    [
      'Link / Tautan',
      '[Teks Tautan](https://contoh.com) atau tulis langsung URL https://contoh.com',
      'HTML: <a href="https://contoh.com">Teks Tautan</a>  |  Excel: Insert Hyperlink pada sel',
    ],
    [
      'Ganti Baris / Paragraf',
      'Tekan Alt+Enter (Windows) atau Option+Enter (Mac) di dalam sel Excel. Baris kosong memisahkan paragraf.',
      'HTML: <br> atau <p>Paragraf</p>',
    ],
  ];

  const refRows: Array<Array<string | number>> = [
    ...(hasSubCategories
      ? [
          ['REFERENSI SUB-KATEGORI / DIMENSI SOAL (Salin Kode ke Kolom "Sub-Kategori / Dimensi")'],
          ['Kode Dimensi', 'Nama Lengkap Dimensi / Sub-Kategori'],
          ...subCategories.map((sc) => [sc.code, sc.name]),
          [],
        ]
      : []),
    ['REFERENSI KODE JABATAN (Salin Kode ke Kolom "Jabatan Target")'],
    ['Kode Jabatan', 'Nama Lengkap Jabatan'],
    ...(positions.length > 0
      ? positions.map((p) => [formatPositionCode(p), formatPositionLabel(p)])
      : [['(Belum ada data jabatan di Konfigurasi)', '']]),
    [],
    ['REFERENSI MASTER PILIHAN JAWABAN (Salin Deskripsi ke Kolom "Master Pilihan Jawaban", pisahkan dengan ";")'],
    ['Deskripsi Pilihan Jawaban', 'Nilai Skor'],
    ...(answerOptions.length > 0
      ? answerOptions.map((opt) => [opt.description, opt.score])
      : [['(Belum ada data di Master Pilihan Jawaban)', '']]),
  ];

  const wb = XLSX.utils.book_new();

  const wsTemplate = XLSX.utils.aoa_to_sheet(templateSheetRows);
  wsTemplate['!cols'] = computeColWidths(templateSheetRows, 16, 48);
  XLSX.utils.book_append_sheet(wb, wsTemplate, 'Template Soal');

  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 34 }, { wch: 48 }, { wch: 76 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan Pengisian');

  const wsRef = XLSX.utils.aoa_to_sheet(refRows);
  wsRef['!cols'] = [{ wch: 46 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(wb, wsRef, 'Referensi Master');

  const filename = `Template_Soal_${sanitizeFilenameSegment(group.name)}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function parseQuestionImportWorkbook(
  fileBuffer: ArrayBuffer
): ParsedWorkbookResult {
  try {
    const workbook = XLSX.read(fileBuffer, {
      type: 'array',
      cellHTML: true,
      cellText: true,
    });
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      return {
        sheetName: '',
        hasLevelColumn: false,
        rawRows: [],
        error: 'File Excel tidak memiliki sheet yang dapat dibaca.',
      };
    }

    const preferredSheet =
      workbook.SheetNames.find(
        (name) => name.trim().toLowerCase() === 'template soal'
      ) ||
      workbook.SheetNames.find((name) => {
        const lower = name.trim().toLowerCase();
        return !lower.includes('panduan') && !lower.includes('referensi');
      }) ||
      workbook.SheetNames[0];

    const sheet = workbook.Sheets[preferredSheet];
    if (!sheet || !sheet['!ref']) {
      return {
        sheetName: preferredSheet,
        hasLevelColumn: false,
        rawRows: [],
        error: 'Sheet kosong. Silakan isi data soal menggunakan template yang disediakan.',
      };
    }

    const range = XLSX.utils.decode_range(sheet['!ref']);

    const readPlainCell = (r: number, c: number): string => {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      if (!cell) return '';
      if (typeof cell.w === 'string' && cell.w.length > 0) return cell.w.trim();
      return cell.v == null ? '' : String(cell.v).trim();
    };

    // Locate header row (normally row 0, but tolerate leading title rows if user shifted it)
    let headerRowIndex = -1;
    let isBulkReplaceFormat = false;
    const maxHeaderScan = Math.min(range.e.r, range.s.r + 5);
    for (let r = range.s.r; r <= maxHeaderScan; r++) {
      let foundHeader = false;
      let rowHasOld = false;
      let rowHasNew = false;
      for (let c = range.s.c; c <= range.e.c; c++) {
        const h = normalizeHeaderKey(readPlainCell(r, c));
        if (OLD_TITLE_ALIASES.includes(h)) {
          rowHasOld = true;
          foundHeader = true;
        }
        if (NEW_TITLE_ALIASES.includes(h)) {
          rowHasNew = true;
          foundHeader = true;
        }
        if (
          h === 'judul pertanyaan' ||
          h === 'judul soal' ||
          h === 'pertanyaan'
        ) {
          foundHeader = true;
        }
      }
      if (foundHeader) {
        headerRowIndex = r;
        isBulkReplaceFormat = rowHasOld && rowHasNew;
        break;
      }
    }

    if (headerRowIndex === -1) {
      return {
        sheetName: preferredSheet,
        hasLevelColumn: false,
        isBulkReplaceFormat: false,
        rawRows: [],
        error:
          'Header kolom "Judul Pertanyaan" (atau "Judul Pertanyaan Sebelumnya (Aktual)" & "Judul Pertanyaan Pengganti (Baru)") tidak ditemukan. Pastikan menggunakan Template Excel dari tombol Unduh Template.',
      };
    }

    const colHeaderMap: Array<{ col: number; key: string }> = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const key = normalizeHeaderKey(readPlainCell(headerRowIndex, c));
      if (key) {
        colHeaderMap.push({ col: c, key });
      }
    }

    const hasLevelColumn = colHeaderMap.some(
      ({ key }) =>
        key === 'level soal' || key === 'level' || key === 'level pertanyaan'
    );

    const rawRows: RawImportRow[] = [];
    for (let r = headerRowIndex + 1; r <= range.e.r; r++) {
      const cells: Record<string, string> = {};
      const richCells: Record<string, string> = {};
      let hasAnyContent = false;

      for (const { col, key } of colHeaderMap) {
        const addr = XLSX.utils.encode_cell({ r, c: col });
        const cellObj = sheet[addr] as XLSX.CellObject | undefined;
        const plainVal = readPlainCell(r, col);
        if (plainVal) hasAnyContent = true;
        cells[key] = plainVal;

        if (RICH_TEXT_HEADER_KEYS.has(key)) {
          const richVal = extractRawRichContentFromCell(cellObj);
          if (richVal) hasAnyContent = true;
          richCells[key] = richVal || plainVal;
        }
      }

      if (!hasAnyContent) continue;
      rawRows.push({
        rowNumber: r + 1, // 1-based Excel row index
        cells,
        richCells,
      });
    }

    if (rawRows.length === 0) {
      return {
        sheetName: preferredSheet,
        hasLevelColumn,
        rawRows: [],
        error: 'Tidak ada baris soal yang terisi di bawah baris header.',
      };
    }

    return {
      sheetName: preferredSheet,
      hasLevelColumn,
      isBulkReplaceFormat,
      rawRows,
    };
  } catch {
    return {
      sheetName: '',
      hasLevelColumn: false,
      rawRows: [],
      error: 'Gagal membaca file. Pastikan file berformat Excel (.xlsx atau .xls) yang valid.',
    };
  }
}

export function validateImportedQuestionRows(params: {
  rawRows: RawImportRow[];
  groupId: string;
  defaultIsLeveled: boolean;
  enableSubCategories?: boolean;
  subCategories?: QuestionSubCategory[];
  positions: Position[];
  answerOptions: AnswerOption[];
  existingQuestionsInGroup: Question[];
}): QuestionImportValidationResult {
  const {
    rawRows,
    groupId,
    defaultIsLeveled,
    enableSubCategories = false,
    subCategories = [],
    positions,
    answerOptions,
    existingQuestionsInGroup,
  } = params;

  // Determine the consistent group leveling mode from the Excel rows
  // (first explicitly resolved row wins as the group target; conflicting rows are flagged as error)
  let anchorIsLeveled: boolean | null = null;
  let anchorRowNumber: number | null = null;
  let hasLevelingConflict = false;

  const rowLevelingDecisions = rawRows.map((row) => {
    const rawLeveling = getCellValue(row.cells, [
      'leveling (ya / tidak)',
      'leveling (ya/tidak)',
      'leveling',
      'aktifkan level pertanyaan',
      'aktifkan level',
      'gunakan level',
    ]);
    const rawLevel = getCellValue(row.cells, [
      'level soal',
      'level pertanyaan',
      'level',
    ]);

    let parsedLeveling: boolean | null = null;
    let levelingParseError: string | null = null;

    if (rawLeveling) {
      parsedLeveling = parseYesNoBoolean(rawLeveling);
      if (parsedLeveling === null) {
        levelingParseError = `Nilai Leveling "${rawLeveling}" tidak valid (gunakan: Ya atau Tidak).`;
      }
    } else if (rawLevel) {
      // If Leveling column left blank/omitted but Level Soal is filled, infer Ya
      parsedLeveling = true;
    } else {
      parsedLeveling = defaultIsLeveled;
    }

    if (parsedLeveling !== null) {
      if (anchorIsLeveled === null) {
        anchorIsLeveled = parsedLeveling;
        anchorRowNumber = row.rowNumber;
      } else if (parsedLeveling !== anchorIsLeveled) {
        hasLevelingConflict = true;
      }
    }

    return {
      rawLeveling,
      parsedLeveling,
      levelingParseError,
    };
  });

  const resolvedGroupIsLeveled =
    anchorIsLeveled !== null ? anchorIsLeveled : defaultIsLeveled;

  const existingTitleSet = new Set(
    existingQuestionsInGroup
      .map((q) => stripHtmlToPlainText(q.title).trim().toLowerCase())
      .filter(Boolean)
  );
  const seenFileTitles = new Map<string, number>();

  // Build position lookup maps
  const posByKey = new Map<string, Position>();
  for (const pos of positions) {
    const code = formatPositionCode(pos).trim().toLowerCase();
    const rawCode = (pos.code || '').trim().toLowerCase();
    const name = pos.name.trim().toLowerCase();
    const full = formatPositionLabel(pos).trim().toLowerCase();
    if (code) posByKey.set(code, pos);
    if (rawCode) posByKey.set(rawCode, pos);
    if (name) posByKey.set(name, pos);
    if (full) posByKey.set(full, pos);
    posByKey.set(pos.id.trim().toLowerCase(), pos);
  }

  // Build master answer option lookup maps
  const masterOptByKey = new Map<string, AnswerOption>();
  for (const opt of answerOptions) {
    const desc = opt.description.trim().toLowerCase();
    if (desc) masterOptByKey.set(desc, opt);
    masterOptByKey.set(`${desc} (${opt.score})`, opt);
    masterOptByKey.set(`${desc} - ${opt.score}`, opt);
    masterOptByKey.set(opt.id.trim().toLowerCase(), opt);
  }

  // Build sub-category lookup maps
  const subCatByKey = new Map<string, QuestionSubCategory>();
  for (const sc of subCategories) {
    const code = sc.code.trim().toLowerCase();
    const name = sc.name.trim().toLowerCase();
    if (code) subCatByKey.set(code, sc);
    if (name) subCatByKey.set(name, sc);
    if (code && name) {
      subCatByKey.set(`${code} - ${name}`, sc);
      subCatByKey.set(`${code} — ${name}`, sc);
      subCatByKey.set(`${code} (${name})`, sc);
    }
    subCatByKey.set(sc.id.trim().toLowerCase(), sc);
  }

  const rows = rawRows.map((row, rowIdx) => {
    const { cells, richCells, rowNumber } = row;
    const levelingDecision = rowLevelingDecisions[rowIdx];
    const errors: string[] = [];
    const warnings: string[] = [];

    const rawTitleSource =
      getCellValue(richCells || cells, [
        'judul pertanyaan',
        'judul soal',
        'pertanyaan',
      ]) ||
      getCellValue(cells, ['judul pertanyaan', 'judul soal', 'pertanyaan']);
    const rawDescriptionSource =
      getCellValue(richCells || cells, [
        'deskripsi / instruksi',
        'deskripsi',
        'instruksi',
      ]) ||
      getCellValue(cells, ['deskripsi / instruksi', 'deskripsi', 'instruksi']);

    const titleHtml = convertExcelRichTextToSafeHtml(rawTitleSource);
    const descriptionHtml = convertExcelRichTextToSafeHtml(rawDescriptionSource);
    const plainTitle = stripHtmlToPlainText(titleHtml);

    const rawType = getCellValue(cells, [
      'tipe pertanyaan',
      'tipe soal',
      'tipe',
    ]);
    const rawSubCategory = getCellValue(cells, [
      'sub-kategori / dimensi',
      'sub-kategori',
      'sub kategori',
      'dimensi',
      'kategori dimensi',
    ]);
    const rawEssayMode = getCellValue(cells, [
      'mode essay',
      'tipe essay',
      'jenis essay',
    ]);
    const rawEssaySubQuestions = getCellValue(cells, [
      'sub-pertanyaan essay',
      'sub pertanyaan essay',
      'sub-pertanyaan studi kasus',
      'sub pertanyaan',
    ]);
    const rawLevel = getCellValue(cells, [
      'level soal',
      'level pertanyaan',
      'level',
    ]);
    const rawPositions = getCellValue(cells, [
      'jabatan target (kode)',
      'jabatan target',
      'diterapkan ke jabatan',
      'jabatan',
    ]);
    const rawNotes = getCellValue(cells, ['catatan', 'notes']);
    const rawAnswerSource = getCellValue(cells, [
      'mode sumber jawaban',
      'sumber jawaban',
    ]);
    const rawMasterOptions = getCellValue(cells, [
      'master pilihan jawaban',
      'pilihan jawaban master',
      'pilihan jawaban',
    ]);
    const rawManualMode = getCellValue(cells, [
      'metode penilaian manual',
      'metode penilaian opsi',
      'metode penilaian',
    ]);
    const rawCorrectScore = getCellValue(cells, [
      'skor jawaban benar',
      'skor benar',
    ]);
    const rawCorrectKeys = getCellValue(cells, [
      'kunci jawaban benar',
      'kunci jawaban',
      'kunci',
    ]);

    // 1. Validate Title (check plain text so empty formatting tags fail properly & duplicates ignore formatting)
    if (!plainTitle) {
      errors.push('Judul Pertanyaan wajib diisi.');
    } else {
      if (plainTitle.toUpperCase().startsWith('[CONTOH]')) {
        warnings.push('Judul masih berawalan [CONTOH] — pastikan bukan baris contoh template.');
      }
      const normTitle = plainTitle.trim().toLowerCase();
      if (existingTitleSet.has(normTitle)) {
        warnings.push('Judul soal serupa sudah ada di kelompok ini.');
      } else if (seenFileTitles.has(normTitle)) {
        warnings.push(
          `Judul sama dengan baris ${seenFileTitles.get(normTitle)} di file ini.`
        );
      } else {
        seenFileTitles.set(normTitle, rowNumber);
      }
    }

    // 2. Validate Type
    const resolvedType = normalizeQuestionType(rawType);
    if (!resolvedType) {
      errors.push(
        rawType
          ? `Tipe Pertanyaan "${rawType}" tidak dikenali (gunakan: Pilihan Ganda, Essay, Kuesioner (4), atau Kuesioner (5)).`
          : 'Tipe Pertanyaan wajib diisi.'
      );
    }

    // 2b. Validate Sub-Category / Dimension (when enabled on group)
    let resolvedSubCategoryId: string | null = null;
    let subCategorySummary: string | undefined = undefined;
    if (enableSubCategories && subCategories.length > 0) {
      const trimmedSub = rawSubCategory.trim();
      if (trimmedSub) {
        const matchedSub = subCatByKey.get(trimmedSub.toLowerCase());
        if (!matchedSub) {
          errors.push(
            `Sub-Kategori "${trimmedSub}" tidak ditemukan pada kelompok ini (cek sheet Referensi Master).`
          );
          subCategorySummary = trimmedSub;
        } else {
          resolvedSubCategoryId = matchedSub.id;
          subCategorySummary = `${matchedSub.code} · ${matchedSub.name}`;
        }
      } else {
        subCategorySummary =
          resolvedType === 'Essay'
            ? 'Tanpa Dimensi (Essay Terpisah)'
            : 'Belum Diisi';
        if (resolvedType && resolvedType !== 'Essay') {
          warnings.push(
            'Sub-Kategori belum diisi — soal tidak akan dihitung ke rata-rata dimensi mana pun.'
          );
        }
      }
    }

    // 3. Validate Leveling (Ya / Tidak) & Level Soal consistently across the group
    if (levelingDecision.levelingParseError) {
      errors.push(levelingDecision.levelingParseError);
    }
    const rowIsLeveled =
      levelingDecision.parsedLeveling !== null
        ? levelingDecision.parsedLeveling
        : resolvedGroupIsLeveled;

    if (
      levelingDecision.parsedLeveling !== null &&
      anchorIsLeveled !== null &&
      levelingDecision.parsedLeveling !== anchorIsLeveled
    ) {
      errors.push(
        `Kolom Leveling harus konsisten dalam 1 kelompok (baris ${anchorRowNumber} menggunakan "${anchorIsLeveled ? 'Ya' : 'Tidak'}", baris ini diisi "${levelingDecision.parsedLeveling ? 'Ya' : 'Tidak'}").`
      );
    }

    let resolvedLevel: QuestionLevel | undefined = undefined;
    if (rowIsLeveled) {
      const normalizedLvl = normalizeQuestionLevel(rawLevel);
      if (!normalizedLvl) {
        errors.push(
          rawLevel
            ? `Level Soal "${rawLevel}" tidak valid (gunakan: Menengah, Menengah-Sulit, atau Sulit).`
            : 'Level Soal wajib diisi (Menengah / Menengah-Sulit / Sulit) ketika Leveling = Ya.'
        );
      } else {
        resolvedLevel = normalizedLvl;
      }
    }

    // 4. Validate Positions
    let resolvedPositionIds: string[] = [];
    let positionsSummary = 'Semua Jabatan';
    const trimmedPos = rawPositions.trim();
    if (!trimmedPos || /^(semua|all|\*)$/i.test(trimmedPos)) {
      resolvedPositionIds = positions.map((p) => p.id);
      positionsSummary =
        positions.length > 0 ? `Semua (${positions.length})` : '-';
    } else {
      const tokens = trimmedPos
        .split(/[,;\n]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const matchedIds: string[] = [];
      const matchedCodes: string[] = [];
      const unknownCodes: string[] = [];
      for (const tok of tokens) {
        const found = posByKey.get(tok.toLowerCase());
        if (found) {
          if (!matchedIds.includes(found.id)) {
            matchedIds.push(found.id);
            matchedCodes.push(formatPositionCode(found));
          }
        } else {
          unknownCodes.push(tok);
        }
      }
      if (unknownCodes.length > 0) {
        errors.push(
          `Kode jabatan tidak ditemukan di Master: ${unknownCodes.join(', ')}.`
        );
      }
      resolvedPositionIds = matchedIds;
      positionsSummary = matchedCodes.join(', ') || '-';
    }

    // 5. Extract Manual Option Slots (1..5)
    const optionSlots: Array<{ slot: number; text: string; rawScore: string }> = [];
    for (let i = 1; i <= MAX_MANUAL_OPTIONS; i++) {
      const optText = getCellValue(cells, [`opsi ${i}`, `pilihan ${i}`, `jawaban ${i}`]);
      const optScore = getCellValue(cells, [`skor opsi ${i}`, `nilai opsi ${i}`, `skor ${i}`]);
      if (optText) {
        optionSlots.push({ slot: i, text: optText, rawScore: optScore });
      }
    }

    // 6. Validate Answer Source & Options
    let resolvedAnswerSource: QuestionAnswerSource = 'master';
    let resolvedMasterIds: string[] = [];
    let resolvedScoringMode: CustomOptionScoringMode | undefined = undefined;
    let resolvedCorrectScore: number | undefined = undefined;
    let resolvedCustomOptions: QuestionCustomOption[] = [];
    let answerSummary = '-';

    let resolvedEssayMode: EssayMode = 'default';
    let resolvedEssaySubQuestions: EssaySubQuestion[] = [];

    if (resolvedType === 'Essay') {
      resolvedAnswerSource = 'master';
      const parsedEssayMode = parseEssayMode(rawEssayMode);
      if (rawEssayMode && !parsedEssayMode) {
        errors.push(
          `Mode Essay "${rawEssayMode}" tidak valid (gunakan: Default atau Custom / Studi Kasus).`
        );
      }
      const parsedPrompts = parseEssaySubQuestionsText(rawEssaySubQuestions);
      if (parsedEssayMode === 'case_study' || (!rawEssayMode && parsedPrompts.length > 0)) {
        resolvedEssayMode = 'case_study';
        if (parsedPrompts.length < 2) {
          errors.push(
            'Essay Custom (Studi Kasus) membutuhkan minimal 2 sub-pertanyaan (pisahkan dengan tanda || atau baris baru).'
          );
        } else {
          resolvedEssaySubQuestions = parsedPrompts.map((prompt) => ({
            id: newUuid(),
            prompt,
          }));
          answerSummary = `Essay Custom · ${resolvedEssaySubQuestions.length} Sub`;
        }
      } else {
        resolvedEssayMode = 'default';
        answerSummary = 'Essay Default (Isian Teks)';
      }
    } else if (resolvedType) {
      let parsedSource = parseAnswerSource(rawAnswerSource);
      if (!parsedSource && !rawAnswerSource) {
        // Smart inference when Mode Sumber Jawaban left blank
        if (optionSlots.length > 0) {
          parsedSource = 'custom';
        } else if (rawMasterOptions) {
          parsedSource = 'master';
        }
      }

      if (!parsedSource) {
        errors.push(
          rawAnswerSource
            ? `Mode Sumber Jawaban "${rawAnswerSource}" tidak valid (gunakan: Master atau Manual).`
            : 'Mode Sumber Jawaban wajib diisi (Master atau Manual) untuk soal non-Essay.'
        );
      } else {
        resolvedAnswerSource = parsedSource;

        if (parsedSource === 'master') {
          if (!rawMasterOptions) {
            errors.push(
              'Kolom "Master Pilihan Jawaban" wajib diisi untuk Mode Sumber Jawaban = Master.'
            );
          } else {
            const splitPrimary = rawMasterOptions
              .split(/[;|\n]+/)
              .map((t) => t.trim())
              .filter(Boolean);

            // If user used comma-separated instead of semicolon and primary split didn't resolve
            let tokens = splitPrimary;
            if (
              splitPrimary.length === 1 &&
              !masterOptByKey.has(splitPrimary[0].toLowerCase()) &&
              rawMasterOptions.includes(',')
            ) {
              const commaParts = rawMasterOptions
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean);
              if (commaParts.every((p) => masterOptByKey.has(p.toLowerCase()))) {
                tokens = commaParts;
              }
            }

            const matchedOptIds: string[] = [];
            const missingMaster: string[] = [];
            for (const tok of tokens) {
              const found = masterOptByKey.get(tok.toLowerCase());
              if (found) {
                if (!matchedOptIds.includes(found.id)) {
                  matchedOptIds.push(found.id);
                }
              } else {
                missingMaster.push(tok);
              }
            }

            if (missingMaster.length > 0) {
              errors.push(
                `Pilihan Master tidak ditemukan: ${missingMaster.join('; ')} (cek sheet Referensi Master).`
              );
            } else if (matchedOptIds.length === 0) {
              errors.push('Pilih minimal 1 opsi dari Master Pilihan Jawaban.');
            } else {
              resolvedMasterIds = matchedOptIds;
              answerSummary = `Master · ${matchedOptIds.length} opsi`;
            }
          }
        } else {
          // Mode Manual (Set Jawaban per Item)
          if (optionSlots.length < 2) {
            errors.push(
              'Mode Manual membutuhkan minimal 2 opsi jawaban yang terisi (Opsi 1 s.d. Opsi 5).'
            );
          }

          let manualMode = parseManualScoringMode(rawManualMode);
          if (!manualMode && !rawManualMode) {
            manualMode = rawCorrectKeys ? 'key' : 'score';
          }

          if (!manualMode) {
            errors.push(
              `Metode Penilaian Manual "${rawManualMode}" tidak valid (gunakan: Skor Bertingkat atau Kunci Jawaban).`
            );
          } else {
            resolvedScoringMode = manualMode;

            if (manualMode === 'key') {
              const scoreNum = rawCorrectScore
                ? parseFlexibleNumber(rawCorrectScore)
                : 100;
              if (scoreNum === null || scoreNum <= 0) {
                errors.push(
                  'Skor Jawaban Benar harus berupa angka lebih besar dari 0.'
                );
              }

              const keyTokens = rawCorrectKeys
                .split(/[,;\s/|]+/)
                .map((t) => t.trim())
                .filter(Boolean);
              const keySlots = new Set<number>();
              const invalidKeyTokens: string[] = [];
              const emptySlotKeys: number[] = [];

              for (const kt of keyTokens) {
                const slot = parseKeyTokenToSlot(kt);
                if (!slot) {
                  invalidKeyTokens.push(kt);
                } else {
                  const hasOptionInSlot = optionSlots.some((o) => o.slot === slot);
                  if (!hasOptionInSlot) {
                    emptySlotKeys.push(slot);
                  } else {
                    keySlots.add(slot);
                  }
                }
              }

              if (invalidKeyTokens.length > 0) {
                errors.push(
                  `Format Kunci Jawaban tidak valid: ${invalidKeyTokens.join(', ')} (gunakan 1-5 atau A-E).`
                );
              }
              if (emptySlotKeys.length > 0) {
                errors.push(
                  `Kunci Jawaban merujuk ke opsi kosong: Opsi ${emptySlotKeys.join(', ')}.`
                );
              }
              if (keySlots.size === 0 && invalidKeyTokens.length === 0 && emptySlotKeys.length === 0) {
                errors.push(
                  'Kunci Jawaban Benar wajib diisi minimal 1 opsi (mis. 1 atau A) untuk metode Kunci Jawaban.'
                );
              }

              if (scoreNum !== null && scoreNum > 0 && keySlots.size > 0) {
                resolvedCorrectScore = scoreNum;
                resolvedCustomOptions = optionSlots.map((o) => {
                  const isCorrect = keySlots.has(o.slot);
                  return {
                    id: newUuid(),
                    label: o.text,
                    is_correct: isCorrect,
                    score: isCorrect ? scoreNum : 0,
                  };
                });
                const keyLabels = Array.from(keySlots)
                  .sort((a, b) => a - b)
                  .map((s) => String.fromCharCode(64 + s))
                  .join(',');
                answerSummary = `Manual · Kunci ${keyLabels} (${optionSlots.length} opsi, skor ${scoreNum})`;
              }
            } else {
              // Skor Bertingkat per Opsi
              const missingScores: number[] = [];
              const invalidScores: number[] = [];
              const builtOptions: QuestionCustomOption[] = [];

              for (const o of optionSlots) {
                if (!o.rawScore) {
                  missingScores.push(o.slot);
                  continue;
                }
                const parsedNum = parseFlexibleNumber(o.rawScore);
                if (parsedNum === null) {
                  invalidScores.push(o.slot);
                  continue;
                }
                builtOptions.push({
                  id: newUuid(),
                  label: o.text,
                  is_correct: false,
                  score: parsedNum,
                });
              }

              if (missingScores.length > 0) {
                errors.push(
                  `Skor Opsi wajib diisi pada metode Skor Bertingkat: Skor Opsi ${missingScores.join(', ')}.`
                );
              }
              if (invalidScores.length > 0) {
                errors.push(
                  `Skor Opsi harus berupa angka valid: Skor Opsi ${invalidScores.join(', ')}.`
                );
              }

              if (missingScores.length === 0 && invalidScores.length === 0 && builtOptions.length >= 2) {
                resolvedCustomOptions = builtOptions;
                const minS = Math.min(...builtOptions.map((b) => b.score));
                const maxS = Math.max(...builtOptions.map((b) => b.score));
                answerSummary = `Manual · Skor Bertingkat (${builtOptions.length} opsi, ${minS}–${maxS})`;
              }
            }
          }
        }
      }
    }

    const isValid = errors.length === 0 && resolvedType !== null;
    const question: Question | null = isValid
      ? {
          id: newUuid(),
          question_group_id: groupId,
          sub_category_id: resolvedSubCategoryId,
          title: titleHtml,
          description: descriptionHtml,
          type: resolvedType,
          is_leveled: resolvedGroupIsLeveled,
          level: resolvedGroupIsLeveled ? resolvedLevel || 'Menengah' : undefined,
          notes: rawNotes,
          answer_source: resolvedAnswerSource,
          custom_scoring_mode:
            resolvedType !== 'Essay' && resolvedAnswerSource === 'custom'
              ? resolvedScoringMode
              : undefined,
          custom_correct_score:
            resolvedType !== 'Essay' &&
            resolvedAnswerSource === 'custom' &&
            resolvedScoringMode === 'key'
              ? resolvedCorrectScore
              : undefined,
          custom_options:
            resolvedType !== 'Essay' && resolvedAnswerSource === 'custom'
              ? resolvedCustomOptions
              : [],
          essay_mode: resolvedType === 'Essay' ? resolvedEssayMode : undefined,
          essay_sub_questions:
            resolvedType === 'Essay' && resolvedEssayMode === 'case_study'
              ? resolvedEssaySubQuestions
              : [],
          answer_option_ids:
            resolvedType !== 'Essay' && resolvedAnswerSource === 'master'
              ? resolvedMasterIds
              : [],
          position_ids: resolvedPositionIds,
        }
      : null;

    return {
      rowNumber,
      rawTitle: plainTitle,
      titleHtml,
      descriptionHtml,
      rawType: resolvedType || rawType || '-',
      subCategorySummary,
      rowIsLeveled,
      rawLevel: rowIsLeveled ? resolvedLevel || rawLevel || '-' : 'Tanpa Level',
      rawAnswerSource:
        resolvedType === 'Essay'
          ? resolvedEssayMode === 'case_study'
            ? 'Essay Custom'
            : 'Essay Default'
          : resolvedAnswerSource === 'custom'
            ? 'Manual'
            : 'Master',
      answerSummary,
      positionsSummary,
      question,
      errors,
      warnings,
      isValid,
    };
  });

  return {
    rows,
    resolvedGroupIsLeveled,
    hasLevelingConflict,
  };
}

export type BulkReplaceRowStatus = 'update' | 'unchanged' | 'skipped' | 'error';

export interface BulkReplaceQuestionRow {
  rowNumber: number;
  status: BulkReplaceRowStatus;
  oldTitle: string;
  newTitleHtml: string;
  descriptionHtml: string;
  existingQuestionId: string | null;
  updatedQuestion: Question | null;
  rawType: string;
  subCategorySummary?: string;
  rowIsLeveled: boolean;
  rawLevel: string;
  answerSummary: string;
  positionsSummary: string;
  changedFields: string[];
  errors: string[];
  warnings: string[];
}

export interface BulkReplaceValidationResult {
  rows: BulkReplaceQuestionRow[];
  resolvedGroupIsLeveled: boolean;
  hasLevelingConflict: boolean;
  updateCount: number;
  unchangedCount: number;
  skippedCount: number;
  errorCount: number;
}

function normalizeMatchTitle(raw: string): string {
  return stripHtmlToPlainText(raw).replace(/\s+/g, ' ').trim().toLowerCase();
}

export function downloadQuestionBulkReplaceTemplate(params: {
  group: Pick<
    QuestionGroup,
    'id' | 'name' | 'is_leveled' | 'enable_sub_categories' | 'sub_categories'
  >;
  positions: Position[];
  answerOptions: AnswerOption[];
  existingQuestions: Question[];
}): string {
  const { group, positions, answerOptions, existingQuestions } = params;
  const subCategories = group.sub_categories || [];
  const hasSubCategories =
    Boolean(group.enable_sub_categories) && subCategories.length > 0;

  const actualTableData = buildQuestionTemplateTableData({
    group,
    questions: existingQuestions,
    positions,
    answerOptions,
  });

  // Replace column 0 ("Judul Pertanyaan *") with Kolom A (Aktual) & Kolom B (Pengganti/Baru)
  const headers: string[] = [
    'Judul Pertanyaan Sebelumnya (Aktual)',
    'Judul Pertanyaan Pengganti (Baru)',
    ...actualTableData.headers.slice(1),
  ];

  const dataRows: Array<Array<string | number>> = actualTableData.rows.map((r) => [
    r.cells[0] ?? '',
    '',
    ...r.cells.slice(1),
  ]);

  const templateSheetRows: Array<Array<string | number>> = [headers, ...dataRows];

  const guideRows: Array<Array<string>> = [
    ['PANDUAN GANTI / UPDATE SOAL MASSAL (EXCEL)'],
    ['Kelompok Pertanyaan', group.name],
    ['Jumlah Soal Saat Ini', `${existingQuestions.length} soal aktual dimuat otomatis`],
    [],
    ['CARA PENGGUNAAN'],
    ['Langkah', 'Penjelasan'],
    [
      '1. Kolom A (Sebelumnya / Aktual)',
      'Berisi teks pertanyaan yang saat ini tersimpan di sistem. JANGAN diubah agar sistem dapat mencocokkan soal secara tepat.',
    ],
    [
      '2. Kolom B (Pengganti / Baru)',
      'Isi judul pertanyaan baru HANYA pada baris soal yang ingin Anda ganti/perbarui. Mendukung format Rich-Text (Bold, Italic, Underline, List, Link).',
    ],
    [
      '3. Baris yang tidak ingin diubah',
      'Biarkan Kolom B kosong. Baris tersebut otomatis berstatus "Tidak Diubah" dan tidak akan disentuh.',
    ],
    [
      '4. Kolom lain (Deskripsi, Tipe, Opsi, dll.)',
      'Jika Kolom B terisi, kolom lain yang ikut diisi/diubah pada baris tersebut juga akan diperbarui. Kolom opsional yang dikosongkan akan mempertahankan data lama.',
    ],
    [
      '5. Baris yang tidak cocok',
      'Jika teks pada Kolom A tidak cocok dengan soal mana pun di kelompok ini, baris otomatis dilewati dengan peringatan pada pratinjau.',
    ],
  ];

  const refRows: Array<Array<string | number>> = [
    ...(hasSubCategories
      ? [
          ['REFERENSI SUB-KATEGORI / DIMENSI SOAL'],
          ['Kode Dimensi', 'Nama Lengkap Dimensi / Sub-Kategori'],
          ...subCategories.map((sc) => [sc.code, sc.name]),
          [],
        ]
      : []),
    ['REFERENSI KODE JABATAN'],
    ['Kode Jabatan', 'Nama Lengkap Jabatan'],
    ...(positions.length > 0
      ? positions.map((p) => [formatPositionCode(p), formatPositionLabel(p)])
      : [['(Belum ada data jabatan di Konfigurasi)', '']]),
    [],
    ['REFERENSI MASTER PILIHAN JAWABAN (pisahkan dengan ";")'],
    ['Deskripsi Pilihan Jawaban', 'Nilai Skor'],
    ...(answerOptions.length > 0
      ? answerOptions.map((opt) => [opt.description, opt.score])
      : [['(Belum ada data di Master Pilihan Jawaban)', '']]),
  ];

  const wb = XLSX.utils.book_new();
  const wsTemplate = XLSX.utils.aoa_to_sheet(templateSheetRows);
  wsTemplate['!cols'] = computeColWidths(templateSheetRows, 16, 48);
  XLSX.utils.book_append_sheet(wb, wsTemplate, 'Template Soal');

  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 36 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan Pengisian');

  const wsRef = XLSX.utils.aoa_to_sheet(refRows);
  wsRef['!cols'] = [{ wch: 46 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(wb, wsRef, 'Referensi Master');

  const filename = `Template_Ganti_Massal_${sanitizeFilenameSegment(group.name)}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function validateBulkReplaceQuestionRows(params: {
  rawRows: RawImportRow[];
  groupId: string;
  defaultIsLeveled: boolean;
  enableSubCategories?: boolean;
  subCategories?: QuestionSubCategory[];
  positions: Position[];
  answerOptions: AnswerOption[];
  existingQuestionsInGroup: Question[];
}): BulkReplaceValidationResult {
  const {
    rawRows,
    groupId,
    defaultIsLeveled,
    enableSubCategories = false,
    subCategories = [],
    positions,
    answerOptions,
    existingQuestionsInGroup,
  } = params;

  // Build sequential FIFO queues keyed by normalized title so duplicate titles match distinct IDs one-by-one
  const matchQueues = new Map<string, Question[]>();
  for (const q of existingQuestionsInGroup) {
    const key = normalizeMatchTitle(q.title);
    if (!key) continue;
    const list = matchQueues.get(key) || [];
    list.push(q);
    matchQueues.set(key, list);
  }

  // Lookup maps
  const posByKey = new Map<string, Position>();
  for (const pos of positions) {
    const code = formatPositionCode(pos).trim().toLowerCase();
    const rawCode = (pos.code || '').trim().toLowerCase();
    const name = pos.name.trim().toLowerCase();
    const full = formatPositionLabel(pos).trim().toLowerCase();
    if (code) posByKey.set(code, pos);
    if (rawCode) posByKey.set(rawCode, pos);
    if (name) posByKey.set(name, pos);
    if (full) posByKey.set(full, pos);
    posByKey.set(pos.id.trim().toLowerCase(), pos);
  }

  const masterOptByKey = new Map<string, AnswerOption>();
  for (const opt of answerOptions) {
    const desc = opt.description.trim().toLowerCase();
    if (desc) masterOptByKey.set(desc, opt);
    masterOptByKey.set(`${desc} (${opt.score})`, opt);
    masterOptByKey.set(`${desc} - ${opt.score}`, opt);
    masterOptByKey.set(opt.id.trim().toLowerCase(), opt);
  }

  const subCatByKey = new Map<string, QuestionSubCategory>();
  for (const sc of subCategories) {
    const code = sc.code.trim().toLowerCase();
    const name = sc.name.trim().toLowerCase();
    if (code) subCatByKey.set(code, sc);
    if (name) subCatByKey.set(name, sc);
    if (code && name) {
      subCatByKey.set(`${code} - ${name}`, sc);
      subCatByKey.set(`${code} — ${name}`, sc);
      subCatByKey.set(`${code} (${name})`, sc);
    }
    subCatByKey.set(sc.id.trim().toLowerCase(), sc);
  }

  const posById = new Map(positions.map((p) => [p.id, p]));
  const subCatById = new Map(subCategories.map((s) => [s.id, s]));

  // First pass: match each row against FIFO queue & determine leveling anchor among rows to update
  const matchedEntries = rawRows.map((row) => {
    const oldTitleRaw = getCellValue(row.cells, OLD_TITLE_ALIASES);
    const newTitleRich =
      getCellValue(row.richCells || row.cells, NEW_TITLE_ALIASES) ||
      getCellValue(row.cells, NEW_TITLE_ALIASES);
    const newTitleHtml = newTitleRich
      ? convertExcelRichTextToSafeHtml(newTitleRich)
      : '';
    const newTitlePlain = stripHtmlToPlainText(newTitleHtml).trim();

    if (!oldTitleRaw.trim()) {
      return {
        row,
        oldTitleRaw,
        newTitleHtml,
        newTitlePlain,
        matchedQuestion: null as Question | null,
        missingOldTitle: true,
      };
    }

    const normKey = normalizeMatchTitle(oldTitleRaw);
    const queue = matchQueues.get(normKey);
    const matchedQuestion = queue && queue.length > 0 ? queue.shift() || null : null;

    return {
      row,
      oldTitleRaw,
      newTitleHtml,
      newTitlePlain,
      matchedQuestion,
      missingOldTitle: false,
    };
  });

  // Check leveling consistency across rows that will be updated
  let anchorIsLeveled: boolean | null = null;
  let anchorRowNumber: number | null = null;
  let hasLevelingConflict = false;

  const updateLevelDecisions = matchedEntries.map((entry) => {
    if (!entry.matchedQuestion || !entry.newTitlePlain) {
      return {
        rawLeveling: '',
        parsedLeveling: null as boolean | null,
        levelingParseError: null as string | null,
      };
    }

    const rawLeveling = getCellValue(entry.row.cells, [
      'leveling (ya / tidak)',
      'leveling (ya/tidak)',
      'leveling',
      'aktifkan level pertanyaan',
      'aktifkan level',
      'gunakan level',
    ]);
    const rawLevel = getCellValue(entry.row.cells, [
      'level soal',
      'level pertanyaan',
      'level',
    ]);

    let parsedLeveling: boolean | null = null;
    let levelingParseError: string | null = null;

    if (rawLeveling) {
      parsedLeveling = parseYesNoBoolean(rawLeveling);
      if (parsedLeveling === null) {
        levelingParseError = `Nilai Leveling "${rawLeveling}" tidak valid (gunakan: Ya atau Tidak).`;
      }
    } else if (rawLevel) {
      parsedLeveling = true;
    } else {
      parsedLeveling = defaultIsLeveled;
    }

    if (parsedLeveling !== null) {
      if (anchorIsLeveled === null) {
        anchorIsLeveled = parsedLeveling;
        anchorRowNumber = entry.row.rowNumber;
      } else if (parsedLeveling !== anchorIsLeveled) {
        hasLevelingConflict = true;
      }
    }

    return { rawLeveling, parsedLeveling, levelingParseError };
  });

  const resolvedGroupIsLeveled =
    anchorIsLeveled !== null ? anchorIsLeveled : defaultIsLeveled;

  const maxSlotsToRead = Math.max(
    MAX_MANUAL_OPTIONS,
    ...existingQuestionsInGroup.map((q) => (q.custom_options || []).length)
  );

  const rows: BulkReplaceQuestionRow[] = matchedEntries.map((entry, idx) => {
    const { row, oldTitleRaw, newTitleHtml, newTitlePlain, matchedQuestion, missingOldTitle } =
      entry;
    const { cells, richCells, rowNumber } = row;
    const errors: string[] = [];
    const warnings: string[] = [];

    if (missingOldTitle) {
      return {
        rowNumber,
        status: 'error',
        oldTitle: '',
        newTitleHtml,
        descriptionHtml: '',
        existingQuestionId: null,
        updatedQuestion: null,
        rawType: '-',
        rowIsLeveled: defaultIsLeveled,
        rawLevel: '-',
        answerSummary: '-',
        positionsSummary: '-',
        changedFields: [],
        errors: ['Kolom A "Judul Pertanyaan Sebelumnya (Aktual)" wajib diisi.'],
        warnings: [],
      };
    }

    if (!matchedQuestion) {
      return {
        rowNumber,
        status: 'skipped',
        oldTitle: oldTitleRaw,
        newTitleHtml,
        descriptionHtml: '',
        existingQuestionId: null,
        updatedQuestion: null,
        rawType: '-',
        rowIsLeveled: defaultIsLeveled,
        rawLevel: '-',
        answerSummary: '-',
        positionsSummary: '-',
        changedFields: [],
        errors: [],
        warnings: [
          `Tidak ditemukan di kelompok ini (atau seluruh duplikatnya sudah dicocokkan baris sebelumnya).`,
        ],
      };
    }

    // Build fallback summaries from matched existing question
    const existingSubCat = matchedQuestion.sub_category_id
      ? subCatById.get(matchedQuestion.sub_category_id)
      : undefined;
    const existingPosSummary =
      matchedQuestion.position_ids.length === 0 ||
      (positions.length > 1 && matchedQuestion.position_ids.length === positions.length)
        ? `Semua (${positions.length})`
        : matchedQuestion.position_ids
            .map((pid) => {
              const p = posById.get(pid);
              return p ? formatPositionCode(p, pid) : pid;
            })
            .join(', ') || '-';
    const existingAnswerSummary =
      matchedQuestion.type === 'Essay'
        ? matchedQuestion.essay_mode === 'case_study'
          ? `Essay Custom · ${(matchedQuestion.essay_sub_questions || []).length} Sub`
          : 'Essay Default'
        : matchedQuestion.answer_source === 'custom'
          ? `Manual · ${(matchedQuestion.custom_options || []).length} opsi`
          : `Master · ${(matchedQuestion.answer_option_ids || []).length} opsi`;

    // If Kolom B empty -> Unchanged (do not touch)
    if (!newTitlePlain) {
      return {
        rowNumber,
        status: 'unchanged',
        oldTitle: stripHtmlToPlainText(matchedQuestion.title) || oldTitleRaw,
        newTitleHtml: '',
        descriptionHtml: matchedQuestion.description || '',
        existingQuestionId: matchedQuestion.id,
        updatedQuestion: null,
        rawType: matchedQuestion.type,
        subCategorySummary: existingSubCat
          ? `${existingSubCat.code} · ${existingSubCat.name}`
          : undefined,
        rowIsLeveled: Boolean(matchedQuestion.is_leveled),
        rawLevel: matchedQuestion.is_leveled
          ? matchedQuestion.level || '-'
          : 'Tanpa Level',
        answerSummary: existingAnswerSummary,
        positionsSummary: existingPosSummary,
        changedFields: [],
        errors: [],
        warnings: [],
      };
    }

    // Kolom B is filled -> Update existing question preserving ID and unchanged optional blank columns
    const changedFields: string[] = [];
    if (normalizeMatchTitle(newTitleHtml) !== normalizeMatchTitle(matchedQuestion.title) || newTitleHtml !== matchedQuestion.title) {
      changedFields.push('Judul');
    }

    const rawDescriptionSource =
      getCellValue(richCells || cells, [
        'deskripsi / instruksi',
        'deskripsi',
        'instruksi',
      ]) ||
      getCellValue(cells, ['deskripsi / instruksi', 'deskripsi', 'instruksi']);
    const hasDescInput = Boolean(rawDescriptionSource.trim());
    const descriptionHtml = hasDescInput
      ? convertExcelRichTextToSafeHtml(rawDescriptionSource)
      : matchedQuestion.description || '';
    if (
      hasDescInput &&
      stripHtmlToPlainText(descriptionHtml) !==
        stripHtmlToPlainText(matchedQuestion.description || '')
    ) {
      changedFields.push('Deskripsi');
    }

    const rawType = getCellValue(cells, ['tipe pertanyaan', 'tipe soal', 'tipe']);
    let resolvedType: QuestionType = matchedQuestion.type;
    if (rawType.trim()) {
      const normalizedType = normalizeQuestionType(rawType);
      if (!normalizedType) {
        errors.push(
          `Tipe Pertanyaan "${rawType}" tidak dikenali (gunakan: Pilihan Ganda, Essay, Kuesioner (4), atau Kuesioner (5)).`
        );
      } else {
        resolvedType = normalizedType;
        if (resolvedType !== matchedQuestion.type) {
          changedFields.push('Tipe');
        }
      }
    }

    // Sub-category
    let resolvedSubCategoryId: string | null =
      matchedQuestion.sub_category_id ?? null;
    let subCategorySummary: string | undefined = existingSubCat
      ? `${existingSubCat.code} · ${existingSubCat.name}`
      : undefined;
    const rawSubCategory = getCellValue(cells, [
      'sub-kategori / dimensi',
      'sub-kategori',
      'sub kategori',
      'dimensi',
      'kategori dimensi',
    ]);
    if (enableSubCategories && subCategories.length > 0 && rawSubCategory.trim()) {
      const matchedSub = subCatByKey.get(rawSubCategory.trim().toLowerCase());
      if (!matchedSub) {
        errors.push(
          `Sub-Kategori "${rawSubCategory}" tidak ditemukan pada kelompok ini.`
        );
      } else {
        resolvedSubCategoryId = matchedSub.id;
        subCategorySummary = `${matchedSub.code} · ${matchedSub.name}`;
        if (matchedSub.id !== (matchedQuestion.sub_category_id ?? null)) {
          changedFields.push('Sub-Kategori');
        }
      }
    }

    // Leveling
    const levelingDecision = updateLevelDecisions[idx];
    const rawLevel = getCellValue(cells, ['level soal', 'level pertanyaan', 'level']);
    if (levelingDecision.levelingParseError) {
      errors.push(levelingDecision.levelingParseError);
    }
    const rowIsLeveled =
      levelingDecision.parsedLeveling !== null
        ? levelingDecision.parsedLeveling
        : resolvedGroupIsLeveled;

    if (
      levelingDecision.parsedLeveling !== null &&
      anchorIsLeveled !== null &&
      levelingDecision.parsedLeveling !== anchorIsLeveled
    ) {
      errors.push(
        `Kolom Leveling harus konsisten pada baris yang diperbarui (baris ${anchorRowNumber} menggunakan "${anchorIsLeveled ? 'Ya' : 'Tidak'}").`
      );
    }

    let resolvedLevel: QuestionLevel | undefined = matchedQuestion.level;
    if (rowIsLeveled) {
      if (rawLevel.trim()) {
        const normLvl = normalizeQuestionLevel(rawLevel);
        if (!normLvl) {
          errors.push(
            `Level Soal "${rawLevel}" tidak valid (gunakan: Menengah, Menengah-Sulit, atau Sulit).`
          );
        } else {
          resolvedLevel = normLvl;
          if (normLvl !== matchedQuestion.level) {
            changedFields.push('Level');
          }
        }
      } else {
        resolvedLevel = normalizeQuestionLevel(matchedQuestion.level) || 'Menengah';
      }
    } else {
      resolvedLevel = undefined;
    }

    // Positions
    const rawPositions = getCellValue(cells, [
      'jabatan target (kode)',
      'jabatan target',
      'diterapkan ke jabatan',
      'jabatan',
    ]);
    let resolvedPositionIds = matchedQuestion.position_ids;
    let positionsSummary = existingPosSummary;
    if (rawPositions.trim()) {
      const trimmedPos = rawPositions.trim();
      if (/^(semua|all|\*)$/i.test(trimmedPos)) {
        resolvedPositionIds = positions.map((p) => p.id);
        positionsSummary = positions.length > 0 ? `Semua (${positions.length})` : '-';
      } else {
        const tokens = trimmedPos
          .split(/[,;\n]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        const matchedIds: string[] = [];
        const matchedCodes: string[] = [];
        const unknownCodes: string[] = [];
        for (const tok of tokens) {
          const found = posByKey.get(tok.toLowerCase());
          if (found) {
            if (!matchedIds.includes(found.id)) {
              matchedIds.push(found.id);
              matchedCodes.push(formatPositionCode(found));
            }
          } else {
            unknownCodes.push(tok);
          }
        }
        if (unknownCodes.length > 0) {
          errors.push(
            `Kode jabatan tidak ditemukan di Master: ${unknownCodes.join(', ')}.`
          );
        }
        resolvedPositionIds = matchedIds;
        positionsSummary = matchedCodes.join(', ') || '-';
      }
      const prevSet = [...matchedQuestion.position_ids].sort().join(',');
      const nextSet = [...resolvedPositionIds].sort().join(',');
      if (prevSet !== nextSet) {
        changedFields.push('Jabatan');
      }
    }

    // Notes
    const rawNotes = getCellValue(cells, ['catatan', 'notes']);
    const resolvedNotes = rawNotes.trim() ? rawNotes : matchedQuestion.notes || '';
    if (rawNotes.trim() && rawNotes.trim() !== (matchedQuestion.notes || '').trim()) {
      changedFields.push('Catatan');
    }

    // Answer & Essay columns (update only if any relevant column is filled or type switched)
    const rawEssayMode = getCellValue(cells, ['mode essay', 'tipe essay', 'jenis essay']);
    const rawEssaySubQuestions = getCellValue(cells, [
      'sub-pertanyaan essay',
      'sub pertanyaan essay',
      'sub-pertanyaan studi kasus',
      'sub pertanyaan',
    ]);
    const rawAnswerSource = getCellValue(cells, ['mode sumber jawaban', 'sumber jawaban']);
    const rawMasterOptions = getCellValue(cells, [
      'master pilihan jawaban',
      'pilihan jawaban master',
      'pilihan jawaban',
    ]);
    const rawManualMode = getCellValue(cells, [
      'metode penilaian manual',
      'metode penilaian opsi',
      'metode penilaian',
    ]);
    const rawCorrectScore = getCellValue(cells, ['skor jawaban benar', 'skor benar']);
    const rawCorrectKeys = getCellValue(cells, [
      'kunci jawaban benar',
      'kunci jawaban',
      'kunci',
    ]);

    const optionSlots: Array<{ slot: number; text: string; rawScore: string }> = [];
    for (let i = 1; i <= maxSlotsToRead; i++) {
      const optText = getCellValue(cells, [`opsi ${i}`, `pilihan ${i}`, `jawaban ${i}`]);
      const optScore = getCellValue(cells, [`skor opsi ${i}`, `nilai opsi ${i}`, `skor ${i}`]);
      if (optText) {
        optionSlots.push({ slot: i, text: optText, rawScore: optScore });
      }
    }

    const typeChanged = resolvedType !== matchedQuestion.type;
    const hasEssayInput = Boolean(rawEssayMode.trim() || rawEssaySubQuestions.trim());
    const hasAnswerInput = Boolean(
      rawAnswerSource.trim() ||
        rawMasterOptions.trim() ||
        rawManualMode.trim() ||
        rawCorrectScore.trim() ||
        rawCorrectKeys.trim() ||
        optionSlots.length > 0
    );

    let resolvedAnswerSource: QuestionAnswerSource =
      matchedQuestion.answer_source || 'master';
    let resolvedMasterIds: string[] = matchedQuestion.answer_option_ids || [];
    let resolvedScoringMode: CustomOptionScoringMode | undefined =
      matchedQuestion.custom_scoring_mode;
    let resolvedCorrectScore: number | undefined = matchedQuestion.custom_correct_score;
    let resolvedCustomOptions: QuestionCustomOption[] =
      matchedQuestion.custom_options || [];
    let resolvedEssayMode: EssayMode = matchedQuestion.essay_mode || 'default';
    let resolvedEssaySubQuestions: EssaySubQuestion[] =
      matchedQuestion.essay_sub_questions || [];
    let answerSummary = existingAnswerSummary;

    if (resolvedType === 'Essay') {
      if (typeChanged || hasEssayInput) {
        resolvedAnswerSource = 'master';
        resolvedMasterIds = [];
        resolvedCustomOptions = [];
        resolvedScoringMode = undefined;
        resolvedCorrectScore = undefined;

        const parsedEssayMode = parseEssayMode(rawEssayMode);
        if (rawEssayMode && !parsedEssayMode) {
          errors.push(
            `Mode Essay "${rawEssayMode}" tidak valid (gunakan: Default atau Custom / Studi Kasus).`
          );
        }
        const parsedPrompts = parseEssaySubQuestionsText(rawEssaySubQuestions);
        if (
          parsedEssayMode === 'case_study' ||
          (!rawEssayMode && parsedPrompts.length > 0)
        ) {
          resolvedEssayMode = 'case_study';
          if (parsedPrompts.length < 2) {
            errors.push(
              'Essay Custom (Studi Kasus) membutuhkan minimal 2 sub-pertanyaan (pisahkan dengan || atau baris baru).'
            );
          } else {
            resolvedEssaySubQuestions = parsedPrompts.map((prompt) => ({
              id: newUuid(),
              prompt,
            }));
            answerSummary = `Essay Custom · ${resolvedEssaySubQuestions.length} Sub`;
          }
        } else {
          resolvedEssayMode = 'default';
          resolvedEssaySubQuestions = [];
          answerSummary = 'Essay Default (Isian Teks)';
        }

        if (
          typeChanged ||
          resolvedEssayMode !== (matchedQuestion.essay_mode || 'default') ||
          parsedPrompts.join('||') !==
            (matchedQuestion.essay_sub_questions || [])
              .map((s) => s.prompt.trim())
              .join('||')
        ) {
          changedFields.push('Mode Essay');
        }
      }
    } else if (typeChanged || hasAnswerInput) {
      let parsedSource = parseAnswerSource(rawAnswerSource);
      if (!parsedSource && !rawAnswerSource) {
        if (optionSlots.length > 0) {
          parsedSource = 'custom';
        } else if (rawMasterOptions) {
          parsedSource = 'master';
        } else if (!typeChanged) {
          parsedSource = matchedQuestion.answer_source || 'master';
        }
      }

      if (!parsedSource) {
        errors.push(
          rawAnswerSource
            ? `Mode Sumber Jawaban "${rawAnswerSource}" tidak valid (gunakan: Master atau Manual).`
            : 'Mode Sumber Jawaban wajib diisi (Master atau Manual) saat mengubah tipe ke non-Essay.'
        );
      } else {
        resolvedAnswerSource = parsedSource;
        if (parsedSource === 'master') {
          resolvedScoringMode = undefined;
          resolvedCorrectScore = undefined;
          resolvedCustomOptions = [];
          if (!rawMasterOptions) {
            errors.push(
              'Kolom "Master Pilihan Jawaban" wajib diisi untuk Mode Sumber Jawaban = Master.'
            );
          } else {
            const splitPrimary = rawMasterOptions
              .split(/[;|\n]+/)
              .map((t) => t.trim())
              .filter(Boolean);
            let tokens = splitPrimary;
            if (
              splitPrimary.length === 1 &&
              !masterOptByKey.has(splitPrimary[0].toLowerCase()) &&
              rawMasterOptions.includes(',')
            ) {
              const commaParts = rawMasterOptions
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean);
              if (commaParts.every((p) => masterOptByKey.has(p.toLowerCase()))) {
                tokens = commaParts;
              }
            }
            const matchedOptIds: string[] = [];
            const missingMaster: string[] = [];
            for (const tok of tokens) {
              const found = masterOptByKey.get(tok.toLowerCase());
              if (found) {
                if (!matchedOptIds.includes(found.id)) {
                  matchedOptIds.push(found.id);
                }
              } else {
                missingMaster.push(tok);
              }
            }
            if (missingMaster.length > 0) {
              errors.push(
                `Pilihan Master tidak ditemukan: ${missingMaster.join('; ')}.`
              );
            } else if (matchedOptIds.length === 0) {
              errors.push('Pilih minimal 1 opsi dari Master Pilihan Jawaban.');
            } else {
              resolvedMasterIds = matchedOptIds;
              answerSummary = `Master · ${matchedOptIds.length} opsi`;
              const prevMaster = (matchedQuestion.answer_option_ids || []).join(',');
              if (
                matchedQuestion.answer_source !== 'master' ||
                prevMaster !== matchedOptIds.join(',')
              ) {
                changedFields.push('Jawaban');
              }
            }
          }
        } else {
          resolvedMasterIds = [];
          if (optionSlots.length < 2) {
            errors.push(
              'Mode Manual membutuhkan minimal 2 opsi jawaban yang terisi.'
            );
          }
          let manualMode = parseManualScoringMode(rawManualMode);
          if (!manualMode && !rawManualMode) {
            manualMode = rawCorrectKeys ? 'key' : 'score';
          }
          if (!manualMode) {
            errors.push(
              `Metode Penilaian Manual "${rawManualMode}" tidak valid (gunakan: Skor Bertingkat atau Kunci Jawaban).`
            );
          } else {
            resolvedScoringMode = manualMode;
            if (manualMode === 'key') {
              const scoreNum = rawCorrectScore
                ? parseFlexibleNumber(rawCorrectScore)
                : 100;
              if (scoreNum === null || scoreNum <= 0) {
                errors.push('Skor Jawaban Benar harus berupa angka lebih besar dari 0.');
              }
              const keyTokens = rawCorrectKeys
                .split(/[,;\s/|]+/)
                .map((t) => t.trim())
                .filter(Boolean);
              const keySlots = new Set<number>();
              const invalidKeyTokens: string[] = [];
              const emptySlotKeys: number[] = [];
              for (const kt of keyTokens) {
                const slot = parseKeyTokenToSlot(kt);
                if (!slot) {
                  invalidKeyTokens.push(kt);
                } else if (!optionSlots.some((o) => o.slot === slot)) {
                  emptySlotKeys.push(slot);
                } else {
                  keySlots.add(slot);
                }
              }
              if (invalidKeyTokens.length > 0) {
                errors.push(
                  `Format Kunci Jawaban tidak valid: ${invalidKeyTokens.join(', ')}.`
                );
              }
              if (emptySlotKeys.length > 0) {
                errors.push(
                  `Kunci Jawaban merujuk ke opsi kosong: Opsi ${emptySlotKeys.join(', ')}.`
                );
              }
              if (
                keySlots.size === 0 &&
                invalidKeyTokens.length === 0 &&
                emptySlotKeys.length === 0
              ) {
                errors.push(
                  'Kunci Jawaban Benar wajib diisi minimal 1 opsi untuk metode Kunci Jawaban.'
                );
              }
              if (scoreNum !== null && scoreNum > 0 && keySlots.size > 0) {
                resolvedCorrectScore = scoreNum;
                resolvedCustomOptions = optionSlots.map((o) => {
                  const isCorrect = keySlots.has(o.slot);
                  return {
                    id: newUuid(),
                    label: o.text,
                    is_correct: isCorrect,
                    score: isCorrect ? scoreNum : 0,
                  };
                });
                const keyLabels = Array.from(keySlots)
                  .sort((a, b) => a - b)
                  .map((s) => String.fromCharCode(64 + s))
                  .join(',');
                answerSummary = `Manual · Kunci ${keyLabels} (${optionSlots.length} opsi)`;
                const prevSig = (matchedQuestion.custom_options || [])
                  .map((o) => `${o.label}:${o.is_correct ? 1 : 0}:${o.score}`)
                  .join('|');
                const nextSig = resolvedCustomOptions
                  .map((o) => `${o.label}:${o.is_correct ? 1 : 0}:${o.score}`)
                  .join('|');
                if (
                  matchedQuestion.answer_source !== 'custom' ||
                  matchedQuestion.custom_scoring_mode !== 'key' ||
                  prevSig !== nextSig
                ) {
                  changedFields.push('Jawaban');
                }
              }
            } else {
              const missingScores: number[] = [];
              const invalidScores: number[] = [];
              const builtOptions: QuestionCustomOption[] = [];
              for (const o of optionSlots) {
                if (!o.rawScore) {
                  missingScores.push(o.slot);
                  continue;
                }
                const parsedNum = parseFlexibleNumber(o.rawScore);
                if (parsedNum === null) {
                  invalidScores.push(o.slot);
                  continue;
                }
                builtOptions.push({
                  id: newUuid(),
                  label: o.text,
                  is_correct: false,
                  score: parsedNum,
                });
              }
              if (missingScores.length > 0) {
                errors.push(
                  `Skor Opsi wajib diisi pada metode Skor Bertingkat: Skor Opsi ${missingScores.join(', ')}.`
                );
              }
              if (invalidScores.length > 0) {
                errors.push(
                  `Skor Opsi harus berupa angka valid: Skor Opsi ${invalidScores.join(', ')}.`
                );
              }
              if (
                missingScores.length === 0 &&
                invalidScores.length === 0 &&
                builtOptions.length >= 2
              ) {
                resolvedCorrectScore = undefined;
                resolvedCustomOptions = builtOptions;
                const minS = Math.min(...builtOptions.map((b) => b.score));
                const maxS = Math.max(...builtOptions.map((b) => b.score));
                answerSummary = `Manual · Skor Bertingkat (${builtOptions.length} opsi, ${minS}–${maxS})`;
                const prevSig = (matchedQuestion.custom_options || [])
                  .map((o) => `${o.label}:${o.score}`)
                  .join('|');
                const nextSig = builtOptions
                  .map((o) => `${o.label}:${o.score}`)
                  .join('|');
                if (
                  matchedQuestion.answer_source !== 'custom' ||
                  matchedQuestion.custom_scoring_mode !== 'score' ||
                  prevSig !== nextSig
                ) {
                  changedFields.push('Jawaban');
                }
              }
            }
          }
        }
      }
    }

    const isValid = errors.length === 0;
    const updatedQuestion: Question | null = isValid
      ? {
          ...matchedQuestion,
          question_group_id: groupId,
          sub_category_id: resolvedSubCategoryId,
          title: newTitleHtml,
          description: descriptionHtml,
          type: resolvedType,
          is_leveled: resolvedGroupIsLeveled,
          level: resolvedGroupIsLeveled ? resolvedLevel || 'Menengah' : undefined,
          notes: resolvedNotes,
          answer_source: resolvedAnswerSource,
          custom_scoring_mode:
            resolvedType !== 'Essay' && resolvedAnswerSource === 'custom'
              ? resolvedScoringMode
              : undefined,
          custom_correct_score:
            resolvedType !== 'Essay' &&
            resolvedAnswerSource === 'custom' &&
            resolvedScoringMode === 'key'
              ? resolvedCorrectScore
              : undefined,
          custom_options:
            resolvedType !== 'Essay' && resolvedAnswerSource === 'custom'
              ? resolvedCustomOptions
              : [],
          essay_mode: resolvedType === 'Essay' ? resolvedEssayMode : undefined,
          essay_sub_questions:
            resolvedType === 'Essay' && resolvedEssayMode === 'case_study'
              ? resolvedEssaySubQuestions
              : [],
          answer_option_ids:
            resolvedType !== 'Essay' && resolvedAnswerSource === 'master'
              ? resolvedMasterIds
              : [],
          position_ids: resolvedPositionIds,
        }
      : null;

    return {
      rowNumber,
      status: isValid ? 'update' : 'error',
      oldTitle: stripHtmlToPlainText(matchedQuestion.title) || oldTitleRaw,
      newTitleHtml,
      descriptionHtml,
      existingQuestionId: matchedQuestion.id,
      updatedQuestion,
      rawType: resolvedType,
      subCategorySummary,
      rowIsLeveled,
      rawLevel: rowIsLeveled ? resolvedLevel || rawLevel || '-' : 'Tanpa Level',
      answerSummary,
      positionsSummary,
      changedFields,
      errors,
      warnings,
    };
  });

  return {
    rows,
    resolvedGroupIsLeveled,
    hasLevelingConflict,
    updateCount: rows.filter((r) => r.status === 'update').length,
    unchangedCount: rows.filter((r) => r.status === 'unchanged').length,
    skippedCount: rows.filter((r) => r.status === 'skipped').length,
    errorCount: rows.filter((r) => r.status === 'error').length,
  };
}

