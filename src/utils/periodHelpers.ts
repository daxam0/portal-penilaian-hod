import type { SchedulePeriodType, ScheduledAssessment } from '../types';

export const MONTH_SHORT_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export const MONTH_FULL_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const SCHEDULE_PERIOD_TYPE_OPTIONS: Array<{
  value: SchedulePeriodType;
  label: string;
}> = [
  { value: 'month', label: 'Bulan' },
  { value: 'quarter', label: 'Triwulan' },
  { value: 'semester', label: 'Semester' },
  { value: 'year', label: 'Tahunan' },
];

export const MONTH_OPTIONS_ID = MONTH_FULL_NAMES_ID.map((name, idx) => ({
  value: String(idx + 1),
  label: `${name} (${idx + 1})`,
}));

export const QUARTER_OPTIONS_ID = [
  { value: '1', label: 'TW 1 (Jan–Mar)' },
  { value: '2', label: 'TW 2 (Apr–Jun)' },
  { value: '3', label: 'TW 3 (Jul–Sep)' },
  { value: '4', label: 'TW 4 (Okt–Des)' },
];

export const SEMESTER_OPTIONS_ID = [
  { value: '1', label: 'Semester 1 (Jan–Jun)' },
  { value: '2', label: 'Semester 2 (Jul–Des)' },
];

export function formatSchedulePeriodLabel(params: {
  periodType: SchedulePeriodType;
  year: number;
  month?: number | null;
  quarter?: number | null;
  semester?: number | null;
}): string {
  const safeYear =
    Number.isFinite(params.year) && params.year > 0
      ? Math.trunc(params.year)
      : new Date().getFullYear();

  if (params.periodType === 'month') {
    const m = Math.trunc(Number(params.month));
    if (m >= 1 && m <= 12) {
      return `${MONTH_SHORT_NAMES_ID[m - 1]} ${safeYear}`;
    }
  }
  if (params.periodType === 'quarter') {
    const q = Math.trunc(Number(params.quarter));
    if (q >= 1 && q <= 4) {
      return `TW${q} ${safeYear}`;
    }
  }
  if (params.periodType === 'semester') {
    const s = Math.trunc(Number(params.semester));
    if (s === 1 || s === 2) {
      return `Semester ${s} ${safeYear}`;
    }
  }
  return String(safeYear);
}

export function resolveSchedulePeriodType(
  schedule: Pick<ScheduledAssessment, 'period_type' | 'month' | 'quarter' | 'semester'>
): SchedulePeriodType {
  if (
    schedule.period_type === 'month' ||
    schedule.period_type === 'quarter' ||
    schedule.period_type === 'semester' ||
    schedule.period_type === 'year'
  ) {
    return schedule.period_type;
  }
  if (schedule.month != null && schedule.month >= 1 && schedule.month <= 12) {
    return 'month';
  }
  if (schedule.semester === 1 || schedule.semester === 2) {
    return 'semester';
  }
  if (schedule.quarter != null && schedule.quarter >= 1 && schedule.quarter <= 4) {
    return 'quarter';
  }
  return 'year';
}

export function normalizeSchedulePeriodFields(params: {
  periodType: SchedulePeriodType;
  year: number;
  month?: number;
  quarter?: 1 | 2 | 3 | 4;
  semester?: 1 | 2;
}): {
  period_type: SchedulePeriodType;
  year: number;
  month?: number;
  quarter?: 1 | 2 | 3 | 4;
  semester?: 1 | 2;
} {
  if (params.periodType === 'month') {
    return {
      period_type: 'month',
      year: params.year,
      month: params.month,
      quarter: undefined,
      semester: undefined,
    };
  }
  if (params.periodType === 'quarter') {
    return {
      period_type: 'quarter',
      year: params.year,
      quarter: params.quarter,
      month: undefined,
      semester: undefined,
    };
  }
  if (params.periodType === 'semester') {
    return {
      period_type: 'semester',
      year: params.year,
      semester: params.semester,
      quarter: undefined,
      month: undefined,
    };
  }
  return {
    period_type: 'year',
    year: params.year,
    month: undefined,
    quarter: undefined,
    semester: undefined,
  };
}

/**
 * Cross-frequency roll-up matcher for quarterly evaluation windows:
 * - Exact period label match
 * - Same year + exact quarter match
 * - Same year + month inside target quarter
 * - Same year + semester covering target quarter (S1 -> TW1/TW2, S2 -> TW3/TW4)
 * - Same year + explicit yearly schedule (period_type === 'year' or no sub-period)
 */
export function doesScheduleMatchQuarter(
  row: {
    periodLabel: string;
    periodType?: SchedulePeriodType;
    year: number;
    quarter?: number;
    month?: number;
    semester?: number;
  },
  targetPeriodLabel: string,
  targetYear: number,
  targetQuarter: 1 | 2 | 3 | 4
): boolean {
  if (row.periodLabel === targetPeriodLabel) return true;
  if (row.year !== targetYear) return false;
  if (row.quarter === targetQuarter) return true;
  if (row.month && row.month >= 1 && row.month <= 12) {
    return Math.ceil(row.month / 3) === targetQuarter;
  }
  if (row.semester === 1 || row.semester === 2) {
    return row.semester === 1 ? targetQuarter <= 2 : targetQuarter >= 3;
  }
  if (
    row.periodType === 'year' ||
    (row.quarter == null && row.month == null && row.semester == null)
  ) {
    return true;
  }
  return false;
}
