import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  GitCompare,
  Printer,
  RotateCcw,
  Share2,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import { RichTextContent } from '../components/RichText';
import {
  computeCaseStudyAverageScore,
  formatCaseStudySummaryText,
  isCaseStudyEssay,
} from '../utils/essayHelpers';
import type { EssaySubAnswer } from '../types';
import {
  formatAreaLabel,
  formatEmployeeParallelSummary,
  formatEmployeeStatusWithPosition,
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
} from '../utils/formatters';
import {
  assignRanks,
  canUserViewAssessorNames,
  computeGroupAssessmentMatrix,
  computeStandaloneRecap,
  formatScoreInScale,
  getScaleLabel,
  getVisibleStoreIdsForUser,
  type StandaloneScoreRow,
} from '../utils/scoringEngine';
import {
  exportGroupMatrixToExcel,
  exportStandaloneToExcel,
} from '../utils/excelExport';
import {
  Card,
  EmptyState,
  Modal,
  PageHeader,
  SemanticStatusText,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  matchesMultiFilter,
  parseMultiFilter,
  TablePaginationFooter,
  TableToolbar,
  useTableState,
  type TableFilterField,
} from '../components/TableControls';
import {
  RowActionMenu,
  SortableTh,
  sortRowsByState,
  useColumnSort,
} from '../components/TableActions';
import {
  EMPTY_RELATIONAL_FILTER,
  RelationalFilterFields,
  applyRelationalFilterChange,
  computeRelationalFilterOptions,
  hasActiveRelationalFilter,
  matchesRelationalFilter,
  resolveEmployeeAreaId,
  type RelationalAssessmentFilter,
} from '../components/DashboardFilterControls';
import {
  ModeComparePanel,
  createDefaultCompareSlots,
  type CompareSlot,
} from '../components/ModeCompareModal';
import { SearchableSelect } from '../components/SearchableSelect';

type DashboardTab = 'overview' | 'standalone' | 'group-matrix';

const DONUT_COLORS = ['#F09E0F', '#16A34A', '#DC2626'];

const DASHBOARD_TAB_KEY = 'portal_penilaian_tab_dashboard';

export const DashboardPage: React.FC = () => {
  const { db, currentUser, mutateDb } = useApp();
  const { theme } = useTheme();
  const { showToast } = useToast();
  const isDark = theme === 'dark';

  const chartGridStroke = isDark ? '#1E293B' : '#E2E8F0';
  const chartTickFill = isDark ? '#94A3B8' : '#64748B';
  const chartTooltipStyle: React.CSSProperties = isDark
    ? {
        backgroundColor: '#0F172A',
        borderColor: '#334155',
        borderRadius: '8px',
        color: '#F1F5F9',
        fontSize: '12px',
      }
    : {
        backgroundColor: '#FFFFFF',
        borderColor: '#E2E8F0',
        borderRadius: '8px',
        color: '#0F172A',
        fontSize: '12px',
      };
  const chartSecondarySlate = isDark ? '#94A3B8' : '#0F172A';

  const [activeTab, setActiveTab] = useState<DashboardTab>(() => {
    try {
      const saved = window.localStorage.getItem(DASHBOARD_TAB_KEY);
      if (saved === 'overview' || saved === 'standalone' || saved === 'group-matrix') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'overview';
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(DASHBOARD_TAB_KEY, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  // Selected Group Assessment ID for Tab 3
  const [selectedGaId, setSelectedGaId] = useState(
    db.group_assessments[0]?.id || ''
  );

  // Modals
  const [detailRow, setDetailRow] = useState<StandaloneScoreRow | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [sharePeriod, setSharePeriod] = useState('TW2 2026');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareSlots, setCompareSlots] = useState<CompareSlot[]>(() =>
    createDefaultCompareSlots()
  );
  const [printEmployeeNip, setPrintEmployeeNip] = useState<string | null>(null);

  // Manual Essay Grading inside Detail Modal
  const [essayGradeInputs, setEssayGradeInputs] = useState<Record<string, string>>({});

  // Top Dashboard Filter Panel state (for SuperAdmin, Admin, SuperUser)
  const [dashFilter, setDashFilter] = useState<RelationalAssessmentFilter>(
    EMPTY_RELATIONAL_FILTER
  );
  const [gaStageLabel, setGaStageLabel] = useState('ALL');
  const [gaTrackingMonth, setGaTrackingMonth] = useState('ALL');

  const visibleStoreIds = useMemo(
    () => (currentUser ? getVisibleStoreIdsForUser(currentUser, db) : null),
    [currentUser, db]
  );
  const scopedStores = useMemo(
    () =>
      db.stores.filter((s) => !visibleStoreIds || visibleStoreIds.includes(s.id)),
    [db.stores, visibleStoreIds]
  );

  const rawStandalone = useMemo(
    () => (currentUser ? computeStandaloneRecap(db, currentUser) : []),
    [db, currentUser]
  );

  const uniquePeriods = useMemo(
    () => Array.from(new Set(rawStandalone.map((r) => r.periodLabel))),
    [rawStandalone]
  );

  // Unified relational cascading filter options for Top Dashboard Filter Bar
  const dashFilterOptions = useMemo(
    () => computeRelationalFilterOptions(dashFilter, db, scopedStores, rawStandalone),
    [dashFilter, db, scopedStores, rawStandalone]
  );

  const filteredDashboardRows = useMemo(() => {
    if (!currentUser || currentUser.role === 'User') return rawStandalone;
    return rawStandalone.filter((r) => matchesRelationalFilter(r, dashFilter, db));
  }, [currentUser, rawStandalone, dashFilter, db]);

  const standaloneFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'area_id',
        label: 'Area',
        multi: true,
        options: db.areas.map((a) => ({ value: a.id, label: formatAreaLabel(a) })),
      },
      {
        key: 'store_id',
        label: 'Toko',
        multi: true,
        dependsOn: ['area_id'],
        options: scopedStores.map((s) => ({
          value: s.id,
          label: formatStoreLabel(s),
        })),
        getOptions: (draft) => {
          const selAreas = parseMultiFilter(draft.area_id);
          return scopedStores
            .filter(
              (s) =>
                selAreas.length === 0 ||
                selAreas.includes((s.area_id || '').trim())
            )
            .map((s) => ({
              value: s.id,
              label: formatStoreLabel(s),
            }));
        },
      },
      {
        key: 'position_id',
        label: 'Posisi / Jabatan',
        multi: true,
        options: db.positions.map((p) => ({
          value: p.id,
          label: formatPositionLabel(p),
        })),
      },
      {
        key: 'employment_status',
        label: 'Status Karyawan',
        multi: true,
        options: getEmploymentStatusOptions(db).map((st) => ({
          value: st,
          label: st,
        })),
      },
      {
        key: 'assessment_group_id',
        label: 'Kelompok Penilaian',
        multi: true,
        options: db.assessment_groups.map((ag) => ({
          value: ag.id,
          label: ag.name,
        })),
      },
      {
        key: 'assessment_id',
        label: 'Instrumen Penilaian',
        multi: true,
        dependsOn: ['assessment_group_id'],
        options: db.assessments.map((a) => ({ value: a.id, label: a.name })),
        getOptions: (draft) => {
          const selGroups = parseMultiFilter(draft.assessment_group_id);
          return db.assessments
            .filter(
              (a) =>
                selGroups.length === 0 ||
                selGroups.includes(a.assessment_group_id)
            )
            .map((a) => ({ value: a.id, label: a.name }));
        },
      },
      {
        key: 'period',
        label: 'Periode',
        multi: true,
        options: uniquePeriods.map((p) => ({ value: p, label: p })),
      },
    ],
    [db, scopedStores, uniquePeriods]
  );

  const standaloneTable = useTableState(filteredDashboardRows, {
    filterFn: (r, searchLower, appliedFilters) => {
      if (!matchesMultiFilter(appliedFilters.area_id, r.employee.area_id)) {
        return false;
      }
      if (!matchesMultiFilter(appliedFilters.store_id, r.employee.store_id)) {
        return false;
      }
      if (
        !matchesMultiFilter(appliedFilters.position_id, r.effectivePositionId)
      ) {
        return false;
      }
      if (
        !matchesMultiFilter(
          appliedFilters.employment_status,
          r.effectiveEmploymentStatus
        )
      ) {
        return false;
      }
      if (
        !matchesMultiFilter(
          appliedFilters.assessment_group_id,
          r.assessmentGroupId
        )
      ) {
        return false;
      }
      if (
        !matchesMultiFilter(appliedFilters.assessment_id, r.assessmentId)
      ) {
        return false;
      }
      if (!matchesMultiFilter(appliedFilters.period, r.periodLabel)) {
        return false;
      }
      if (!searchLower) return true;

      return [
        r.employee.name,
        r.employee.nickname || '',
        r.employee.nip,
        r.effectiveEmploymentStatus,
        r.employee.employment_status,
        r.storeName,
        r.positionName,
        r.assessmentName,
        r.assessmentGroupName,
        r.periodLabel,
        r.stageLabel || '',
        r.trackingMonthNumber ? `Bulan ke-${r.trackingMonthNumber}` : '',
        r.standardLabel,
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
  });

  const standaloneSort = useColumnSort<
    | 'rank'
    | 'employee'
    | 'store_position'
    | 'assessment'
    | 'period'
    | 'questionnaire'
    | 'presence'
    | 'final_score'
    | 'status'
  >();

  const rankedStandalone = useMemo(
    () => assignRanks(standaloneTable.filteredItems),
    [standaloneTable.filteredItems]
  );

  const sortedRankedStandalone = useMemo(
    () =>
      sortRowsByState(rankedStandalone, standaloneSort.sort, {
        rank: (r) => r.rank,
        employee: (r) => r.employee.name,
        store_position: (r) => `${r.storeName} ${r.positionName}`,
        assessment: (r) => r.assessmentName,
        period: (r) => r.periodLabel,
        questionnaire: (r) => r.questionnaireScore,
        presence: (r) => r.presenceScore,
        final_score: (r) => r.finalScore,
        status: (r) => r.standardLabel,
      }),
    [rankedStandalone, standaloneSort.sort]
  );

  const paginatedStandalone = useMemo(() => {
    const start = (standaloneTable.page - 1) * standaloneTable.pageSize;
    return sortedRankedStandalone.slice(start, start + standaloneTable.pageSize);
  }, [sortedRankedStandalone, standaloneTable.page, standaloneTable.pageSize]);

  // KPI Metrics for Tab 1 (responds to top Dashboard Filter Panel)
  const kpiStats = useMemo(() => {
    if (!currentUser) {
      return {
        completionPct: 0,
        completed: 0,
        totalTasks: 0,
        avgScore: 0,
        activeRefreshCount: 0,
        topPerformer: null,
      };
    }
    const scopedAssignments = db.assessment_assignments.filter((asg) => {
      const targetEmp = db.employees.find((e) => e.nip === asg.target_employee_nip);
      if (!targetEmp) return false;
      if (currentUser.role === 'User') return targetEmp.nip === currentUser.nip;
      if (visibleStoreIds && !visibleStoreIds.includes(targetEmp.store_id))
        return false;
      if (dashFilter.areaId !== 'ALL') {
        const empAreaId = resolveEmployeeAreaId(targetEmp, db.stores);
        if (empAreaId !== dashFilter.areaId) return false;
      }
      const targetPosId = asg.target_position_id_snapshot || targetEmp.position_id;
      if (dashFilter.divisionId !== 'ALL') {
        const pos = db.positions.find((p) => p.id === targetPosId);
        const targetDivId = (pos?.division_id || targetEmp.division_id || '').trim();
        if (targetDivId !== dashFilter.divisionId) return false;
      }
      if (dashFilter.storeId !== 'ALL' && targetEmp.store_id !== dashFilter.storeId)
        return false;
      if (dashFilter.employeeNip !== 'ALL' && targetEmp.nip !== dashFilter.employeeNip)
        return false;
      if (dashFilter.positionId !== 'ALL' && targetPosId !== dashFilter.positionId) {
        return false;
      }
      const sch = db.scheduled_assessments.find(
        (s) => s.id === asg.scheduled_assessment_id
      );
      const asm = db.assessments.find((a) => a.id === asg.assessment_id);
      if (
        dashFilter.assessmentGroupId !== 'ALL' &&
        asm?.assessment_group_id !== dashFilter.assessmentGroupId
      ) {
        return false;
      }
      if (
        dashFilter.assessmentId !== 'ALL' &&
        asg.assessment_id !== dashFilter.assessmentId
      ) {
        return false;
      }
      if (
        dashFilter.year !== 'ALL' &&
        String(sch?.year ?? '') !== dashFilter.year
      ) {
        return false;
      }
      if (
        dashFilter.periodLabel !== 'ALL' &&
        sch?.period_label !== dashFilter.periodLabel
      ) {
        return false;
      }
      if (
        dashFilter.stageLabel !== 'ALL' &&
        (sch?.stage_label || '') !== dashFilter.stageLabel
      ) {
        return false;
      }
      if (
        dashFilter.trackingMonth !== 'ALL' &&
        sch?.tracking_month_number !== Number(dashFilter.trackingMonth)
      ) {
        return false;
      }
      return true;
    });
    const completed = scopedAssignments.filter((a) => a.status === 'completed').length;
    const completionPct =
      scopedAssignments.length > 0
        ? Math.round((completed / scopedAssignments.length) * 100)
        : 0;

    const avgScore =
      filteredDashboardRows.length > 0
        ? Number(
            (
              filteredDashboardRows.reduce((sum, r) => sum + r.finalScore, 0) /
              filteredDashboardRows.length
            ).toFixed(1)
          )
        : 0;

    const activeRefreshCount = db.employee_refresh_programs.filter((rp) => {
      if (rp.status !== 'Aktif') return false;
      if (currentUser.role === 'User') return rp.employee_nip === currentUser.nip;
      if (visibleStoreIds && !visibleStoreIds.includes(rp.store_id)) return false;
      if (dashFilter.areaId !== 'ALL') {
        const st = db.stores.find((s) => s.id === rp.store_id);
        const emp = db.employees.find((e) => e.nip === rp.employee_nip);
        const rpAreaId = (st?.area_id || emp?.area_id || '').trim();
        if (rpAreaId !== dashFilter.areaId) return false;
      }
      if (dashFilter.divisionId !== 'ALL' || dashFilter.positionId !== 'ALL') {
        const emp = db.employees.find((e) => e.nip === rp.employee_nip);
        if (dashFilter.positionId !== 'ALL' && emp?.position_id !== dashFilter.positionId) {
          return false;
        }
        if (dashFilter.divisionId !== 'ALL') {
          const pos = db.positions.find((p) => p.id === emp?.position_id);
          const rpDivId = (emp?.division_id || pos?.division_id || '').trim();
          if (rpDivId !== dashFilter.divisionId) return false;
        }
      }
      if (dashFilter.storeId !== 'ALL' && rp.store_id !== dashFilter.storeId) return false;
      if (dashFilter.employeeNip !== 'ALL' && rp.employee_nip !== dashFilter.employeeNip)
        return false;
      return true;
    }).length;

    const topPerformer = filteredDashboardRows[0] || null;

    return {
      completionPct,
      completed,
      totalTasks: scopedAssignments.length,
      avgScore,
      activeRefreshCount,
      topPerformer,
    };
  }, [db, currentUser, visibleStoreIds, filteredDashboardRows, dashFilter]);

  // Charts Data for Tab 1
  const donutData = useMemo(() => {
    const sangatLayak = filteredDashboardRows.filter((r) => r.finalScore >= 85).length;
    const layak = filteredDashboardRows.filter(
      (r) => r.finalScore >= 70 && r.finalScore < 85
    ).length;
    const trigger = filteredDashboardRows.filter((r) => r.finalScore < 70).length;
    return [
      { name: 'Sangat Layak (>=85)', value: sangatLayak },
      { name: 'Layak (70–84.9)', value: layak },
      { name: 'Perlu Pembinaan (<70)', value: trigger },
    ].filter((d) => d.value > 0);
  }, [filteredDashboardRows]);

  const trendLineData = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const r of filteredDashboardRows) {
      const extraTags = [
        r.stageLabel || '',
        r.trackingMonthNumber ? `Bulan ke-${r.trackingMonthNumber}` : '',
      ].filter(Boolean);
      const label =
        extraTags.length > 0
          ? `${r.periodLabel} (${extraTags.join(' · ')})`
          : r.periodLabel;
      const cur = map.get(label) || { sum: 0, count: 0 };
      cur.sum += r.finalScore;
      cur.count += 1;
      map.set(label, cur);
    }
    return Array.from(map.entries()).map(([period, val]) => ({
      period,
      rataRata: Number((val.sum / val.count).toFixed(1)),
    }));
  }, [filteredDashboardRows]);

  const storeBarData = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const r of filteredDashboardRows) {
      const cur = map.get(r.storeName) || { sum: 0, count: 0 };
      cur.sum += r.finalScore;
      cur.count += 1;
      map.set(r.storeName, cur);
    }
    return Array.from(map.entries()).map(([toko, val]) => ({
      toko: toko.replace('Toko ', ''),
      skor: Number((val.sum / val.count).toFixed(1)),
    }));
  }, [filteredDashboardRows]);

  // Group Assessment Matrix for Tab 3
  const selectedGa = db.group_assessments.find((g) => g.id === selectedGaId);
  const groupPeriods = useMemo(() => {
    if (!selectedGa) return [];
    const list: string[] = [];
    for (let y = 0; y < selectedGa.max_reset_years; y++) {
      const yr = selectedGa.start_year + y;
      list.push(`TW1 ${yr}`, `TW2 ${yr}`, `TW3 ${yr}`, `TW4 ${yr}`);
    }
    return list;
  }, [selectedGa]);

  // Contextual Stage & Bulan ke-n options for Selected Group Assessment (Tab 3)
  const { gaStageOptions, gaTrackingMonthOptions } = useMemo(() => {
    if (!selectedGa) {
      return { gaStageOptions: [] as string[], gaTrackingMonthOptions: [] as number[] };
    }
    const compGroupIds = new Set(
      selectedGa.components.map((c) => c.assessment_group_id)
    );
    const candidateAssessments = db.assessments.filter((a) =>
      compGroupIds.has(a.assessment_group_id)
    );
    const candidateIds = new Set(candidateAssessments.map((a) => a.id));

    const stageSet = new Set<string>();
    const monthSet = new Set<number>();

    for (const a of candidateAssessments) {
      for (const st of a.stage_options || []) {
        if (st.trim()) stageSet.add(st.trim());
      }
      if (a.track_month_sequence) {
        const maxM = Math.min(24, Math.max(1, a.max_tracking_months || 3));
        for (let m = 1; m <= maxM; m += 1) {
          monthSet.add(m);
        }
      }
    }

    for (const s of db.scheduled_assessments) {
      if (!candidateIds.has(s.assessment_id)) continue;
      if (s.stage_label?.trim()) stageSet.add(s.stage_label.trim());
      if (typeof s.tracking_month_number === 'number' && s.tracking_month_number >= 1) {
        monthSet.add(s.tracking_month_number);
      }
    }

    return {
      gaStageOptions: Array.from(stageSet),
      gaTrackingMonthOptions: Array.from(monthSet).sort((a, b) => a - b),
    };
  }, [selectedGa, db.assessments, db.scheduled_assessments]);

  const effectiveGaStage =
    gaStageOptions.length > 0 && gaStageOptions.includes(gaStageLabel)
      ? gaStageLabel
      : 'ALL';

  const effectiveGaTrackingMonth: number | 'ALL' =
    gaTrackingMonthOptions.length > 0 &&
    gaTrackingMonth !== 'ALL' &&
    gaTrackingMonthOptions.includes(Number(gaTrackingMonth))
      ? Number(gaTrackingMonth)
      : 'ALL';

  const groupMatrixRows = useMemo(() => {
    if (!currentUser || !selectedGaId) return [];
    const gaOptions =
      effectiveGaStage !== 'ALL' || effectiveGaTrackingMonth !== 'ALL'
        ? {
            stageLabel: effectiveGaStage !== 'ALL' ? effectiveGaStage : undefined,
            trackingMonthNumber:
              effectiveGaTrackingMonth !== 'ALL' ? effectiveGaTrackingMonth : undefined,
          }
        : undefined;
    return computeGroupAssessmentMatrix(db, currentUser, selectedGaId, gaOptions).filter(
      (r) => {
        if (dashFilter.areaId !== 'ALL') {
          const areaId = resolveEmployeeAreaId(r.employee, db.stores);
          if (areaId !== dashFilter.areaId) return false;
        }
        if (dashFilter.divisionId !== 'ALL') {
          const pos = db.positions.find((p) => p.id === r.effectivePositionId);
          const divId = (pos?.division_id || r.employee.division_id || '').trim();
          if (divId !== dashFilter.divisionId) return false;
        }
        if (dashFilter.storeId !== 'ALL' && r.employee.store_id !== dashFilter.storeId)
          return false;
        if (dashFilter.employeeNip !== 'ALL' && r.employee.nip !== dashFilter.employeeNip)
          return false;
        if (
          dashFilter.positionId !== 'ALL' &&
          r.effectivePositionId !== dashFilter.positionId
        ) {
          return false;
        }
        return true;
      }
    );
  }, [
    db,
    currentUser,
    selectedGaId,
    effectiveGaStage,
    effectiveGaTrackingMonth,
    dashFilter.areaId,
    dashFilter.divisionId,
    dashFilter.storeId,
    dashFilter.employeeNip,
    dashFilter.positionId,
  ]);

  const groupMatrixFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'store',
        label: 'Toko',
        multi: true,
        options: scopedStores.map((s) => ({
          value: s.id,
          label: formatStoreLabel(s),
        })),
      },
      {
        key: 'trigger_status',
        label: 'Status Trigger',
        multi: false,
        options: [
          { value: 'triggered', label: 'Sedang Sanksi / Trigger' },
          { value: 'safe', label: 'Aman / Pulih' },
        ],
      },
    ],
    [scopedStores]
  );

  const groupMatrixSort = useColumnSort<string>();

  const sortedGroupMatrixRows = useMemo(() => {
    const sort = groupMatrixSort.sort;
    if (!sort) return groupMatrixRows;
    if (sort.key.startsWith('period:')) {
      const periodKey = sort.key.slice('period:'.length);
      return sortRowsByState(groupMatrixRows, { key: 'period', dir: sort.dir }, {
        period: (row) => row.periodCells[periodKey]?.score ?? null,
      });
    }
    return sortRowsByState(groupMatrixRows, sort, {
      employee: (row) => row.employee.name,
      year1: (row) => row.year1Average ?? null,
      year2: (row) => row.year2Average ?? null,
      cycle: (row) => row.cycleFinalScore ?? null,
      status: (row) => row.activeSanction || row.recoveryStatus,
      logs: (row) => row.monthlyLogsSummary,
      recommendation: (row) => row.recommendation,
    });
  }, [groupMatrixRows, groupMatrixSort.sort]);

  const groupMatrixTable = useTableState(sortedGroupMatrixRows, {
    filterFn: (row, searchLower, appliedFilters) => {
      if (!matchesMultiFilter(appliedFilters.store, row.employee.store_id)) {
        return false;
      }
      if (appliedFilters.trigger_status === 'triggered' && !row.activeSanction) {
        return false;
      }
      if (appliedFilters.trigger_status === 'safe' && row.activeSanction) {
        return false;
      }
      if (!searchLower) return true;

      return [
        row.employee.name,
        row.employee.nickname || '',
        row.employee.nip,
        row.storeName,
        row.positionName,
        row.activeSanction || '',
        row.recoveryStatus,
        row.recommendation,
        row.monthlyLogsSummary,
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
  });

  // Share Results handler (SuperUser)
  const handleShareStoreResults = () => {
    if (!currentUser) return;
    const storeId = scopedStores[0]?.id || currentUser.store_id;
    const storeEmployees = db.employees
      .filter((e) => e.is_active && e.store_id === storeId && e.role === 'User')
      .map((e) => e.nip);

    mutateDb((prev) => ({
      ...prev,
      assessment_share_logs: [
        ...prev.assessment_share_logs.filter(
          (l) => !(l.store_id === storeId && l.period_label === sharePeriod)
        ),
        {
          id: newUuid(),
          store_id: storeId,
          period_label: sharePeriod,
          shared_by_nip: currentUser.nip,
          shared_at: new Date().toISOString(),
          target_employee_nips: storeEmployees,
        },
      ],
    }));

    setShareModalOpen(false);
    showToast(
      'Hasil Penilaian Dibagikan',
      `Karyawan di ${scopedStores[0] ? formatStoreLabel(scopedStores[0]) : storeId} kini dapat melihat rapor periode ${sharePeriod}.`
    );
  };

  // Manual Essay Grading Save
  const handleSaveManualEssayGrade = (
    scheduleId: string,
    targetNip: string,
    assessorNip: string,
    questionId: string
  ) => {
    const rawVal = Number(essayGradeInputs[`${assessorNip}_${questionId}`]);
    if (Number.isNaN(rawVal) || rawVal < 0 || rawVal > 100) {
      showToast('Nilai Tidak Valid', 'Masukkan skor Essay antara 0 sampai 100.', 'error');
      return;
    }

    mutateDb((prev) => ({
      ...prev,
      assessment_assignments: prev.assessment_assignments.map((asg) => {
        if (
          asg.scheduled_assessment_id === scheduleId &&
          asg.target_employee_nip === targetNip &&
          asg.assessor_nip === assessorNip
        ) {
          return {
            ...asg,
            answers: asg.answers.map((ans) =>
              ans.question_id === questionId
                ? { ...ans, numeric_score: rawVal, is_essay_graded: true }
                : ans
            ),
          };
        }
        return asg;
      }),
    }));

    showToast('Nilai Essay Disimpan', `Skor manual ${rawVal} berhasil diperbarui.`);
  };

  const handleSaveCaseStudyEssayGrade = (
    scheduleId: string,
    targetNip: string,
    assessorNip: string,
    questionId: string
  ) => {
    const q = db.questions.find((item) => item.id === questionId);
    const subQuestions = q?.essay_sub_questions || [];
    if (!q || subQuestions.length === 0) return;

    const existingAsg = db.assessment_assignments.find(
      (a) =>
        a.scheduled_assessment_id === scheduleId &&
        a.target_employee_nip === targetNip &&
        a.assessor_nip === assessorNip
    );
    const existingAns = existingAsg?.answers.find(
      (a) => a.question_id === questionId
    );
    const existingSubMap = new Map(
      (existingAns?.essay_sub_answers || []).map((sa) => [sa.sub_question_id, sa])
    );

    const nextSubAnswers: EssaySubAnswer[] = [];
    for (let sIdx = 0; sIdx < subQuestions.length; sIdx++) {
      const sq = subQuestions[sIdx];
      const existingSub = existingSubMap.get(sq.id);
      const inputKey = `${assessorNip}_${questionId}_${sq.id}`;
      const noteKey = `${assessorNip}_${questionId}_${sq.id}__note`;
      const rawStr =
        essayGradeInputs[inputKey] !== undefined
          ? essayGradeInputs[inputKey].trim()
          : existingSub?.is_graded && typeof existingSub.numeric_score === 'number'
            ? String(existingSub.numeric_score)
            : '';

      if (rawStr !== '') {
        const numVal = Number(rawStr);
        if (Number.isNaN(numVal) || numVal < 0 || numVal > 100) {
          showToast(
            'Nilai Tidak Valid',
            `Masukkan skor antara 0 sampai 100 untuk sub-pertanyaan #${sIdx + 1}.`,
            'error'
          );
          return;
        }
        nextSubAnswers.push({
          sub_question_id: sq.id,
          text: existingSub?.text || '',
          numeric_score: numVal,
          is_graded: true,
          grader_note:
            essayGradeInputs[noteKey] !== undefined
              ? essayGradeInputs[noteKey].trim() || undefined
              : existingSub?.grader_note,
        });
      } else {
        nextSubAnswers.push({
          sub_question_id: sq.id,
          text: existingSub?.text || '',
          numeric_score: undefined,
          is_graded: false,
          grader_note:
            essayGradeInputs[noteKey] !== undefined
              ? essayGradeInputs[noteKey].trim() || undefined
              : existingSub?.grader_note,
        });
      }
    }

    const avgResult = computeCaseStudyAverageScore(subQuestions, nextSubAnswers);
    if (avgResult.gradedCount === 0) {
      showToast(
        'Skor Belum Diisi',
        'Masukkan minimal 1 skor sub-pertanyaan (0–100) sebelum menyimpan.',
        'error'
      );
      return;
    }

    const summaryText = formatCaseStudySummaryText(subQuestions, nextSubAnswers);

    mutateDb((prev) => ({
      ...prev,
      assessment_assignments: prev.assessment_assignments.map((asg) => {
        if (
          asg.scheduled_assessment_id === scheduleId &&
          asg.target_employee_nip === targetNip &&
          asg.assessor_nip === assessorNip
        ) {
          return {
            ...asg,
            answers: asg.answers.map((ans) =>
              ans.question_id === questionId
                ? {
                    ...ans,
                    essay_text: summaryText,
                    essay_sub_answers: nextSubAnswers,
                    numeric_score: avgResult.allGraded
                      ? avgResult.average
                      : undefined,
                    is_essay_graded: avgResult.allGraded,
                  }
                : ans
            ),
          };
        }
        return asg;
      }),
    }));

    showToast(
      'Nilai Studi Kasus Disimpan',
      avgResult.allGraded
        ? `Seluruh ${avgResult.totalCount} sub-pertanyaan dinilai. Rata-rata akhir: ${avgResult.average}.`
        : `${avgResult.gradedCount} dari ${avgResult.totalCount} sub-pertanyaan dinilai. Lengkapi sisanya agar rata-rata akhir aktif.`
    );
  };

  const handlePrintRapor = (nip?: string) => {
    const targetNip =
      nip || rawStandalone[0]?.employee.nip || currentUser?.nip || '';
    setPrintEmployeeNip(targetNip);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const printTargetEmp = db.employees.find((e) => e.nip === printEmployeeNip);
  const printTargetScores = rawStandalone.filter(
    (r) => r.employee.nip === printEmployeeNip
  );

  if (!currentUser) return null;

  // Assessor visibility check per Kelompok Penilaian for Detail Modal
  const canSeeAssessorNames = (row: StandaloneScoreRow) =>
    canUserViewAssessorNames(currentUser, row.assessmentGroupId, db);

  const canSeePsychometricProfile = (row: StandaloneScoreRow) => {
    if (!row.psychometricProfile) return false;
    if (currentUser.role === 'SuperAdmin' || currentUser.role === 'Admin') return true;
    return Boolean(row.psychometricProfile.show_profile_to_participant);
  };

  const canSeeGroupPsychometricProfile = (
    prof?: import('../types').PsychometricProfileResult | null
  ) => {
    if (!prof) return false;
    if (currentUser.role === 'SuperAdmin' || currentUser.role === 'Admin') return true;
    return Boolean(prof.show_profile_to_participant);
  };

  const currentUserStore = db.stores.find((s) => s.id === currentUser.store_id);
  const currentUserStoreLabel = currentUserStore
    ? formatStoreLabel(currentUserStore)
    : currentUser.store_id || '';
  const hasCurrentUserStore = Boolean(currentUserStoreLabel.trim());
  const currentUserNickname = currentUser.nickname?.trim() || '';
  const showDistinctNickname = Boolean(
    currentUserNickname &&
      currentUserNickname.toLowerCase() !== currentUser.name.trim().toLowerCase()
  );
  const isUserRole = currentUser.role === 'User';
  const hasTopFilterActive = hasActiveRelationalFilter(dashFilter);

  const resetTopFilters = () => {
    setDashFilter(EMPTY_RELATIONAL_FILTER);
  };

  return (
    <div className="space-y-6">
      {!isUserRole && compareOpen ? (
        <ModeComparePanel
          onBack={() => {
            setCompareOpen(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          slots={compareSlots}
          setSlots={setCompareSlots}
          db={db}
          scopedStores={scopedStores}
          rows={rawStandalone}
          isDark={isDark}
          chartGridStroke={chartGridStroke}
          chartTickFill={chartTickFill}
          chartTooltipStyle={chartTooltipStyle}
          chartSecondarySlate={chartSecondarySlate}
        />
      ) : (
      <div className="no-print space-y-6">
        <PageHeader
          title="Dashboard Penilaian"
          subtitle={
            isUserRole
              ? 'Rapor hasil penilaian pribadi yang telah dibagikan oleh pengelola toko Anda.'
              : 'Rekapitulasi skor kinerja, peringkat dinamis, matriks grup asesment, serta pemantauan program pembinaan.'
          }
          actions={
            <>
              {currentUser.role === 'SuperUser' && (
                <button
                  type="button"
                  onClick={() => setShareModalOpen(true)}
                  aria-label="Bagikan Hasil ke Karyawan"
                  title="Bagikan Hasil ke Karyawan"
                  className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  <span className="hidden sm:inline">Bagikan Hasil ke Karyawan</span>
                </button>
              )}
              {!isUserRole && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setCompareOpen(true);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    aria-label="Mode Compare"
                    title="Mode Compare"
                    className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sm:px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <GitCompare className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-orange-600 dark:text-orange-400" />
                    <span className="hidden sm:inline">Mode Compare</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      activeTab === 'group-matrix'
                        ? exportGroupMatrixToExcel(groupMatrixTable.filteredItems, groupPeriods)
                        : exportStandaloneToExcel(
                            rankedStandalone,
                            'Rekap_Penilaian_HOD.xlsx',
                            currentUser.role
                          )
                    }
                    aria-label="Export Excel"
                    title="Export Excel"
                    className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sm:px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="hidden sm:inline">Export Excel</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() =>
                  handlePrintRapor(
                    isUserRole ? currentUser.nip : rankedStandalone[0]?.employee.nip
                  )
                }
                aria-label="Cetak Rapor PDF"
                title="Cetak Rapor PDF"
                className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sm:px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-slate-600 dark:text-slate-400" />
                <span className="hidden sm:inline">Cetak Rapor PDF</span>
              </button>
            </>
          }
        />

        {/* Account Identity Banner (ALL Roles) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight leading-snug">
                <span className="break-words">{currentUser.name}</span>
                <span className="text-xs sm:text-[0.93em] font-semibold text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  ({currentUser.nip})
                </span>
                {hasCurrentUserStore && (
                  <>
                    <span
                      className="hidden sm:inline font-normal text-slate-300 dark:text-slate-600"
                      aria-hidden="true"
                    >
                      -
                    </span>
                    <span className="hidden sm:inline font-semibold text-slate-800 dark:text-slate-200 break-words">
                      {currentUserStoreLabel}
                    </span>
                  </>
                )}
              </div>
              {hasCurrentUserStore && (
                <p className="mt-0.5 sm:hidden text-xs font-medium text-slate-600 dark:text-slate-300 leading-snug break-words">
                  {currentUserStoreLabel}
                </p>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-x-3 sm:gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 leading-snug">
                {showDistinctNickname && (
                  <>
                    <span className="break-words">
                      Nama Panggilan:{' '}
                      <strong className="font-semibold text-slate-800 dark:text-slate-200">
                        {currentUserNickname}
                      </strong>
                    </span>
                    <span
                      className="hidden sm:inline text-slate-300 dark:text-slate-600"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                  </>
                )}
                <span className="whitespace-nowrap">
                  Akses:{' '}
                  <strong className="font-semibold text-orange-700 dark:text-orange-400">
                    {currentUser.role}
                  </strong>
                </span>
              </div>
            </div>
        </div>

        {/* Role User: Langsung Tampilkan Rekap Rapor Nilai Pribadi */}
        {isUserRole ? (
          <div className="space-y-4">
            {rawStandalone.length === 0 ? (
              <EmptyState
                icon={<Award className="h-6 w-6" />}
                title="Belum Ada Rapor Penilaian"
                description="Rapor penilaian Anda belum dibagikan oleh Store Manager / pengelola toko atau belum tersedia."
              />
            ) : (
              <Card className="overflow-hidden">
                <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Rekap Rapor Nilai Pribadi
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Seluruh riwayat nilai resmi Anda tersimpan berdasarkan NIP dan tetap utuh lintas mutasi toko atau jabatan.
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                      <tr>
                        <SortableTh
                          label="Penilaian & Kelompok"
                          sortKey="assessment"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[210px] px-4 py-3"
                        />
                        <SortableTh
                          label="Periode & Tahap"
                          sortKey="period"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[140px] px-4 py-3"
                        />
                        <SortableTh
                          label="Posisi Saat Penilaian"
                          sortKey="store_position"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[170px] px-4 py-3"
                        />
                        <SortableTh
                          label="Kuesioner"
                          sortKey="questionnaire"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          align="right"
                          className="min-w-[90px] px-4 py-3"
                        />
                        <SortableTh
                          label="Presensi"
                          sortKey="presence"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          align="right"
                          className="min-w-[85px] px-4 py-3"
                        />
                        <SortableTh
                          label="Skor Akhir"
                          sortKey="final_score"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          align="right"
                          className="min-w-[90px] px-4 py-3"
                        />
                        <SortableTh
                          label="Status Kelulusan"
                          sortKey="status"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[155px] px-4 py-3"
                        />
                        <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {sortedRankedStandalone.map((row) => (
                        <tr
                          key={`${row.scheduleId}_${row.employee.nip}`}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.assessmentName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.assessmentGroupName}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-800 dark:text-slate-200">{row.periodLabel}</p>
                            {(row.stageLabel || row.trackingMonthNumber) && (
                              <p className="font-mono text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                                {[
                                  row.stageLabel || '',
                                  row.trackingMonthNumber
                                    ? `Bulan ke-${row.trackingMonthNumber}`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            <p className="text-slate-800 dark:text-slate-200">{row.positionName}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {row.effectiveEmploymentStatus}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {row.questionnaireScore}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {row.presenceScore !== null ? row.presenceScore : '-'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-orange-600 dark:text-orange-400">
                            {row.psychometricProfile?.total_score_mode === 'raw_sum' ? (
                              <div>
                                <span>{row.psychometricProfile.display_total_label}</span>
                                <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                  ({row.finalScore}%)
                                </span>
                              </div>
                            ) : row.standardScale && row.standardScale !== '0-100' ? (
                              <div>
                                <span>{row.finalScore}</span>
                                <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                  {formatScoreInScale(row.finalScore, row.standardScale)}
                                </span>
                              </div>
                            ) : (
                              row.finalScore
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <SemanticStatusText
                              tone={row.isPassing ? 'success' : 'danger'}
                              label={row.standardLabel}
                            />
                            {(row.evaluatedGroupCount || 0) > 0 && (
                              <p
                                className={`mt-0.5 text-[11px] font-medium ${
                                  (row.failingGroupCount || 0) > 0
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {(row.failingGroupCount || 0) > 0
                                  ? `${row.failingGroupCount}/${row.evaluatedGroupCount} kel. kurang`
                                  : `${row.evaluatedGroupCount} kel. memenuhi`}
                              </p>
                            )}
                            {canSeePsychometricProfile(row) && row.psychometricProfile && (
                              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                Profil Dominan:{' '}
                                <strong className="font-semibold text-slate-800 dark:text-slate-200">
                                  {row.psychometricProfile.dominant_title}
                                </strong>
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end">
                              <RowActionMenu
                                ariaLabel={`Aksi untuk ${row.assessmentName}`}
                                items={[
                                  {
                                    key: 'detail',
                                    label: 'Rincian Nilai',
                                    icon: <Eye className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                    onClick: () => setDetailRow(row),
                                  },
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        ) : (
          <>
            {/* Top Dashboard Filter Panel for SuperAdmin / Admin / SuperUser */}
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Filter Dashboard Penilaian
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Menyaring grafik infografis dan rekap skor sesuai toko Handling Anda.
                  </p>
                </div>
                {hasTopFilterActive && (
                  <button
                    type="button"
                    onClick={resetTopFilters}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Filter
                  </button>
                )}
              </div>

              <RelationalFilterFields
                filter={dashFilter}
                options={dashFilterOptions}
                onPatch={(patch) =>
                  setDashFilter((prev) =>
                    applyRelationalFilterChange(
                      prev,
                      patch,
                      db,
                      scopedStores,
                      rawStandalone
                    )
                  )
                }
                layout="bar"
              />
            </Card>

            {/* Segmented Sub-Tab Navigation */}
            <div className="flex flex-wrap md:flex-nowrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 w-full">
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'overview'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Ringkasan &amp; Infografis
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('standalone')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'standalone'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Rekap Penilaian Standalone
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('group-matrix')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'group-matrix'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Rekap Grup Asesment &amp; Log Pembinaan
              </button>
            </div>

        {/* TAB 1: RINGKASAN & INFOGRAFIS */}
        {!isUserRole && activeTab === 'overview' && (
          <div className="space-y-6">
            {/* 4 KPI Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tingkat Penyelesaian</p>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {kpiStats.completionPct}%
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {kpiStats.completed} dari {kpiStats.totalTasks} tugas penilai selesai
                </p>
              </Card>

              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Rata-rata Skor Akhir</p>
                <p className="mt-2 font-mono text-2xl font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                  {kpiStats.avgScore}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Skala ternormalisasi 0–100
                </p>
              </Card>

              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Karyawan Status Trigger / Refresh
                </p>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {kpiStats.activeRefreshCount}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Aktif dalam pemantauan bulanan
                </p>
              </Card>

              <Card className="p-5">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Top Performer</p>
                <p className="mt-2 text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {kpiStats.topPerformer?.employee.name || 'Belum tersedia'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                  {kpiStats.topPerformer
                    ? `Skor ${kpiStats.topPerformer.finalScore} · ${kpiStats.topPerformer.storeName}`
                    : 'Menunggu hasil penilaian'}
                </p>
              </Card>
            </div>

            {/* Charts Stack (Full-width 1 card per row, horizontally scrollable on narrow viewports) */}
            <div className="grid grid-cols-1 gap-6">
              <Card className="min-w-0 p-5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Distribusi Matriks Kelayakan
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Proporsi hasil evaluasi berdasarkan ambang kelulusan
                </p>
                <div className="mt-4 overflow-x-auto pb-1">
                  {donutData.length > 0 ? (
                    <div className="h-72 w-full min-w-[520px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={donutData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={56}
                            outerRadius={88}
                            paddingAngle={3}
                          >
                            {donutData.map((entry, idx) => (
                              <Cell
                                key={entry.name}
                                fill={DONUT_COLORS[idx % DONUT_COLORS.length]}
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={chartTooltipStyle}
                            itemStyle={isDark ? { color: '#E2E8F0' } : undefined}
                          />
                          <Legend wrapperStyle={{ fontSize: '12px', color: chartTickFill }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex h-64 w-full items-center justify-center text-xs text-slate-400 dark:text-slate-500">
                      Belum ada data untuk ditampilkan
                    </div>
                  )}
                </div>
              </Card>

              <Card className="min-w-0 p-5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Tren Skor Lintas Periode
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Perkembangan rata-rata nilai antar triwulan
                </p>
                <div className="mt-4 overflow-x-auto pb-1">
                  {trendLineData.length > 0 ? (
                    <div
                      className="h-72 w-full"
                      style={{
                        minWidth: `${Math.max(640, trendLineData.length * 90)}px`,
                      }}
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={trendLineData}>
                          <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                          <XAxis
                            dataKey="period"
                            tick={{ fontSize: 11, fill: chartTickFill }}
                            stroke={chartGridStroke}
                          />
                          <YAxis
                            domain={[0, 100]}
                            tick={{ fontSize: 11, fill: chartTickFill }}
                            stroke={chartGridStroke}
                          />
                          <Tooltip
                            contentStyle={chartTooltipStyle}
                            itemStyle={isDark ? { color: '#E2E8F0' } : undefined}
                          />
                          <Line
                            type="monotone"
                            dataKey="rataRata"
                            name="Rata-rata Skor"
                            stroke="#F09E0F"
                            strokeWidth={2.5}
                            dot={{ r: 4, fill: '#F09E0F' }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex h-64 w-full items-center justify-center text-xs text-slate-400 dark:text-slate-500">
                      Belum ada data tren periode
                    </div>
                  )}
                </div>
              </Card>

              <Card className="min-w-0 p-5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Perbandingan Rata-rata Antar Toko
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Skor rata-rata gabungan dalam cakupan akses Anda
                </p>
                <div className="mt-4 overflow-x-auto pb-1">
                  {storeBarData.length > 0 ? (
                    <div
                      className="h-72 w-full"
                      style={{
                        minWidth: `${Math.max(640, storeBarData.length * 96)}px`,
                      }}
                    >
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={storeBarData}>
                          <CartesianGrid strokeDasharray="3 3" stroke={chartGridStroke} />
                          <XAxis
                            dataKey="toko"
                            tick={{ fontSize: 11, fill: chartTickFill }}
                            stroke={chartGridStroke}
                          />
                          <YAxis
                            domain={[0, 100]}
                            tick={{ fontSize: 11, fill: chartTickFill }}
                            stroke={chartGridStroke}
                          />
                          <Tooltip
                            contentStyle={chartTooltipStyle}
                            itemStyle={isDark ? { color: '#E2E8F0' } : undefined}
                          />
                          <Bar
                            dataKey="skor"
                            name="Skor Rata-rata"
                            fill="#F5A61A"
                            radius={[6, 6, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="flex h-64 w-full items-center justify-center text-xs text-slate-400 dark:text-slate-500">
                      Belum ada data toko
                    </div>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* TAB 2: REKAP PENILAIAN STANDALONE */}
        {!isUserRole && activeTab === 'standalone' && (
          <div className="space-y-4">
            {filteredDashboardRows.length === 0 ? (
              <EmptyState
                icon={<Award className="h-6 w-6" />}
                title="Belum Ada Data Penilaian"
                description={
                  hasTopFilterActive
                    ? 'Tidak ada hasil penilaian yang cocok dengan filter Dashboard saat ini.'
                    : 'Belum ada data hasil penilaian yang selesai dikerjakan.'
                }
                actionLabel={hasTopFilterActive ? 'Reset Filter Dashboard' : undefined}
                onAction={hasTopFilterActive ? resetTopFilters : undefined}
              />
            ) : (
              <Card className="overflow-hidden">
                <TableToolbar
                  search={standaloneTable.search}
                  onSearchChange={standaloneTable.setSearch}
                  searchPlaceholder="Cari karyawan, NIP, toko, penilaian, periode..."
                  filterFields={standaloneFilterFields}
                  appliedFilters={standaloneTable.appliedFilters}
                  onApplyFilters={standaloneTable.setAppliedFilters}
                  onResetFilters={standaloneTable.resetFilters}
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1140px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                      <tr>
                        <SortableTh
                          label="Rank"
                          sortKey="rank"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          align="center"
                          className="min-w-[60px] px-4 py-3"
                        />
                        <SortableTh
                          label="Karyawan"
                          sortKey="employee"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[180px] px-4 py-3"
                        />
                        <SortableTh
                          label="Toko / Posisi"
                          sortKey="store_position"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[170px] px-4 py-3"
                        />
                        <SortableTh
                          label="Penilaian & Periode"
                          sortKey="assessment"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[200px] px-4 py-3"
                        />
                        <SortableTh
                          label="Kuesioner"
                          sortKey="questionnaire"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          align="right"
                          className="min-w-[90px] px-4 py-3"
                        />
                        <SortableTh
                          label="Presensi"
                          sortKey="presence"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          align="right"
                          className="min-w-[85px] px-4 py-3"
                        />
                        <SortableTh
                          label="Skor Akhir"
                          sortKey="final_score"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          align="right"
                          className="min-w-[90px] px-4 py-3"
                        />
                        <SortableTh
                          label="Status Kelulusan"
                          sortKey="status"
                          sort={standaloneSort.sort}
                          onToggle={standaloneSort.toggleSort}
                          className="min-w-[165px] px-4 py-3"
                        />
                        <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {paginatedStandalone.length === 0 ? (
                        <EmptyTableRow colSpan={9} onReset={standaloneTable.resetAll} />
                      ) : (
                        paginatedStandalone.map((row) => (
                          <tr
                            key={`${row.scheduleId}_${row.employee.nip}`}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70"
                          >
                            <td className="px-4 py-3 text-center font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                              #{row.rank}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                {row.employee.name}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                NIP {row.employee.nip} · {row.effectiveEmploymentStatus}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="text-slate-800 dark:text-slate-200">{row.storeName}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">{row.positionName}</p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800 dark:text-slate-200">
                                {row.assessmentName}
                                {(row.stageLabel || row.trackingMonthNumber) ? (
                                  <span className="ml-1.5 font-mono text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                                    ·{' '}
                                    {[
                                      row.stageLabel || '',
                                      row.trackingMonthNumber
                                        ? `Bulan ke-${row.trackingMonthNumber}`
                                        : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </span>
                                ) : null}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {row.assessmentGroupName} · {row.periodLabel}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {row.questionnaireScore}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {row.presenceScore !== null ? row.presenceScore : '-'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-orange-600 dark:text-orange-400">
                              {row.psychometricProfile?.total_score_mode === 'raw_sum' ? (
                                <div>
                                  <span>{row.psychometricProfile.display_total_label}</span>
                                  <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                    ({row.finalScore}%)
                                  </span>
                                </div>
                              ) : row.standardScale && row.standardScale !== '0-100' ? (
                                <div>
                                  <span>{row.finalScore}</span>
                                  <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                    {formatScoreInScale(row.finalScore, row.standardScale)}
                                  </span>
                                </div>
                              ) : (
                                row.finalScore
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <SemanticStatusText
                                tone={row.isPassing ? 'success' : 'danger'}
                                label={row.standardLabel}
                              />
                              {(row.evaluatedGroupCount || 0) > 0 && (
                                <p
                                  className={`mt-0.5 text-[11px] font-medium ${
                                    (row.failingGroupCount || 0) > 0
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {(row.failingGroupCount || 0) > 0
                                    ? `${row.failingGroupCount}/${row.evaluatedGroupCount} kel. kurang`
                                    : `${row.evaluatedGroupCount} kel. memenuhi`}
                                </p>
                              )}
                              {canSeePsychometricProfile(row) && row.psychometricProfile && (
                                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                                  Dominan:{' '}
                                  <strong className="font-semibold text-slate-800 dark:text-slate-200">
                                    {row.psychometricProfile.dominant_title}
                                  </strong>
                                </p>
                              )}
                              {canSeePsychometricProfile(row) &&
                                row.psychometricProfile &&
                                row.psychometricProfile.critical_warnings.length > 0 && (
                                  <p className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                    {row.psychometricProfile.critical_warnings.length} catatan dimensi kritis
                                  </p>
                                )}
                              {row.pendingEssayCount > 0 && (
                                <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">
                                  {row.pendingEssayCount} Essay menunggu nilai manual
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end">
                                <RowActionMenu
                                  ariaLabel={`Aksi untuk ${row.employee.name}`}
                                  items={[
                                    {
                                      key: 'detail',
                                      label: 'Detail Penilai',
                                      icon: <Eye className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                      onClick: () => setDetailRow(row),
                                    },
                                    {
                                      key: 'print',
                                      label: 'Cetak Rapor',
                                      icon: <Printer className="h-3.5 w-3.5" />,
                                      onClick: () => handlePrintRapor(row.employee.nip),
                                    },
                                  ]}
                                />
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter
                  page={standaloneTable.page}
                  pageSize={standaloneTable.pageSize}
                  totalItems={rankedStandalone.length}
                  onPageChange={standaloneTable.setPage}
                  onPageSizeChange={standaloneTable.setPageSize}
                />
              </Card>
            )}
          </div>
        )}

        {/* TAB 3: REKAP GRUP ASESMENT & LOG PEMBINAAN */}
        {!isUserRole && activeTab === 'group-matrix' && (
          <div className="space-y-4">
            <Card className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    Pilih Grup Asesment:
                  </label>
                  <div className="min-w-[200px]">
                    <SearchableSelect
                      ariaLabel="Pilih Grup Asesment"
                      value={selectedGaId}
                      onChange={(nextVal) => {
                        setSelectedGaId(nextVal);
                        setGaStageLabel('ALL');
                        setGaTrackingMonth('ALL');
                      }}
                      options={db.group_assessments.map((ga) => ({
                        value: ga.id,
                        label: ga.name,
                      }))}
                      placeholder="Pilih Grup Asesment"
                      searchPlaceholder="Cari grup asesment..."
                      searchable={true}
                    />
                  </div>
                </div>

                {gaStageOptions.length > 0 && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-orange-700 dark:text-orange-400 whitespace-nowrap">
                      Tahap:
                    </label>
                    <div className="min-w-[140px]">
                      <SearchableSelect
                        ariaLabel="Tahap"
                        value={effectiveGaStage}
                        onChange={(nextVal) => setGaStageLabel(nextVal)}
                        options={[
                          { value: 'ALL', label: 'Semua Tahap' },
                          ...gaStageOptions.map((st) => ({ value: st, label: st })),
                        ]}
                        accent={true}
                      />
                    </div>
                  </div>
                )}

                {gaTrackingMonthOptions.length > 0 && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold text-orange-700 dark:text-orange-400 whitespace-nowrap">
                      Bulan ke-:
                    </label>
                    <div className="min-w-[140px]">
                      <SearchableSelect
                        ariaLabel="Bulan ke-"
                        value={
                          effectiveGaTrackingMonth === 'ALL'
                            ? 'ALL'
                            : String(effectiveGaTrackingMonth)
                        }
                        onChange={(nextVal) => setGaTrackingMonth(nextVal)}
                        options={[
                          { value: 'ALL', label: 'Semua Bulan' },
                          ...gaTrackingMonthOptions.map((m) => ({
                            value: String(m),
                            label: `Bulan ke-${m}`,
                          })),
                        ]}
                        accent={true}
                      />
                    </div>
                  </div>
                )}
              </div>
              {selectedGa && (
                <p className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Pembacaan: <strong className="text-slate-800 dark:text-slate-200">{selectedGa.reading_frequency}</strong> · Siklus{' '}
                  <strong className="text-slate-800 dark:text-slate-200">{selectedGa.max_reset_years} Tahun</strong>
                </p>
              )}
            </Card>

            {groupMatrixRows.length === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="Belum Ada Data Grup Asesment"
                description="Pastikan terdapat karyawan dengan jabatan yang sesuai dan grup asesment aktif."
              />
            ) : (
              <Card className="overflow-hidden">
                <TableToolbar
                  search={groupMatrixTable.search}
                  onSearchChange={groupMatrixTable.setSearch}
                  searchPlaceholder="Cari karyawan, NIP, toko, rekomendasi..."
                  filterFields={groupMatrixFilterFields}
                  appliedFilters={groupMatrixTable.appliedFilters}
                  onApplyFilters={groupMatrixTable.setAppliedFilters}
                  onResetFilters={groupMatrixTable.resetFilters}
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                      <tr>
                        <SortableTh
                          label="Karyawan & Toko"
                          sortKey="employee"
                          sort={groupMatrixSort.sort}
                          onToggle={groupMatrixSort.toggleSort}
                          className="min-w-[200px] px-4 py-3"
                        />
                        {groupPeriods.map((p) => (
                          <SortableTh
                            key={p}
                            label={p}
                            sortKey={`period:${p}`}
                            sort={groupMatrixSort.sort}
                            onToggle={groupMatrixSort.toggleSort}
                            align="right"
                            className="min-w-[85px] px-3 py-3"
                          />
                        ))}
                        <SortableTh
                          label="Thn ke-1"
                          sortKey="year1"
                          sort={groupMatrixSort.sort}
                          onToggle={groupMatrixSort.toggleSort}
                          align="right"
                          className="min-w-[80px] px-3 py-3"
                        />
                        <SortableTh
                          label="Thn ke-2"
                          sortKey="year2"
                          sort={groupMatrixSort.sort}
                          onToggle={groupMatrixSort.toggleSort}
                          align="right"
                          className="min-w-[80px] px-3 py-3"
                        />
                        <SortableTh
                          label="Skor Siklus"
                          sortKey="cycle"
                          sort={groupMatrixSort.sort}
                          onToggle={groupMatrixSort.toggleSort}
                          align="right"
                          className="min-w-[90px] px-3 py-3"
                        />
                        <SortableTh
                          label="Status Trigger & Pemulihan"
                          sortKey="status"
                          sort={groupMatrixSort.sort}
                          onToggle={groupMatrixSort.toggleSort}
                          className="min-w-[200px] px-4 py-3"
                        />
                        <SortableTh
                          label="Log Monitoring Bulanan"
                          sortKey="logs"
                          sort={groupMatrixSort.sort}
                          onToggle={groupMatrixSort.toggleSort}
                          className="min-w-[240px] px-4 py-3"
                        />
                        <SortableTh
                          label="Rekomendasi Otomatis"
                          sortKey="recommendation"
                          sort={groupMatrixSort.sort}
                          onToggle={groupMatrixSort.toggleSort}
                          className="min-w-[180px] px-4 py-3"
                        />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {groupMatrixTable.totalItems === 0 ? (
                        <EmptyTableRow
                          colSpan={groupPeriods.length + 7}
                          onReset={groupMatrixTable.resetAll}
                        />
                      ) : (
                        groupMatrixTable.paginatedItems.map((row) => (
                          <tr key={row.employee.nip} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                            <td className="px-4 py-3 whitespace-nowrap">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                {row.employee.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {row.storeName} · {row.positionName}
                              </p>
                            </td>
                            {groupPeriods.map((p) => {
                              const cell = row.periodCells[p];
                              return (
                                <td
                                  key={p}
                                  title={cell?.redistributedWeightNote}
                                  className="px-3 py-3 text-right font-mono tabular-nums align-top"
                                >
                                  {cell && cell.score !== null ? (
                                    <div>
                                      <span
                                        className={
                                          cell.triggeredSanction
                                            ? 'font-bold text-red-600 dark:text-red-400'
                                            : 'font-semibold text-slate-800 dark:text-slate-200'
                                        }
                                      >
                                        {cell.score}
                                      </span>
                                      {cell.trackingBreakdown &&
                                        cell.trackingBreakdown.length > 0 && (
                                          <div className="mt-0.5 space-y-0.5 font-sans text-[10px] font-normal leading-tight text-slate-500 dark:text-slate-400">
                                            {cell.trackingBreakdown.map((item, idx) => (
                                              <p key={idx} className="whitespace-nowrap">
                                                {item}
                                              </p>
                                            ))}
                                          </div>
                                        )}
                                    </div>
                                  ) : (
                                    <span className="text-slate-300 dark:text-slate-600">-</span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                              {row.year1Average ?? '-'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                              {row.year2Average ?? '-'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold tabular-nums text-orange-600 dark:text-orange-400">
                              {row.cycleFinalScore ?? '-'}
                            </td>
                            <td className="px-4 py-3">
                              {row.activeSanction ? (
                                <SemanticStatusText
                                  tone="danger"
                                  label={`${row.activeSanction} (${row.triggerCount}x Trigger)`}
                                />
                              ) : (
                                <SemanticStatusText tone="success" label={row.recoveryStatus} />
                              )}
                            </td>
                            <td className="min-w-[240px] px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400 whitespace-normal break-words leading-relaxed">
                              {row.monthlyLogsSummary}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`text-xs font-bold ${
                                  row.recommendation === 'Pertahankan / Promosi'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-orange-700 dark:text-orange-400'
                                }`}
                              >
                                {row.recommendation.toUpperCase()}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePaginationFooter
                  page={groupMatrixTable.page}
                  pageSize={groupMatrixTable.pageSize}
                  totalItems={groupMatrixTable.totalItems}
                  onPageChange={groupMatrixTable.setPage}
                  onPageSizeChange={groupMatrixTable.setPageSize}
                />
              </Card>
            )}
          </div>
        )}
        </>
        )}
      </div>
      )}

      {/* Modal: Detail Penilai + Profil Psikotest + Manual Essay Grading */}
      <Modal
        open={Boolean(detailRow)}
        onClose={() => setDetailRow(null)}
        title={`Detail Penilai — ${detailRow?.employee.name || ''}`}
        subtitle={`${detailRow?.assessmentName || ''} · Periode ${detailRow?.periodLabel || ''}${detailRow?.stageLabel ? ` · ${detailRow.stageLabel}` : ''}${detailRow?.trackingMonthNumber ? ` · Bulan ke-${detailRow.trackingMonthNumber}` : ''} · Posisi ${detailRow?.positionName || ''}`}
        maxWidthClass={
          detailRow && canSeePsychometricProfile(detailRow) ? 'max-w-4xl' : 'max-w-3xl'
        }
      >
        {detailRow && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">
                  {detailRow.psychometricProfile?.total_score_mode === 'raw_sum'
                    ? 'Skor Mentah (Objektif)'
                    : 'Skor Kuesioner'}
                </p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {detailRow.psychometricProfile?.total_score_mode === 'raw_sum'
                    ? detailRow.psychometricProfile.display_total_label
                    : detailRow.questionnaireScore}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Nilai Presensi</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {detailRow.presenceScore ?? '-'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">Skor Akhir (Skala 0–100)</p>
                <p className="mt-1 font-mono text-base font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                  {detailRow.finalScore}
                  {detailRow.standardScale && detailRow.standardScale !== '0-100' && (
                    <span className="ml-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                      ({formatScoreInScale(detailRow.finalScore, detailRow.standardScale)})
                    </span>
                  )}
                </p>
              </div>
            </div>

            {detailRow.groupBreakdowns && detailRow.groupBreakdowns.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/70 pb-2.5">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                      Capaian per Kelompok Pertanyaan (A1–A{detailRow.groupBreakdowns.length})
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Kelulusan akhir tetap mengacu pada <strong>Standar Utama (A)</strong>:{' '}
                      <span
                        className={
                          detailRow.isPassing
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'font-semibold text-red-700 dark:text-red-400'
                        }
                      >
                        {detailRow.standardLabel}
                      </span>
                    </p>
                  </div>
                  {(detailRow.evaluatedGroupCount || 0) > 0 && (
                    <span
                      className={`text-[11px] font-semibold ${
                        (detailRow.failingGroupCount || 0) > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {(detailRow.failingGroupCount || 0) > 0
                        ? `${detailRow.failingGroupCount} dari ${detailRow.evaluatedGroupCount} kelompok kurang`
                        : `Semua ${detailRow.evaluatedGroupCount} kelompok memenuhi`}
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
                  {detailRow.groupBreakdowns.map((gb, gbIdx) => {
                    const isQual = gb.rule_type === 'excluded_qualitative';
                    const isGroupPsych =
                      gb.effective_mode === 'Psikotest / Profiling Dimensi' &&
                      Boolean(gb.psychometric_profile);
                    const showGroupPsych =
                      isGroupPsych &&
                      canSeeGroupPsychometricProfile(gb.psychometric_profile);
                    const modeBadgeLabel = isQual
                      ? 'Kualitatif'
                      : gb.effective_mode === 'Psikotest / Profiling Dimensi'
                        ? 'Psikotest'
                        : gb.effective_mode === 'Batas Aman'
                          ? 'Batas Aman'
                          : gb.effective_mode === 'Matriks Interval'
                            ? 'Interval'
                            : null;
                    const modeBadgeClass = isQual
                      ? 'bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                      : gb.effective_mode === 'Psikotest / Profiling Dimensi'
                        ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                        : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
                    const barPct =
                      gb.score !== null ? Math.max(0, Math.min(100, gb.score)) : 0;
                    return (
                      <div
                        key={gb.question_group_id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                A{gbIdx + 1}. {gb.group_name}
                              </p>
                              {modeBadgeLabel && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${modeBadgeClass}`}
                                >
                                  {modeBadgeLabel}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {isQual
                                ? `${gb.target_summary}${gb.excluded_essay_count > 0 ? ` · ${gb.excluded_essay_count} soal esai` : ''}`
                                : `${gb.answered_count} soal dinilai${
                                    gb.excluded_essay_count > 0
                                      ? ` · ${gb.excluded_essay_count} esai kualitatif`
                                      : ''
                                  } · Target: ${gb.target_summary}${
                                    gb.rule_type === 'inherit_main'
                                      ? ' (Ikuti Std. Utama)'
                                      : ''
                                  }`}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            {gb.score !== null ? (
                              <div className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                                {gb.score}
                                {gb.score_scale !== '0-100' && (
                                  <span className="ml-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                    ({formatScoreInScale(gb.score, gb.score_scale)})
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {isQual ? 'Kualitatif' : '-'}
                              </span>
                            )}
                            <p
                              className={`text-[11px] font-semibold ${
                                gb.is_passing === true
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : gb.is_passing === false
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {gb.standard_label}
                              {gb.score_scale !== '0-100' && !isQual && (
                                <span className="ml-1 font-normal text-slate-500 dark:text-slate-400">
                                  · {getScaleLabel(gb.score_scale)}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        {gb.score !== null && (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <div
                              className={`h-full rounded-full transition-all ${
                                gb.is_passing
                                  ? 'bg-emerald-500 dark:bg-emerald-400'
                                  : 'bg-red-500 dark:bg-red-400'
                              }`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        )}
                        {showGroupPsych && gb.psychometric_profile && (
                          <div className="mt-1 rounded-lg border border-indigo-200/80 dark:border-indigo-900/60 bg-white dark:bg-slate-900 p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-indigo-800 dark:text-indigo-300">
                                Profil Dominan: {gb.psychometric_profile.dominant_title}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {gb.psychometric_profile.display_total_label}
                              </span>
                            </div>
                            {gb.psychometric_profile.critical_warnings.length > 0 && (
                              <div className="rounded border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 px-2.5 py-1.5 text-[10px] text-amber-800 dark:text-amber-300 space-y-0.5">
                                {gb.psychometric_profile.critical_warnings.map(
                                  (w, wIdx) => (
                                    <div key={wIdx}>• {w}</div>
                                  )
                                )}
                              </div>
                            )}
                            {gb.psychometric_profile.dimensions.length > 0 && (
                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                {gb.psychometric_profile.dimensions.map((dim) => (
                                  <div
                                    key={dim.sub_category_id}
                                    className="rounded border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2.5 py-1.5 space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-[11px]">
                                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                        {dim.code ? `${dim.code} · ` : ''}
                                        {dim.name}
                                      </span>
                                      <span className="font-mono text-[10px] font-semibold text-slate-700 dark:text-slate-300 shrink-0">
                                        {dim.average_score.toFixed(2)} ({dim.normalized_score}%)
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                                      <span
                                        className={
                                          dim.is_passing_dimension
                                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                            : 'text-red-700 dark:text-red-400 font-medium'
                                        }
                                      >
                                        {dim.standard_label}
                                      </span>
                                      {dim.is_critical && dim.critical_status && (
                                        <span className="font-semibold text-amber-700 dark:text-amber-400">
                                          {dim.critical_status}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                            {gb.psychometric_profile.recommendation && (
                              <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed">
                                <strong className="text-slate-700 dark:text-slate-300">
                                  Rekomendasi:
                                </strong>{' '}
                                {gb.psychometric_profile.recommendation}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {canSeePsychometricProfile(detailRow) && detailRow.psychometricProfile && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800/70 pb-3">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                      Profil Perilaku &amp; Dimensi (Psikotest / SJT)
                    </h4>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      Kelayakan Akhir:{' '}
                      <strong
                        className={
                          detailRow.psychometricProfile.is_passing
                            ? 'font-bold text-emerald-700 dark:text-emerald-400'
                            : 'font-bold text-red-700 dark:text-red-400'
                        }
                      >
                        {detailRow.psychometricProfile.final_readiness_label}
                      </strong>
                      {detailRow.psychometricProfile.was_downgraded_by_critical && (
                        <span className="ml-2 text-[11px] text-amber-700 dark:text-amber-400">
                          (Awal: {detailRow.psychometricProfile.initial_readiness_label})
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                    Total Skor:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {detailRow.psychometricProfile.display_total_label}
                    </strong>
                  </div>
                </div>

                {detailRow.psychometricProfile.critical_warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 p-3 space-y-1 text-xs text-amber-900 dark:text-amber-200">
                    <div className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                      <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>Peringatan Critical Factors</span>
                    </div>
                    {detailRow.psychometricProfile.critical_warnings.map((w, wIdx) => (
                      <p key={wIdx} className="text-[11px] leading-relaxed pl-5">
                        {w}
                      </p>
                    ))}
                  </div>
                )}

                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Dimensi / Sub-Kategori</th>
                        <th className="px-3 py-2 font-semibold text-center whitespace-nowrap">
                          Jml Soal
                        </th>
                        <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">
                          Skor
                        </th>
                        <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">
                          Rata-Rata
                        </th>
                        <th className="px-3 py-2 font-semibold">Kategori Dimensi</th>
                        <th className="px-3 py-2 font-semibold">Status Kritis</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {[...detailRow.psychometricProfile.dimensions]
                        .sort((a, b) => b.average_score - a.average_score)
                        .map((dim) => {
                          const isDom =
                            detailRow.psychometricProfile!.dominant_dimension_ids.includes(
                              dim.sub_category_id
                            );
                          return (
                            <tr
                              key={dim.sub_category_id}
                              className={isDom ? 'bg-orange-50/35 dark:bg-orange-950/30' : 'bg-white dark:bg-slate-900'}
                            >
                              <td className="px-3 py-2">
                                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                  {dim.code}
                                </span>{' '}
                                <span className="text-slate-600 dark:text-slate-400">— {dim.name}</span>
                                {isDom && (
                                  <span className="ml-1.5 text-[10px] font-bold text-orange-700 dark:text-orange-400">
                                    (Dominan)
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-center font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                {dim.answered_count}
                              </td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {dim.raw_sum} / {dim.max_raw_sum}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                                {dim.average_score.toFixed(2)}
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={
                                    dim.is_passing_dimension
                                      ? 'font-medium text-emerald-700 dark:text-emerald-400'
                                      : 'font-medium text-amber-700 dark:text-amber-400'
                                  }
                                >
                                  {dim.standard_label}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-[11px]">
                                {dim.is_critical ? (
                                  <span
                                    className={
                                      dim.critical_status === 'Kesenjangan Serius'
                                        ? 'font-bold text-red-700 dark:text-red-400'
                                        : dim.critical_status === 'Perlu Perhatian'
                                          ? 'font-semibold text-amber-700 dark:text-amber-400'
                                          : 'font-medium text-emerald-700 dark:text-emerald-400'
                                    }
                                  >
                                    Kritis · {dim.critical_status || '-'}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 dark:text-slate-500">Pendukung</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-3 space-y-1.5">
                    <p className="font-bold text-slate-800 dark:text-slate-200">
                      Profil Dominan &amp; Interpretasi Otomatis
                    </p>
                    <p className="font-semibold text-orange-700 dark:text-orange-400">
                      {detailRow.psychometricProfile.dominant_title}
                    </p>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {detailRow.psychometricProfile.interpretation}
                    </p>
                    {detailRow.psychometricProfile.priority_alignment_note && (
                      <p className="pt-1 text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-800/80">
                        {detailRow.psychometricProfile.priority_alignment_note}
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-3 space-y-1.5">
                    <p className="font-bold text-slate-800 dark:text-slate-200">
                      Rekomendasi Pengembangan
                    </p>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {detailRow.psychometricProfile.recommendation}
                    </p>
                    {detailRow.psychometricProfile.excluded_essay_count > 0 && (
                      <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3 text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>
                          {detailRow.psychometricProfile.excluded_essay_count} butir Case Study / Essay dinilai terpisah di bawah.
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div>
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 mb-2">
                Daftar Penilai & Kontribusi Skor
              </h4>
              {!canSeeAssessorNames(detailRow) && (
                <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">
                  Identitas penilai disamarkan sesuai Konfigurasi Hak Akses Penilai.
                </p>
              )}
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 rounded-lg border border-slate-200 dark:border-slate-800">
                {detailRow.assessors.map((as, idx) => (
                  <div
                    key={as.nip}
                    className="flex items-center justify-between px-4 py-2.5 text-xs"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {canSeeAssessorNames(detailRow)
                        ? `${as.name} (NIP ${as.nip})`
                        : `Penilai ${idx + 1} (Anonim)`}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {as.score !== null ? as.score : 'Belum selesai'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Essay Responses & Manual Grading */}
            {(() => {
              const matchingSchedule = db.scheduled_assessments.find(
                (s) => s.id === detailRow.scheduleId
              );
              if (!matchingSchedule) return null;
              const essayEntries = db.assessment_assignments
                .filter(
                  (a) =>
                    a.scheduled_assessment_id === matchingSchedule.id &&
                    a.target_employee_nip === detailRow.employee.nip
                )
                .flatMap((a) =>
                  a.answers
                    .filter((ans) => {
                      const q = db.questions.find((qq) => qq.id === ans.question_id);
                      return q?.type === 'Essay';
                    })
                    .map((ans) => ({
                      assessorNip: a.assessor_nip,
                      answer: ans,
                      question: db.questions.find((qq) => qq.id === ans.question_id)!,
                    }))
                );

              if (essayEntries.length === 0) return null;

              return (
                <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Jawaban Kualitatif / Essay & Penilaian Manual
                  </h4>
                  {essayEntries.map((item) => {
                    const inputKey = `${item.assessorNip}_${item.question.id}`;
                    const canGrade =
                      currentUser.role === 'SuperAdmin' ||
                      currentUser.role === 'Admin' ||
                      currentUser.role === 'SuperUser';
                    const isCS = isCaseStudyEssay(item.question);
                    if (isCS) {
                      const subQuestions = item.question.essay_sub_questions || [];
                      const subAnsList = item.answer.essay_sub_answers || [];
                      const liveSubAnswers: EssaySubAnswer[] = subQuestions.map(
                        (sq) => {
                          const existingSub = subAnsList.find(
                            (sa) => sa.sub_question_id === sq.id
                          );
                          const subKey = `${inputKey}_${sq.id}`;
                          const rawStr =
                            essayGradeInputs[subKey] !== undefined
                              ? essayGradeInputs[subKey].trim()
                              : existingSub?.is_graded &&
                                  typeof existingSub.numeric_score === 'number'
                                ? String(existingSub.numeric_score)
                                : '';
                          const numVal = rawStr !== '' ? Number(rawStr) : NaN;
                          const validNum =
                            rawStr !== '' &&
                            !Number.isNaN(numVal) &&
                            numVal >= 0 &&
                            numVal <= 100;
                          return {
                            sub_question_id: sq.id,
                            text: existingSub?.text || '',
                            numeric_score: validNum ? numVal : undefined,
                            is_graded: validNum,
                          };
                        }
                      );
                      const liveAvg = computeCaseStudyAverageScore(
                        subQuestions,
                        liveSubAnswers
                      );

                      return (
                        <div
                          key={inputKey}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs space-y-3"
                        >
                          <div className="space-y-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-orange-600 dark:text-orange-400">
                              Essay Custom · Studi Kasus ({subQuestions.length} Sub-Pertanyaan)
                            </p>
                            <RichTextContent
                              html={item.question.title}
                              className="font-semibold text-slate-900 dark:text-slate-100"
                            />
                            {item.question.description && (
                              <RichTextContent
                                html={item.question.description}
                                className="text-[11px] text-slate-600 dark:text-slate-400"
                              />
                            )}
                          </div>

                          <div className="space-y-2">
                            {subQuestions.map((sq, sIdx) => {
                              const existingSub = subAnsList.find(
                                (sa) => sa.sub_question_id === sq.id
                              );
                              const subKey = `${inputKey}_${sq.id}`;
                              const noteKey = `${inputKey}_${sq.id}__note`;
                              return (
                                <div
                                  key={sq.id}
                                  className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-1.5"
                                >
                                  <p className="font-semibold text-slate-800 dark:text-slate-200">
                                    {sIdx + 1}. {sq.prompt}
                                  </p>
                                  <p className="whitespace-pre-line text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded px-2 py-1.5">
                                    {existingSub?.text || '(Kosong)'}
                                  </p>
                                  {canGrade ? (
                                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                      <label className="text-[11px] text-slate-500 dark:text-slate-400">
                                        Skor #{sIdx + 1}:
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        placeholder="0-100"
                                        value={
                                          essayGradeInputs[subKey] ??
                                          (existingSub?.is_graded &&
                                          typeof existingSub.numeric_score === 'number'
                                            ? existingSub.numeric_score
                                            : '')
                                        }
                                        onChange={(e) =>
                                          setEssayGradeInputs((prev) => ({
                                            ...prev,
                                            [subKey]: e.target.value,
                                          }))
                                        }
                                        className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono tabular-nums"
                                      />
                                      <input
                                        type="text"
                                        placeholder="Catatan penilai (opsional)"
                                        value={
                                          essayGradeInputs[noteKey] ??
                                          existingSub?.grader_note ??
                                          ''
                                        }
                                        onChange={(e) =>
                                          setEssayGradeInputs((prev) => ({
                                            ...prev,
                                            [noteKey]: e.target.value,
                                          }))
                                        }
                                        className="flex-1 min-w-[160px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                                      />
                                    </div>
                                  ) : (
                                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                      {existingSub?.is_graded &&
                                      typeof existingSub.numeric_score === 'number'
                                        ? `Skor: ${existingSub.numeric_score}`
                                        : 'Belum dinilai'}
                                      {existingSub?.grader_note
                                        ? ` · ${existingSub.grader_note}`
                                        : ''}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-700">
                            <span className="text-slate-500 dark:text-slate-400">
                              Rata-rata ({liveAvg.gradedCount}/{liveAvg.totalCount} dinilai):{' '}
                              <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {liveAvg.average !== undefined ? liveAvg.average : '—'}
                              </strong>
                              {liveAvg.allGraded
                                ? ' · Lengkap'
                                : ' · Belum lengkap'}
                            </span>
                            {canGrade && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSaveCaseStudyEssayGrade(
                                    matchingSchedule.id,
                                    detailRow.employee.nip,
                                    item.assessorNip,
                                    item.question.id
                                  )
                                }
                                className="rounded-lg bg-orange-600 px-3 py-1 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                              >
                                Simpan Nilai Studi Kasus
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={inputKey}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs space-y-2"
                      >
                        <RichTextContent
                          html={item.question.title}
                          className="font-semibold text-slate-900 dark:text-slate-100"
                        />
                        <p className="whitespace-pre-line text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 p-2.5">
                          {item.answer.essay_text || '(Tidak ada teks jawaban)'}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            Status:{' '}
                            <strong className="text-slate-800 dark:text-slate-200">
                              {item.answer.is_essay_graded
                                ? `Dinilai Manual (${item.answer.numeric_score})`
                                : 'Kualitatif (Belum diberi skor numerik)'}
                            </strong>
                          </span>
                          {canGrade && (
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                placeholder="Skor 0-100"
                                value={
                                  essayGradeInputs[inputKey] ??
                                  (item.answer.numeric_score ?? '')
                                }
                                onChange={(e) =>
                                  setEssayGradeInputs((prev) => ({
                                    ...prev,
                                    [inputKey]: e.target.value,
                                  }))
                                }
                                className="w-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleSaveManualEssayGrade(
                                    matchingSchedule.id,
                                    detailRow.employee.nip,
                                    item.assessorNip,
                                    item.question.id
                                  )
                                }
                                className="rounded-lg bg-orange-600 px-3 py-1 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                              >
                                Simpan Nilai
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Modal: Share Results (SuperUser) */}
      <Modal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        title="Bagikan Hasil Penilaian ke Karyawan"
        subtitle={`Toko: ${scopedStores[0] ? formatStoreLabel(scopedStores[0]) : currentUser.store_id}`}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Karyawan hanya dapat melihat rapor penilaian pribadi mereka setelah Anda membagikan hasil untuk periode terkait.
          </p>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Pilih Periode untuk Dibagikan
            </label>
            <SearchableSelect
              ariaLabel="Pilih Periode untuk Dibagikan"
              value={sharePeriod}
              onChange={(val) => setSharePeriod(val)}
              options={Array.from(
                new Set(db.scheduled_assessments.map((s) => s.period_label))
              ).map((p) => ({ value: p, label: p }))}
              placeholder="Pilih periode..."
              searchPlaceholder="Cari periode..."
              searchable={true}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShareModalOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleShareStoreResults}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Bagikan Sekarang
            </button>
          </div>
        </div>
      </Modal>

      {/* Print-Only PDF Rapor View */}
      <div className="hidden print-only p-8 bg-white text-slate-900">
        <div className="border-b-2 border-orange-600 pb-4 flex justify-between items-start">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              RAPOR EVALUASI KINERJA HOD
            </h1>
            <p className="text-sm text-slate-500">
              Dokumen Resmi Penilaian & Pembinaan Karyawan
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <p>Tanggal Cetak: {new Date().toLocaleDateString('id-ID')}</p>
            <p>Sistem Penilaian HOD</p>
          </div>
        </div>

        {printTargetEmp && (
          <div className="mt-6 grid grid-cols-2 gap-4 rounded-lg border border-slate-200 p-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Nama Karyawan</p>
              <p className="font-bold">{printTargetEmp.name}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">NIP</p>
              <p className="font-mono font-bold">{printTargetEmp.nip}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Toko</p>
              <p>
                {(() => {
                  const st = db.stores.find((s) => s.id === printTargetEmp.store_id);
                  return st ? formatStoreLabel(st) : printTargetEmp.store_id;
                })()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Jabatan & Status</p>
              <p>
                {(() => {
                  const pos = db.positions.find(
                    (p) => p.id === printTargetEmp.position_id
                  );
                  const parallelText = formatEmployeeParallelSummary(
                    printTargetEmp,
                    db.positions
                  );
                  return `${pos ? formatPositionLabel(pos) : printTargetEmp.position_id} · ${formatEmployeeStatusWithPosition(printTargetEmp.employment_status, pos?.name)}${parallelText ? ` · ${parallelText}` : ''}`;
                })()}
              </p>
            </div>
          </div>
        )}

        <table className="mt-6 w-full border-collapse border border-slate-300 text-xs">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-slate-300 px-3 py-2 text-left">Periode</th>
              <th className="border border-slate-300 px-3 py-2 text-left">Penilaian</th>
              <th className="border border-slate-300 px-3 py-2 text-right">Kuesioner</th>
              <th className="border border-slate-300 px-3 py-2 text-right">Presensi</th>
              <th className="border border-slate-300 px-3 py-2 text-right">Skor Akhir</th>
              <th className="border border-slate-300 px-3 py-2 text-left">Predikat</th>
            </tr>
          </thead>
          <tbody>
            {printTargetScores.map((r) => (
              <tr key={`${r.scheduleId}_${r.employee.nip}`}>
                <td className="border border-slate-300 px-3 py-2">
                  {r.periodLabel}
                  {r.stageLabel || r.trackingMonthNumber
                    ? ` (${[
                        r.stageLabel || '',
                        r.trackingMonthNumber
                          ? `Bulan ke-${r.trackingMonthNumber}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')})`
                    : ''}
                </td>
                <td className="border border-slate-300 px-3 py-2">
                  {r.assessmentName} ({r.effectiveEmploymentStatus} · {r.positionName})
                </td>
                <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                  {r.questionnaireScore}
                </td>
                <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                  {r.presenceScore ?? '-'}
                </td>
                <td className="border border-slate-300 px-3 py-2 text-right font-mono font-bold">
                  {r.psychometricProfile?.total_score_mode === 'raw_sum'
                    ? `${r.psychometricProfile.display_total_label} (${r.finalScore}%)`
                    : r.finalScore}
                </td>
                <td className="border border-slate-300 px-3 py-2">{r.standardLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {printTargetScores
          .filter((r) => canSeePsychometricProfile(r) && r.psychometricProfile)
          .map((r) => {
            const prof = r.psychometricProfile!;
            return (
              <div
                key={`print_psych_${r.scheduleId}_${r.employee.nip}`}
                className="mt-6 rounded-lg border border-slate-300 p-4 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Profil Perilaku &amp; Dimensi — {r.assessmentName} ({r.periodLabel})
                    </h3>
                    <p className="text-slate-600">
                      Readiness: <strong>{prof.final_readiness_label}</strong> · Profil Dominan:{' '}
                      <strong>{prof.dominant_title}</strong>
                    </p>
                  </div>
                  <div className="font-mono font-bold text-slate-900">
                    Skor: {prof.display_total_label}
                  </div>
                </div>

                {prof.critical_warnings.length > 0 && (
                  <div className="rounded border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900">
                    <strong>Critical Factors:</strong> {prof.critical_warnings.join(' ')}
                  </div>
                )}

                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1 text-left">Dimensi</th>
                      <th className="border border-slate-300 px-2 py-1 text-center">Soal</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Rata-Rata</th>
                      <th className="border border-slate-300 px-2 py-1 text-left">Standar</th>
                      <th className="border border-slate-300 px-2 py-1 text-left">Kritis</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...prof.dimensions]
                      .sort((a, b) => b.average_score - a.average_score)
                      .map((dim) => (
                        <tr key={dim.sub_category_id}>
                          <td className="border border-slate-300 px-2 py-1">
                            {dim.code} — {dim.name}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-center font-mono">
                            {dim.answered_count}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">
                            {dim.average_score.toFixed(2)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">
                            {dim.standard_label}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">
                            {dim.is_critical ? dim.critical_status || 'Kritis' : '-'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>

                <div className="space-y-1">
                  <p>
                    <strong>Interpretasi:</strong> {prof.interpretation}
                  </p>
                  <p>
                    <strong>Rekomendasi Pengembangan:</strong> {prof.recommendation}
                  </p>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
};
