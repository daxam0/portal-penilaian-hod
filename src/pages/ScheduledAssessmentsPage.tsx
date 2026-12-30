import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';
import { newUuid } from '../utils/uuid';
import {
  formatPositionCode,
  formatPositionLabel,
  formatStoreLabel,
  getEmploymentStatusOptions,
  hasActiveParallelRole,
} from '../utils/formatters';
import {
  computeCaseStudyAverageScore,
  formatCaseStudySummaryText,
  isCaseStudyEssay,
} from '../utils/essayHelpers';
import {
  clearAssignmentDraft,
  deterministicShuffle,
  formatDraftTimeLabel,
  listActiveDraftIds,
  readAssignmentDraft,
  writeAssignmentDraft,
  type AssignmentAnswersMap,
} from '../utils/answerShuffleAndDraft';
import {
  MONTH_OPTIONS_ID,
  QUARTER_OPTIONS_ID,
  SCHEDULE_PERIOD_TYPE_OPTIONS,
  SEMESTER_OPTIONS_ID,
  formatSchedulePeriodLabel,
  normalizeSchedulePeriodFields,
} from '../utils/periodHelpers';
import type {
  AssessmentAssignment,
  AssessmentQuestionAnswer,
  Employee,
  EmploymentStatus,
  EssaySubAnswer,
  FollowUpAssessorScope,
  MonthlyMonitoringResult,
  PresenceScoringMode,
  SchedulePeriodType,
  ScheduledAssessment,
} from '../types';
import {
  canUserViewAssessorNames,
  createAssessorBalanceState,
  getEmployeeEffectiveAssessmentStoreId,
  getRubricScale,
  getVisibleStoreIdsForUser,
  hasActiveAssessmentStoreOverride,
  isEmployeeAssessable,
  isEmployeeCanAssess,
  isEmployeeSelfAssessable,
  matchEmployeeRolePair,
  normalizePresenceScore,
  pickRandomAssessors,
  resolveAssignedQuestions,
  scoreAssignment,
  type QuarterlyAssessorIdentity,
} from '../utils/scoringEngine';
import {
  buildQuarterlyResolutionMap,
  getCurrentCalendarQuarter,
  getQuarterMonthsSummary,
  getQuarterMonthWindows,
  resolveEmployeeQuarterlyRoles,
} from '../utils/quarterlyRoleResolver';
import {
  MassPlacementConfirmationPanel,
  MassTargetConfig,
  getAssessorsForTarget,
} from '../components/MassPlacementConfirmationPanel';
import { getScheduleMassStoreIds } from '../utils/massPlacement';
import {
  buildFollowUpScheduleOnComplete,
  generateUuid,
  getEmployeeParallelBadgeLabel,
  isEmployeeRefresh,
  resolveFollowUpCandidates,
} from '../utils/followUpEngine';
import {
  LinkedChainComparisonPanel,
  ParentReferencePanel,
} from '../components/FollowUpPanels';
import {
  ScheduleFollowUpOverridePanel,
  type FollowUpTargetPreview,
} from '../components/ScheduleFollowUpOverridePanel';
import {
  PresenceAssessorConfigPanel,
  PresenceScoringModeSelector,
  PresenceTasksSection,
} from '../components/PresenceAssessorConfigPanel';
import {
  canUserFillPresenceForStore,
  getPresenceStoreIdsForSchedule,
  getPresenceTargetEntriesForSchedule,
  getPresenceTasksForUser,
  isPresencePeriodActive,
  previewPresenceRubricAndScore,
  resolveStorePresenceCandidates,
  type PresenceTaskCardData,
} from '../utils/presenceAssessorEngine';
import { exportSchedulesToExcel } from '../utils/excelExport';
import { softDeleteMainEntity } from '../utils/trashVault';
import { stripHtmlToPlainText } from '../utils/richText';
import { RichTextContent } from '../components/RichText';
import {
  Card,
  ConfirmDeleteModal,
  EmptyState,
  Modal,
  PageHeader,
  SemanticStatusText,
} from '../components/UIPrimitives';
import {
  EmptyTableRow,
  matchesMultiFilter,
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

import { AdhocQueuePanel } from '../components/AdhocQueuePanel';
import { computeAdhocTriggerQueue } from '../utils/adhocTriggerEngine';

type SubTab = 'schedules' | 'adhoc-queue' | 'refresh-monitoring';

const SCHEDULED_TAB_KEY = 'portal_penilaian_tab_scheduled';

interface ScheduledAssessmentsPageProps {
  viewMode?: 'tasks' | 'scheduled';
}

export const ScheduledAssessmentsPage: React.FC<ScheduledAssessmentsPageProps> = ({
  viewMode = 'scheduled',
}) => {
  const {
    db,
    currentUser,
    mutateDb,
    pendingNavTarget,
    clearPendingNavTarget,
  } = useApp();
  const { showToast } = useToast();
  const isTasksMode = viewMode === 'tasks';

  const [subTab, setSubTab] = useState<SubTab>(() => {
    if (currentUser?.role === 'User') return 'refresh-monitoring';
    try {
      const saved = window.localStorage.getItem(SCHEDULED_TAB_KEY);
      if (
        saved === 'schedules' ||
        saved === 'adhoc-queue' ||
        saved === 'refresh-monitoring'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'schedules';
  });

  useEffect(() => {
    if (isTasksMode) return;
    try {
      window.localStorage.setItem(SCHEDULED_TAB_KEY, subTab);
    } catch {
      // ignore storage errors
    }
  }, [isTasksMode, subTab]);
  const [createOpen, setCreateOpen] = useState(false);

  // Schedule Form State
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('');
  const [periodType, setPeriodType] = useState<SchedulePeriodType>('quarter');
  const [periodLabel, setPeriodLabel] = useState('TW3 2026');
  const [yearNum, setYearNum] = useState(2026);
  const [quarterNum, setQuarterNum] = useState<1 | 2 | 3 | 4>(3);
  const [monthNum, setMonthNum] = useState<number>(() => new Date().getMonth() + 1);
  const [semesterNum, setSemesterNum] = useState<1 | 2>(() =>
    new Date().getMonth() < 6 ? 1 : 2
  );
  const [targetEmployeeNip, setTargetEmployeeNip] = useState('');
  const [selectedAssessorNips, setSelectedAssessorNips] = useState<string[]>([]);
  const [targetStatus, setTargetStatus] = useState<EmploymentStatus>(
    () => getEmploymentStatusOptions(db)[0] || ''
  );
  const [targetStoreId, setTargetStoreId] = useState('');
  const [targetPositionId, setTargetPositionId] = useState(
    () => db.positions[0]?.id || ''
  );
  const [includePresence, setIncludePresence] = useState(true);
  const [massAssessorStoreId, setMassAssessorStoreId] = useState('');
  const [massTargetConfigs, setMassTargetConfigs] = useState<MassTargetConfig[]>([]);
  const [startDate, setStartDate] = useState('2026-12-01');
  const [endDate, setEndDate] = useState('2026-12-31');
  const [detail, setDetail] = useState('');
  const [stageLabel, setStageLabel] = useState('');
  const [trackingMonthNumber, setTrackingMonthNumber] = useState<string>('');
  const [selfTargetMode, setSelfTargetMode] = useState<'individual' | 'bulk'>('individual');
  const [selfStatusFilter, setSelfStatusFilter] = useState<string>('ALL');
  const [selfStoreFilter, setSelfStoreFilter] = useState<string>('ALL');
  const [selfPositionFilter, setSelfPositionFilter] = useState<string>('ALL');
  const [targetRoleContext, setTargetRoleContext] = useState<'official' | 'parallel'>('official');
  const [useQuarterlyResolution, setUseQuarterlyResolution] = useState(false);
  const [trackRecordQuarter, setTrackRecordQuarter] = useState<1 | 2 | 3 | 4>(() =>
    getCurrentCalendarQuarter()
  );
  const [trackRecordYear, setTrackRecordYear] = useState<number>(() =>
    new Date().getFullYear()
  );
  // Schedule-level follow-up override state
  const [followUpAssessmentIdOverride, setFollowUpAssessmentIdOverride] =
    useState('');
  const [followUpStageLabelOverride, setFollowUpStageLabelOverride] =
    useState('');
  const [followUpScopeOverride, setFollowUpScopeOverride] = useState<
    FollowUpAssessorScope | ''
  >('');
  const [followUpAssessorOverrides, setFollowUpAssessorOverrides] = useState<
    Record<string, string[]>
  >({});
  const [deleteScheduleTarget, setDeleteScheduleTarget] =
    useState<ScheduledAssessment | null>(null);

  // Interactive Assessor Matrix & Detail Modal State
  const [matrixScheduleId, setMatrixScheduleId] = useState<string | null>(null);
  const [matrixStoreFilter, setMatrixStoreFilter] = useState<string>('ALL');
  const [matrixStatusFilter, setMatrixStatusFilter] = useState<'ALL' | 'completed' | 'pending'>('ALL');
  const [matrixSearch, setMatrixSearch] = useState('');
  const [selectedMatrixAssignment, setSelectedMatrixAssignment] = useState<{
    assignmentId: string;
    slotNumber: number;
  } | null>(null);

  // Swap Assessor Modal State (Ganti Penilai)
  const [swapAssignmentId, setSwapAssignmentId] = useState<string | null>(null);
  const [swapNewAssessorNip, setSwapNewAssessorNip] = useState('');
  const [swapSearch, setSwapSearch] = useState('');

  // Manual Follow-up Reviewer Assignment Modal State
  const [assignFollowUpScheduleId, setAssignFollowUpScheduleId] = useState<string | null>(null);
  const [assignFollowUpNip, setAssignFollowUpNip] = useState('');
  const [assignFollowUpSearch, setAssignFollowUpSearch] = useState('');

  // Presence Fill Modal
  // Presence Entry Modal
  const [presenceModalSchedule, setPresenceModalSchedule] =
    useState<ScheduledAssessment | null>(null);
  const [presenceTargetNip, setPresenceTargetNip] = useState('');
  const [lateCount, setLateCount] = useState(0);
  const [unexcusedAbsence, setUnexcusedAbsence] = useState(0);
  const [presenceAssessorByStore, setPresenceAssessorByStore] = useState<
    Record<string, string>
  >({});
  const [presenceScoringMode, setPresenceScoringMode] =
    useState<PresenceScoringMode>('weighted_80_20');
  const [editPresencePicSchedule, setEditPresencePicSchedule] =
    useState<ScheduledAssessment | null>(null);
  const [editPresencePicMap, setEditPresencePicMap] = useState<
    Record<string, string>
  >({});
  const [editPresenceScoringMode, setEditPresenceScoringMode] =
    useState<PresenceScoringMode>('weighted_80_20');
  const [editDateSchedule, setEditDateSchedule] =
    useState<ScheduledAssessment | null>(null);
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');

  // Questionnaire Execution Modal
  const [activeAssignment, setActiveAssignment] =
    useState<AssessmentAssignment | null>(null);
  const [answersMap, setAnswersMap] = useState<AssignmentAnswersMap>({});
  const [baseAnswersMap, setBaseAnswersMap] = useState<AssignmentAnswersMap>({});
  const [draftRestoredAt, setDraftRestoredAt] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [confirmResetDraft, setConfirmResetDraft] = useState(false);
  const [draftVersion, setDraftVersion] = useState(0);
  const skipNextAutoSaveRef = useRef(false);

  // Refresh Monthly Monitoring Modal
  const [refreshProgramId, setRefreshProgramId] = useState<string | null>(null);
  const [monitoringMonth, setMonitoringMonth] = useState(3);
  const [actualAchievement, setActualAchievement] = useState('');
  const [monitoringNotes, setMonitoringNotes] = useState('');
  const [monthlyResult, setMonthlyResult] =
    useState<MonthlyMonitoringResult>('Tercapai / On Track');

  const visibleStoreIds = useMemo(
    () => (currentUser ? getVisibleStoreIdsForUser(currentUser, db) : null),
    [currentUser, db]
  );

  // Visibility rule for Assessment selection
  const availableAssessments = useMemo(() => {
    if (!currentUser) return [];
    return db.assessments.filter((a) => {
      if (!a.is_active) return false;
      if (currentUser.role === 'SuperUser') return a.allow_manual_add === true;
      return currentUser.role === 'SuperAdmin';
    });
  }, [db.assessments, currentUser]);

  // Scoped Schedules (also retains transferred employees visible in new store)
  const scopedSchedules = useMemo(() => {
    return db.scheduled_assessments.filter((s) => {
      if (!visibleStoreIds) return true;
      if (s.target_store_id && visibleStoreIds.includes(s.target_store_id))
        return true;
      if (
        getScheduleMassStoreIds(s).some((sid) => visibleStoreIds.includes(sid))
      )
        return true;
      if (s.target_employee_nip) {
        const emp = db.employees.find((e) => e.nip === s.target_employee_nip);
        if (
          emp &&
          (visibleStoreIds.includes(emp.store_id) ||
            visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(emp)))
        ) {
          return true;
        }
      }
      return db.assessment_assignments.some((asg) => {
        if (asg.scheduled_assessment_id !== s.id) return false;
        if (
          asg.target_store_id_snapshot &&
          visibleStoreIds.includes(asg.target_store_id_snapshot)
        ) {
          return true;
        }
        const targetEmp = db.employees.find((e) => e.nip === asg.target_employee_nip);
        return targetEmp
          ? visibleStoreIds.includes(targetEmp.store_id) ||
              visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(targetEmp))
          : false;
      });
    });
  }, [db.scheduled_assessments, db.employees, db.assessment_assignments, visibleStoreIds]);

  const scheduleFilterFields = useMemo<TableFilterField[]>(
    () => [
      {
        key: 'scheduling_mode',
        label: 'Mode Penjadwalan',
        multi: true,
        options: [
          {
            value: 'Penilai Random sesuai Komposisi',
            label: 'Penilai Random sesuai Komposisi',
          },
          { value: 'Penilai Spesifik', label: 'Penilai Spesifik' },
          {
            value: 'Penilai Massal per Penempatan',
            label: 'Penilai Massal per Penempatan',
          },
          { value: 'Self Asesment', label: 'Self Asesment' },
        ],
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
        key: 'include_presence',
        label: 'Presensi',
        multi: false,
        options: [
          { value: 'yes', label: 'Wajib Presensi' },
          { value: 'no', label: 'Tidak Aktif' },
        ],
      },
    ],
    [db.assessment_groups]
  );

  const scheduleSort = useColumnSort<
    | 'instrument'
    | 'mode'
    | 'target'
    | 'date'
    | 'progress'
    | 'presence'
  >();

  const sortedScopedSchedules = useMemo(
    () =>
      sortRowsByState(scopedSchedules, scheduleSort.sort, {
        instrument: (sch) => {
          const asm = db.assessments.find((a) => a.id === sch.assessment_id);
          return `${asm?.name || sch.assessment_id} ${sch.period_label}`;
        },
        mode: (sch) => sch.scheduling_mode,
        target: (sch) => {
          const targetEmp = sch.target_employee_nip
            ? db.employees.find((e) => e.nip === sch.target_employee_nip)
            : null;
          if (targetEmp) return targetEmp.name;
          const store = db.stores.find(
            (s) => s.id === (sch.target_store_id || sch.mass_assessor_store_id)
          );
          return `${sch.target_employment_status || ''} ${store ? formatStoreLabel(store) : ''}`.trim();
        },
        date: (sch) => sch.start_date || '',
        progress: (sch) => {
          const tasks = db.assessment_assignments.filter(
            (a) => a.scheduled_assessment_id === sch.id
          );
          if (tasks.length === 0) return 0;
          return tasks.filter((t) => t.status === 'completed').length / tasks.length;
        },
        presence: (sch) => (sch.include_presence ? 1 : 0),
      }),
    [scopedSchedules, scheduleSort.sort, db.assessments, db.employees, db.stores, db.assessment_assignments]
  );

  const schedulesTable = useTableState(sortedScopedSchedules, {
    filterFn: (sch, searchLower, appliedFilters) => {
      const asm = db.assessments.find((a) => a.id === sch.assessment_id);
      if (
        !matchesMultiFilter(appliedFilters.scheduling_mode, sch.scheduling_mode)
      ) {
        return false;
      }
      if (
        !matchesMultiFilter(
          appliedFilters.assessment_group_id,
          asm?.assessment_group_id
        )
      ) {
        return false;
      }
      if (appliedFilters.include_presence === 'yes' && !sch.include_presence) {
        return false;
      }
      if (appliedFilters.include_presence === 'no' && sch.include_presence) {
        return false;
      }
      if (!searchLower) return true;

      const massIds = getScheduleMassStoreIds(sch);
      const store = db.stores.find(
        (s) => s.id === (sch.target_store_id || massIds[0])
      );
      const massStoreLabels = massIds
        .map((sid) => {
          const ms = db.stores.find((st) => st.id === sid);
          return ms ? formatStoreLabel(ms) : '';
        })
        .filter(Boolean)
        .join(' ');
      const targetEmp = sch.target_employee_nip
        ? db.employees.find((e) => e.nip === sch.target_employee_nip)
        : null;
      const targetPos = sch.target_position_id
        ? db.positions.find((p) => p.id === sch.target_position_id)
        : null;
      const empStore = targetEmp
        ? db.stores.find((s) => s.id === targetEmp.store_id)
        : null;
      const storeLabel = `${
        store
          ? formatStoreLabel(store)
          : empStore
            ? formatStoreLabel(empStore)
            : ''
      } ${massStoreLabels}`.trim();

      return [
        asm?.name || sch.assessment_id,
        sch.period_label,
        sch.stage_label || '',
        sch.tracking_month_number ? `Bulan ke-${sch.tracking_month_number}` : '',
        sch.detail,
        sch.scheduling_mode,
        targetEmp?.name || '',
        targetEmp?.nickname || '',
        targetEmp?.nip || '',
        sch.target_employment_status || '',
        targetPos ? formatPositionLabel(targetPos) : '',
        storeLabel,
        `${sch.start_date} ${sch.end_date}`,
      ].some((val) => val.toLowerCase().includes(searchLower));
    },
  });

  // My Assessment Tasks
  const myAssignments = useMemo(() => {
    if (!currentUser) return [];
    return db.assessment_assignments.filter(
      (a) => a.assessor_nip === currentUser.nip
    );
  }, [db.assessment_assignments, currentUser]);

  // Scoped Refresh Programs
  const scopedRefreshPrograms = useMemo(() => {
    if (!currentUser) return [];
    return db.employee_refresh_programs.filter((rp) => {
      if (currentUser.role === 'User') return rp.employee_nip === currentUser.nip;
      if (visibleStoreIds && !visibleStoreIds.includes(rp.store_id)) return false;
      return true;
    });
  }, [db.employee_refresh_programs, currentUser, visibleStoreIds]);

  const showRefreshMonitoringTab =
    currentUser?.role === 'Admin' ||
    currentUser?.role === 'SuperAdmin' ||
    scopedRefreshPrograms.length > 0;

  const showAdhocQueueTab =
    Boolean(currentUser) && currentUser!.role !== 'User' && !isTasksMode;

  const adhocQueueItems = useMemo(() => {
    if (!showAdhocQueueTab || !currentUser) return [];
    return computeAdhocTriggerQueue(db, currentUser);
  }, [showAdhocQueueTab, currentUser, db]);

  const effectiveSubTab: SubTab =
    currentUser?.role === 'User'
      ? 'refresh-monitoring'
      : !showRefreshMonitoringTab && subTab === 'refresh-monitoring'
      ? 'schedules'
      : !showAdhocQueueTab && subTab === 'adhoc-queue'
      ? 'schedules'
      : subTab;

  useEffect(() => {
    if (isTasksMode) return;
    if (
      currentUser?.role !== 'User' &&
      !showRefreshMonitoringTab &&
      subTab === 'refresh-monitoring'
    ) {
      setSubTab('schedules');
    }
  }, [currentUser?.role, isTasksMode, showRefreshMonitoringTab, subTab]);

  const activeAssessmentObj = db.assessments.find(
    (a) => a.id === (selectedAssessmentId || availableAssessments[0]?.id)
  );

  const applyTrackRecordPeriod = (nextQ: 1 | 2 | 3 | 4, nextY: number) => {
    setTrackRecordQuarter(nextQ);
    setTrackRecordYear(nextY);
    if (periodType === 'quarter') {
      setQuarterNum(nextQ);
      setYearNum(nextY);
      setPeriodLabel(
        formatSchedulePeriodLabel({
          periodType: 'quarter',
          year: nextY,
          quarter: nextQ,
        })
      );
    }
  };

  const syncPeriodLabel = (
    nextType: SchedulePeriodType,
    nextYear: number,
    nextMonth: number,
    nextQuarter: 1 | 2 | 3 | 4,
    nextSemester: 1 | 2
  ) => {
    setPeriodLabel(
      formatSchedulePeriodLabel({
        periodType: nextType,
        year: nextYear,
        month: nextMonth,
        quarter: nextQuarter,
        semester: nextSemester,
      })
    );
  };

  const quarterlyResolutionPreview = useMemo(() => {
    if (
      !createOpen ||
      activeAssessmentObj?.scheduling_mode !== 'Penilai Random sesuai Komposisi' ||
      !useQuarterlyResolution
    ) {
      return null;
    }

    const safeYear =
      Number.isFinite(trackRecordYear) && trackRecordYear >= 2000 && trackRecordYear <= 2100
        ? trackRecordYear
        : new Date().getFullYear();

    const resolutionMap = buildQuarterlyResolutionMap(
      db.employees,
      db.employee_role_tracks,
      safeYear,
      trackRecordQuarter
    );
    const windows = getQuarterMonthWindows(safeYear, trackRecordQuarter);
    const cleanTargetStatus = targetStatus.trim().toLowerCase();

    const matchedTargets = db.employees.filter((em) => {
      if (!isEmployeeAssessable(em)) return false;
      const res = resolutionMap.get(em.nip);
      if (!res) return false;
      if (res.targetStoreId !== targetStoreId) return false;
      if (res.targetPositionId !== targetPositionId) return false;
      return res.targetStatus.toLowerCase() === cleanTargetStatus;
    });

    const shiftedAssessors = db.employees
      .filter((em) => {
        if (!isEmployeeCanAssess(em)) return false;
        const res = resolutionMap.get(em.nip);
        if (!res || !res.differsFromTarget) return false;
        if (
          !activeAssessmentObj.allow_cross_placement_assessor &&
          res.targetStoreId !== targetStoreId
        ) {
          return false;
        }
        return true;
      })
      .map((em) => ({
        emp: em,
        res: resolutionMap.get(em.nip)!,
      }));

    return {
      quarter: trackRecordQuarter,
      year: safeYear,
      monthRangeLabel: `${windows[0]?.monthLabel}–${windows[2]?.monthLabel} ${safeYear}`,
      lastMonthLabel: `${windows[2]?.monthLabel} ${safeYear}`,
      matchedTargets: matchedTargets.map((em) => ({
        emp: em,
        res: resolutionMap.get(em.nip)!,
      })),
      shiftedAssessors,
    };
  }, [
    createOpen,
    activeAssessmentObj,
    useQuarterlyResolution,
    db.employees,
    db.employee_role_tracks,
    trackRecordYear,
    trackRecordQuarter,
    targetStatus,
    targetStoreId,
    targetPositionId,
  ]);

  if (!currentUser) return null;

  const canCreateSchedule =
    currentUser.role === 'SuperAdmin' || currentUser.role === 'SuperUser';

  const detectDefaultTargetContext = (
    emp?: Employee,
    asm?: typeof activeAssessmentObj
  ): 'official' | 'parallel' => {
    if (!emp || !hasActiveParallelRole(emp)) return 'official';
    if (!asm) return 'official';
    const parallelTypeLower = (emp.parallel_role_type || '').trim().toLowerCase();
    const ag = db.assessment_groups.find((g) => g.id === asm.assessment_group_id);
    const hay = `${asm.name} ${ag?.name || ''}`.toLowerCase();
    if (parallelTypeLower && hay.includes(parallelTypeLower)) {
      return 'parallel';
    }
    const blockPosIds = new Set(
      asm.question_blocks.flatMap((b) =>
        b.position_ids?.length ? b.position_ids : b.position_id ? [b.position_id] : []
      )
    );
    if (
      blockPosIds.size > 0 &&
      emp.parallel_position_id &&
      blockPosIds.has(emp.parallel_position_id) &&
      !blockPosIds.has(emp.position_id)
    ) {
      return 'parallel';
    }
    return 'official';
  };

  const selectedTargetEmpObj = db.employees.find((e) => e.nip === targetEmployeeNip);
  const selectedTargetHasParallel = hasActiveParallelRole(selectedTargetEmpObj);

  const renderTargetContextSelector = () => {
    if (!selectedTargetEmpObj || !selectedTargetHasParallel) return null;
    const officialPos = db.positions.find((p) => p.id === selectedTargetEmpObj.position_id);
    const parallelPos = db.positions.find(
      (p) => p.id === selectedTargetEmpObj.parallel_position_id
    );
    return (
      <div className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/50 dark:bg-orange-950/35 p-3 space-y-1.5">
        <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
          Konteks Penilaian Target (Karyawan dengan Peran Paralel)
        </label>
        <SearchableSelect
          value={targetRoleContext}
          onChange={(val) =>
            setTargetRoleContext(val as 'official' | 'parallel')
          }
          searchable={false}
          compact
          ariaLabel="Konteks Penilaian Target"
          options={[
            {
              value: 'official',
              label: `Peran Resmi: ${selectedTargetEmpObj.employment_status} · ${
                officialPos
                  ? formatPositionLabel(officialPos)
                  : selectedTargetEmpObj.position_id
              }`,
            },
            {
              value: 'parallel',
              label: `Peran Paralel: ${selectedTargetEmpObj.parallel_role_type} · ${
                parallelPos
                  ? formatPositionLabel(parallelPos)
                  : selectedTargetEmpObj.parallel_position_id
              }`,
            },
          ]}
        />
        <p className="text-[11px] text-slate-600 dark:text-slate-400">
          Menentukan butir soal posisi, pencocokan Standar Penilaian, serta tampilan konteks di Dashboard &amp; Grup Asesment.
        </p>
      </div>
    );
  };

  const openCreateModal = () => {
    const firstAsm = availableAssessments[0];
    if (!firstAsm) {
      showToast(
        'Tidak Ada Instrumen Tersedia',
        'Belum ada instrumen Penilaian aktif yang diizinkan untuk peran Anda.',
        'warning'
      );
      return;
    }
    setSelectedAssessmentId(firstAsm.id);
    setStageLabel(firstAsm.stage_options?.[0] || '');
    setTrackingMonthNumber(firstAsm.track_month_sequence ? '1' : '');
    const initialUseQuarterly =
      firstAsm.scheduling_mode === 'Penilai Random sesuai Komposisi' &&
      Boolean(firstAsm.use_quarterly_role_resolution);
    setUseQuarterlyResolution(initialUseQuarterly);
    if (initialUseQuarterly) {
      const defQ = (firstAsm.quarterly_resolution_quarter ||
        getCurrentCalendarQuarter()) as 1 | 2 | 3 | 4;
      const defY = firstAsm.quarterly_resolution_year || new Date().getFullYear();
      setPeriodType('quarter');
      setQuarterNum(defQ);
      setYearNum(defY);
      setTrackRecordQuarter(defQ);
      setTrackRecordYear(defY);
      setPeriodLabel(
        formatSchedulePeriodLabel({
          periodType: 'quarter',
          year: defY,
          quarter: defQ,
        })
      );
    } else {
      setTrackRecordQuarter(
        (firstAsm.quarterly_resolution_quarter || quarterNum) as 1 | 2 | 3 | 4
      );
      setTrackRecordYear(firstAsm.quarterly_resolution_year || yearNum);
      syncPeriodLabel(periodType, yearNum, monthNum, quarterNum, semesterNum);
    }
    const defaultStore = visibleStoreIds ? visibleStoreIds[0] : db.stores[0]?.id || '';
    setTargetStoreId(defaultStore);
    setMassAssessorStoreId(defaultStore);
    setMassTargetConfigs([]);
    const targetFilterFn =
      firstAsm.scheduling_mode === 'Self Asesment'
        ? isEmployeeSelfAssessable
        : isEmployeeAssessable;
    const firstUser =
      db.employees.find(
        (e) =>
          targetFilterFn(e) &&
          e.role === 'User' &&
          (!visibleStoreIds ||
            visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(e)))
      ) ||
      db.employees.find(
        (e) =>
          targetFilterFn(e) &&
          (!visibleStoreIds ||
            visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(e)))
      );
    setTargetEmployeeNip(firstUser?.nip || '');
    setTargetRoleContext(detectDefaultTargetContext(firstUser, firstAsm));
    setTargetStatus(getEmploymentStatusOptions(db)[0] || '');
    setSelectedAssessorNips([]);
    setSelfTargetMode('individual');
    setSelfStatusFilter('ALL');
    setSelfStoreFilter(visibleStoreIds ? visibleStoreIds[0] || 'ALL' : 'ALL');
    setSelfPositionFilter('ALL');
    setFollowUpAssessmentIdOverride('');
    setFollowUpStageLabelOverride('');
    setFollowUpScopeOverride('');
    setFollowUpAssessorOverrides({});
    setPresenceAssessorByStore({});
    setPresenceScoringMode('weighted_80_20');
    setCreateOpen(true);
  };

  const handleCreateSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssessmentObj) return;

    const mode = activeAssessmentObj.scheduling_mode;
    const newScheduleId = newUuid();
    const generatedAssignments: AssessmentAssignment[] = [];

    const hasStages = (activeAssessmentObj.stage_options?.length || 0) > 0;
    const resolvedStageLabel = hasStages
      ? stageLabel.trim() || activeAssessmentObj.stage_options![0]
      : undefined;

    const hasTrackMonth = Boolean(activeAssessmentObj.track_month_sequence);
    const maxTrackMonths = Math.max(
      1,
      Math.min(24, Number(activeAssessmentObj.max_tracking_months || 3))
    );
    const parsedTrackMonth = Number(trackingMonthNumber);
    if (
      hasTrackMonth &&
      (!trackingMonthNumber.trim() ||
        !Number.isInteger(parsedTrackMonth) ||
        parsedTrackMonth < 1 ||
        parsedTrackMonth > maxTrackMonths)
    ) {
      showToast(
        'Bulan ke-n Wajib Dipilih',
        `Pilih Bulan ke-n (Bulan ke-1 s.d. Bulan ke-${maxTrackMonths}) sebelum membuat jadwal.`,
        'error'
      );
      return;
    }
    const resolvedTrackingMonthNumber = hasTrackMonth
      ? parsedTrackMonth
      : undefined;

    if (!Number.isFinite(yearNum) || yearNum < 2000 || yearNum > 2100) {
      showToast(
        'Tahun Tidak Valid',
        'Masukkan Tahun Penilaian antara 2000 hingga 2100.',
        'error'
      );
      return;
    }
    const safeYearNum = Math.trunc(yearNum);
    const normalizedPeriod = normalizeSchedulePeriodFields({
      periodType,
      year: safeYearNum,
      month: monthNum,
      quarter: quarterNum,
      semester: semesterNum,
    });
    const fallbackPeriodLabel = formatSchedulePeriodLabel({
      periodType,
      year: safeYearNum,
      month: monthNum,
      quarter: quarterNum,
      semester: semesterNum,
    });
    const resolvedPeriodLabel = periodLabel.trim() || fallbackPeriodLabel;

    let resolvedSelfSingleNip: string | undefined;
    let resolvedSingleTargetStatus: EmploymentStatus | undefined;
    let resolvedSingleTargetPosId: string | undefined;
    let resolvedSingleTargetStoreId: string | undefined;

    const resolveSingleContext = (emp: Employee) => {
      if (targetRoleContext === 'parallel' && hasActiveParallelRole(emp)) {
        return {
          positionId: emp.parallel_position_id!,
          status: emp.parallel_role_type as EmploymentStatus,
        };
      }
      return {
        positionId: emp.position_id,
        status: emp.employment_status,
      };
    };

    if (mode === 'Self Asesment') {
      const selfMatchedEntries: {
        emp: Employee;
        positionId: string;
        status: EmploymentStatus;
        effectiveStoreId: string;
      }[] = [];

      if (selfTargetMode === 'individual') {
        const emp = db.employees.find(
          (em) =>
            isEmployeeSelfAssessable(em) &&
            em.nip === targetEmployeeNip &&
            (!visibleStoreIds ||
              visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(em)))
        );
        if (emp) {
          const ctx = resolveSingleContext(emp);
          selfMatchedEntries.push({
            emp,
            ...ctx,
            effectiveStoreId: getEmployeeEffectiveAssessmentStoreId(emp),
          });
        }
      } else {
        for (const em of db.employees) {
          if (!isEmployeeSelfAssessable(em)) continue;
          const effStoreId = getEmployeeEffectiveAssessmentStoreId(em);
          if (visibleStoreIds && !visibleStoreIds.includes(effStoreId)) continue;
          if (selfStoreFilter !== 'ALL' && effStoreId !== selfStoreFilter) continue;
          const matchedPair = matchEmployeeRolePair(
            em,
            selfStatusFilter === 'ALL' ? undefined : selfStatusFilter,
            selfPositionFilter === 'ALL' ? undefined : selfPositionFilter
          );
          if (matchedPair) {
            selfMatchedEntries.push({
              emp: em,
              positionId: matchedPair.position_id,
              status: matchedPair.status,
              effectiveStoreId: effStoreId,
            });
          }
        }
      }

      if (selfMatchedEntries.length === 0) {
        showToast(
          'Peserta Tidak Ditemukan',
          'Pilih minimal 1 karyawan aktif dengan izin Bisa Dinilai & Bisa Menilai aktif untuk Self Asesment.',
          'warning'
        );
        return;
      }

      if (selfMatchedEntries.length === 1) {
        resolvedSelfSingleNip = selfMatchedEntries[0].emp.nip;
        resolvedSingleTargetStatus = selfMatchedEntries[0].status;
        resolvedSingleTargetPosId = selfMatchedEntries[0].positionId;
        resolvedSingleTargetStoreId = selfMatchedEntries[0].effectiveStoreId;
      }

      for (const item of selfMatchedEntries) {
        generatedAssignments.push({
          id: newUuid(),
          scheduled_assessment_id: newScheduleId,
          assessment_id: activeAssessmentObj.id,
          target_employee_nip: item.emp.nip,
          assessor_nip: item.emp.nip,
          assigned_question_ids: resolveAssignedQuestions(
            activeAssessmentObj,
            item.positionId,
            db.questions
          ),
          status: 'pending',
          answers: [],
          target_position_id_snapshot: item.positionId,
          target_store_id_snapshot: item.effectiveStoreId,
          target_employment_status_snapshot: item.status,
        });
      }
    } else if (mode === 'Penilai Spesifik') {
      const targetEmp = db.employees.find(
        (em) => em.nip === targetEmployeeNip && isEmployeeAssessable(em)
      );
      const activeAssessorNips = selectedAssessorNips.filter((nip) =>
        db.employees.some((em) => em.nip === nip && isEmployeeCanAssess(em))
      );
      if (!targetEmp || activeAssessorNips.length === 0) {
        showToast(
          'Lengkapi Data',
          'Pilih karyawan yang berizin Bisa Dinilai dan minimal 1 penilai yang berizin Bisa Menilai.',
          'error'
        );
        return;
      }
      if (activeAssessorNips.length > activeAssessmentObj.assessor_quota) {
        showToast(
          'Melebihi Kuota Penilai',
          `Maksimal penilai untuk instrumen ini adalah ${activeAssessmentObj.assessor_quota} orang.`,
          'error'
        );
        return;
      }
      const ctx = resolveSingleContext(targetEmp);
      const effectiveTargetStoreId = getEmployeeEffectiveAssessmentStoreId(targetEmp);
      resolvedSingleTargetStatus = ctx.status;
      resolvedSingleTargetPosId = ctx.positionId;
      resolvedSingleTargetStoreId = effectiveTargetStoreId;

      for (const assessorNip of activeAssessorNips) {
        generatedAssignments.push({
          id: newUuid(),
          scheduled_assessment_id: newScheduleId,
          assessment_id: activeAssessmentObj.id,
          target_employee_nip: targetEmployeeNip,
          assessor_nip: assessorNip,
          assigned_question_ids: resolveAssignedQuestions(
            activeAssessmentObj,
            ctx.positionId,
            db.questions
          ),
          status: 'pending',
          answers: [],
          target_position_id_snapshot: ctx.positionId,
          target_store_id_snapshot: effectiveTargetStoreId,
          target_employment_status_snapshot: ctx.status,
        });
      }
    } else if (mode === 'Penilai Random sesuai Komposisi') {
      if (!targetStatus.trim()) {
        showToast(
          'Lengkapi Data',
          'Pilih Status Karyawan target terlebih dahulu (tambahkan di Konfigurasi -> Status Karyawan).',
          'error'
        );
        return;
      }

      if (useQuarterlyResolution) {
        if (
          !Number.isFinite(trackRecordYear) ||
          trackRecordYear < 2000 ||
          trackRecordYear > 2100
        ) {
          showToast(
            'Tahun Track Record Tidak Valid',
            'Masukkan Tahun Acuan Triwulan antara 2000 hingga 2100.',
            'error'
          );
          return;
        }

        const resolutionMap = buildQuarterlyResolutionMap(
          db.employees,
          db.employee_role_tracks,
          trackRecordYear,
          trackRecordQuarter
        );
        const cleanTargetStatus = targetStatus.trim().toLowerCase();
        const targets = db.employees.filter((em) => {
          if (!isEmployeeAssessable(em)) return false;
          const res = resolutionMap.get(em.nip);
          if (!res) return false;
          if (res.targetStoreId !== targetStoreId) return false;
          if (res.targetPositionId !== targetPositionId) return false;
          return res.targetStatus.toLowerCase() === cleanTargetStatus;
        });

        if (targets.length === 0) {
          showToast(
            'Target Tidak Ditemukan',
            `Tidak ada karyawan aktif berizin Bisa Dinilai pada posisi akhir TW${trackRecordQuarter} ${trackRecordYear} (${getQuarterMonthsSummary(trackRecordQuarter)}) yang sesuai dengan tipe, toko, dan jabatan target.`,
            'warning'
          );
          return;
        }

        const assessorIdentityMap = new Map<string, QuarterlyAssessorIdentity>();
        for (const [nip, res] of resolutionMap.entries()) {
          assessorIdentityMap.set(nip, {
            status: res.assessorStatus,
            position_id: res.assessorPositionId,
            store_id: res.targetStoreId,
          });
        }

        const scheduleBalance = createAssessorBalanceState();
        for (const targetEmp of targets) {
          const targetRes = resolutionMap.get(targetEmp.nip)!;
          const picked = pickRandomAssessors(
            targetEmp,
            {
              target_store_id: targetStoreId,
              target_position_id: targetPositionId,
            },
            activeAssessmentObj,
            db,
            targetPositionId,
            assessorIdentityMap,
            scheduleBalance
          );
          for (const assessor of picked) {
            const assessorRes = resolutionMap.get(assessor.nip);
            generatedAssignments.push({
              id: newUuid(),
              scheduled_assessment_id: newScheduleId,
              assessment_id: activeAssessmentObj.id,
              target_employee_nip: targetEmp.nip,
              assessor_nip: assessor.nip,
              assigned_question_ids: resolveAssignedQuestions(
                activeAssessmentObj,
                targetRes.targetPositionId,
                db.questions
              ),
              status: 'pending',
              answers: [],
              target_position_id_snapshot: targetRes.targetPositionId,
              target_store_id_snapshot: targetRes.targetStoreId,
              target_employment_status_snapshot: targetRes.targetStatus,
              assessor_position_id_snapshot:
                assessorRes?.assessorPositionId || assessor.position_id,
              assessor_employment_status_snapshot:
                assessorRes?.assessorStatus || assessor.employment_status,
              assessor_source_category:
                assessorRes?.assessorSourceCategory || 'Utama',
            });
          }
        }
      } else {
        const targets = db.employees.filter((em) => {
          if (
            !isEmployeeAssessable(em) ||
            getEmployeeEffectiveAssessmentStoreId(em) !== targetStoreId
          ) {
            return false;
          }
          return Boolean(matchEmployeeRolePair(em, targetStatus, targetPositionId));
        });
        if (targets.length === 0) {
          showToast(
            'Target Tidak Ditemukan',
            'Tidak ada karyawan aktif berizin Bisa Dinilai yang sesuai dengan tipe, toko, dan jabatan target.',
            'warning'
          );
          return;
        }
        const scheduleBalance = createAssessorBalanceState();
        for (const targetEmp of targets) {
          const picked = pickRandomAssessors(
            targetEmp,
            { target_store_id: targetStoreId, target_position_id: targetPositionId },
            activeAssessmentObj,
            db,
            targetPositionId,
            undefined,
            scheduleBalance
          );
          for (const assessor of picked) {
            generatedAssignments.push({
              id: newUuid(),
              scheduled_assessment_id: newScheduleId,
              assessment_id: activeAssessmentObj.id,
              target_employee_nip: targetEmp.nip,
              assessor_nip: assessor.nip,
              assigned_question_ids: resolveAssignedQuestions(
                activeAssessmentObj,
                targetPositionId,
                db.questions
              ),
              status: 'pending',
              answers: [],
              target_position_id_snapshot: targetPositionId,
              target_store_id_snapshot: targetStoreId,
              target_employment_status_snapshot: targetStatus,
            });
          }
        }
      }
    } else if (mode === 'Penilai Massal per Penempatan') {
      const useMassConfirm =
        activeAssessmentObj.require_mass_confirmation !== false;

      if (useMassConfirm) {
        if (massTargetConfigs.length === 0) {
          showToast(
            'Pilih Target Dinilai',
            'Centang minimal 1 orang yang akan dinilai pada Tahap 1.',
            'error'
          );
          return;
        }
        const batchSchedules: ScheduledAssessment[] = [];
        const batchAssignments: AssessmentAssignment[] = [];

        for (const cfg of massTargetConfigs) {
          const targetEmp = db.employees.find(
            (em) => em.nip === cfg.nip && isEmployeeAssessable(em)
          );
          if (!targetEmp) continue;
          const assessors = getAssessorsForTarget(db, cfg.nip, cfg.storeIds);
          if (cfg.storeIds.length === 0 || assessors.length === 0) {
            showToast(
              'Cakupan Penilai Belum Lengkap',
              `${targetEmp.name} belum memiliki lokasi penilai dengan penilai aktif.`,
              'error'
            );
            return;
          }

          const hasPar = hasActiveParallelRole(targetEmp);
          const ctx =
            cfg.roleContext === 'parallel' && hasPar
              ? {
                  positionId: targetEmp.parallel_position_id!,
                  status: targetEmp.parallel_role_type as EmploymentStatus,
                }
              : {
                  positionId: targetEmp.position_id,
                  status: targetEmp.employment_status,
                };
          const effTargetStoreId =
            getEmployeeEffectiveAssessmentStoreId(targetEmp);
          const schId = newUuid();

          for (const assessor of assessors) {
            const assessorHasPar = hasActiveParallelRole(assessor);
            batchAssignments.push({
              id: newUuid(),
              scheduled_assessment_id: schId,
              assessment_id: activeAssessmentObj.id,
              target_employee_nip: targetEmp.nip,
              assessor_nip: assessor.nip,
              assigned_question_ids: resolveAssignedQuestions(
                activeAssessmentObj,
                ctx.positionId,
                db.questions
              ),
              status: 'pending',
              answers: [],
              target_position_id_snapshot: ctx.positionId,
              target_store_id_snapshot: effTargetStoreId,
              target_employment_status_snapshot: ctx.status,
              assessor_position_id_snapshot: assessor.position_id,
              assessor_employment_status_snapshot: assessor.employment_status,
              assessor_source_category: assessorHasPar
                ? (assessor.parallel_role_type as 'Magang' | 'Refresh' | 'PLT') ||
                  'Utama'
                : 'Utama',
            });
          }

          const targetOverrideNips = (
            followUpAssessorOverrides[targetEmp.nip] || []
          ).filter(Boolean);
          const perTargetOverrides =
            targetOverrideNips.length > 0
              ? { [targetEmp.nip]: targetOverrideNips }
              : undefined;

          batchSchedules.push({
            id: schId,
            assessment_id: activeAssessmentObj.id,
            period_label: resolvedPeriodLabel,
            period_type: normalizedPeriod.period_type,
            year: normalizedPeriod.year,
            quarter: normalizedPeriod.quarter,
            semester: normalizedPeriod.semester,
            month: normalizedPeriod.month,
            scheduling_mode: mode,
            target_employee_nip: targetEmp.nip,
            target_employment_status: ctx.status,
            target_store_id: effTargetStoreId,
            target_position_id: ctx.positionId,
            include_presence: false,
            mass_assessor_store_id: cfg.storeIds[0],
            mass_assessor_location_type_ids: cfg.locationTypeIds,
            mass_assessor_store_ids: cfg.storeIds,
            start_date: startDate,
            end_date: endDate,
            detail,
            stage_label: resolvedStageLabel,
            tracking_month_number: resolvedTrackingMonthNumber,
            follow_up_assessment_id_override:
              followUpAssessmentIdOverride || undefined,
            follow_up_stage_label_override:
              followUpStageLabelOverride || undefined,
            follow_up_assessor_scope_override:
              followUpScopeOverride || undefined,
            follow_up_assessor_overrides: perTargetOverrides,
            created_by_nip: currentUser.nip,
            created_at: new Date().toISOString(),
          });
        }

        if (batchSchedules.length === 0) {
          showToast(
            'Target Tidak Valid',
            'Tidak ada kandidat valid yang dapat dijadwalkan.',
            'error'
          );
          return;
        }

        mutateDb((prev) => ({
          ...prev,
          scheduled_assessments: [
            ...batchSchedules,
            ...prev.scheduled_assessments,
          ],
          assessment_assignments: [
            ...batchAssignments,
            ...prev.assessment_assignments,
          ],
        }));

        setCreateOpen(false);
        setMassTargetConfigs([]);
        showToast(
          'Jadwal Penilaian Dibuat',
          `${batchSchedules.length} jadwal (${batchAssignments.length} tugas penilai) berhasil dikirim ke antrean.`
        );
        return;
      }

      // Legacy quick mode (when require_mass_confirmation is explicitly turned off)
      const targetEmp = db.employees.find(
        (em) => em.nip === targetEmployeeNip && isEmployeeAssessable(em)
      );
      if (!targetEmp || !massAssessorStoreId) {
        showToast(
          'Lengkapi Data',
          'Pilih karyawan berizin Bisa Dinilai dan lokasi penilai massal.',
          'error'
        );
        return;
      }
      const ctx = resolveSingleContext(targetEmp);
      const effectiveTargetStoreId = getEmployeeEffectiveAssessmentStoreId(targetEmp);
      resolvedSingleTargetStatus = ctx.status;
      resolvedSingleTargetPosId = ctx.positionId;
      resolvedSingleTargetStoreId = effectiveTargetStoreId;
      const massAssessors = getAssessorsForTarget(db, targetEmployeeNip, [
        massAssessorStoreId,
      ]);
      for (const assessor of massAssessors) {
        generatedAssignments.push({
          id: newUuid(),
          scheduled_assessment_id: newScheduleId,
          assessment_id: activeAssessmentObj.id,
          target_employee_nip: targetEmployeeNip,
          assessor_nip: assessor.nip,
          assigned_question_ids: resolveAssignedQuestions(
            activeAssessmentObj,
            ctx.positionId,
            db.questions
          ),
          status: 'pending',
          answers: [],
          target_position_id_snapshot: ctx.positionId,
          target_store_id_snapshot: effectiveTargetStoreId,
          target_employment_status_snapshot: ctx.status,
          assessor_position_id_snapshot: assessor.position_id,
          assessor_employment_status_snapshot: assessor.employment_status,
          assessor_source_category: 'Utama',
        });
      }
    }

    const isQuarterlyMode =
      mode === 'Penilai Random sesuai Komposisi' && useQuarterlyResolution;
    const effectivePeriod =
      isQuarterlyMode && periodType === 'quarter'
        ? normalizeSchedulePeriodFields({
            periodType: 'quarter',
            year: trackRecordYear,
            quarter: trackRecordQuarter,
          })
        : normalizedPeriod;
    const effectivePeriodLabel =
      periodLabel.trim() ||
      formatSchedulePeriodLabel({
        periodType: effectivePeriod.period_type,
        year: effectivePeriod.year,
        month: effectivePeriod.month,
        quarter: effectivePeriod.quarter,
        semester: effectivePeriod.semester,
      });

    const newSchedule: ScheduledAssessment = {
      id: newScheduleId,
      assessment_id: activeAssessmentObj.id,
      period_label: effectivePeriodLabel,
      period_type: effectivePeriod.period_type,
      year: effectivePeriod.year,
      quarter: effectivePeriod.quarter,
      semester: effectivePeriod.semester,
      month: effectivePeriod.month,
      scheduling_mode: mode,
      target_employee_nip:
        mode === 'Penilai Spesifik' || mode === 'Penilai Massal per Penempatan'
          ? targetEmployeeNip
          : mode === 'Self Asesment'
            ? resolvedSelfSingleNip
            : undefined,
      assessor_nips:
        mode === 'Penilai Spesifik' ? selectedAssessorNips : undefined,
      target_employment_status:
        mode === 'Penilai Random sesuai Komposisi'
          ? targetStatus
          : mode === 'Penilai Spesifik' || mode === 'Penilai Massal per Penempatan'
            ? resolvedSingleTargetStatus
            : mode === 'Self Asesment' && selfTargetMode === 'individual'
              ? resolvedSingleTargetStatus
              : mode === 'Self Asesment' &&
                  selfTargetMode === 'bulk' &&
                  selfStatusFilter !== 'ALL'
                ? (selfStatusFilter as EmploymentStatus)
                : undefined,
      target_store_id:
        mode === 'Penilai Random sesuai Komposisi'
          ? targetStoreId
          : mode === 'Penilai Spesifik' || mode === 'Penilai Massal per Penempatan'
            ? resolvedSingleTargetStoreId
            : mode === 'Self Asesment' && selfTargetMode === 'individual'
              ? resolvedSingleTargetStoreId
              : mode === 'Self Asesment' &&
                  selfTargetMode === 'bulk' &&
                  selfStoreFilter !== 'ALL'
                ? selfStoreFilter
                : undefined,
      target_position_id:
        mode === 'Penilai Random sesuai Komposisi'
          ? targetPositionId
          : mode === 'Penilai Spesifik' || mode === 'Penilai Massal per Penempatan'
            ? resolvedSingleTargetPosId
            : mode === 'Self Asesment' && selfTargetMode === 'individual'
              ? resolvedSingleTargetPosId
              : mode === 'Self Asesment' &&
                  selfTargetMode === 'bulk' &&
                  selfPositionFilter !== 'ALL'
                ? selfPositionFilter
                : undefined,
      include_presence:
        mode === 'Penilai Random sesuai Komposisi' || mode === 'Self Asesment'
          ? includePresence
          : false,
      presence_scoring_mode:
        (mode === 'Penilai Random sesuai Komposisi' || mode === 'Self Asesment') &&
        includePresence
          ? presenceScoringMode
          : 'weighted_80_20',
      presence_assessor_by_store: (() => {
        const shouldInclude =
          (mode === 'Penilai Random sesuai Komposisi' ||
            mode === 'Self Asesment') &&
          includePresence;
        if (!shouldInclude) return undefined;
        const storeIds = new Set<string>();
        for (const a of generatedAssignments) {
          const emp = db.employees.find((em) => em.nip === a.target_employee_nip);
          const stId =
            a.target_store_id_snapshot ||
            (emp ? getEmployeeEffectiveAssessmentStoreId(emp) : '') ||
            '';
          if (stId) storeIds.add(stId);
        }
        const resolvedMap: Record<string, string> = {};
        for (const stId of storeIds) {
          const chosen =
            presenceAssessorByStore[stId] ||
            resolveStorePresenceCandidates(db, stId).recommendedNip ||
            '';
          if (chosen) resolvedMap[stId] = chosen;
        }
        return Object.keys(resolvedMap).length > 0 ? resolvedMap : undefined;
      })(),
      use_quarterly_role_resolution:
        mode === 'Penilai Random sesuai Komposisi' ? useQuarterlyResolution : undefined,
      track_record_quarter: isQuarterlyMode ? trackRecordQuarter : undefined,
      track_record_year: isQuarterlyMode ? trackRecordYear : undefined,
      mass_assessor_store_id:
        mode === 'Penilai Massal per Penempatan' ? massAssessorStoreId : undefined,
      mass_assessor_store_ids:
        mode === 'Penilai Massal per Penempatan' && massAssessorStoreId
          ? [massAssessorStoreId]
          : undefined,
      mass_assessor_location_type_ids:
        mode === 'Penilai Massal per Penempatan' && massAssessorStoreId
          ? (() => {
              const lt = db.stores.find((st) => st.id === massAssessorStoreId)?.location_type_id;
              return lt ? [lt] : [];
            })()
          : undefined,
      start_date: startDate,
      end_date: endDate,
      detail,
      stage_label: resolvedStageLabel,
      tracking_month_number: resolvedTrackingMonthNumber,
      follow_up_assessment_id_override:
        followUpAssessmentIdOverride || undefined,
      follow_up_stage_label_override:
        followUpStageLabelOverride || undefined,
      follow_up_assessor_scope_override:
        followUpScopeOverride || undefined,
      follow_up_assessor_overrides:
        Object.keys(followUpAssessorOverrides).length > 0
          ? followUpAssessorOverrides
          : undefined,
      created_by_nip: currentUser.nip,
      created_at: new Date().toISOString(),
    };

    mutateDb((prev) => ({
      ...prev,
      scheduled_assessments: [newSchedule, ...prev.scheduled_assessments],
      assessment_assignments: [
        ...generatedAssignments,
        ...prev.assessment_assignments,
      ],
    }));

    setCreateOpen(false);
    showToast(
      'Jadwal Penilaian Dibuat',
      mode === 'Self Asesment'
        ? `${generatedAssignments.length} tugas Self Asesment berhasil dikirim ke akun peserta terkait.`
        : `${generatedAssignments.length} tugas penilai berhasil dikirim ke antrean.`
    );
  };

  const handleConfirmDeleteSchedule = () => {
    if (!deleteScheduleTarget) return;
    const targetId = deleteScheduleTarget.id;
    mutateDb((prev) =>
      softDeleteMainEntity(prev, 'scheduled_assessment', targetId, currentUser)
    );
    setDeleteScheduleTarget(null);
    showToast(
      'Dipindahkan ke Data Terhapus',
      'Jadwal penilaian beserta penugasan & presensi terkait dipindah ke Data Terhapus dan dapat di-Restore.',
      'info'
    );
  };

  // Presence Fill & Update Logic (editable while schedule period is active, locked after end_date)
  const handleSelectPresenceTarget = (
    sch: ScheduledAssessment,
    targetNip: string
  ) => {
    setPresenceTargetNip(targetNip);
    const existing = db.store_presence_entries.find(
      (p) =>
        p.scheduled_assessment_id === sch.id &&
        p.target_employee_nip === targetNip
    );
    if (existing) {
      setLateCount(existing.late_count ?? 0);
      setUnexcusedAbsence(existing.unexcused_absence ?? 0);
    } else {
      setLateCount(0);
      setUnexcusedAbsence(0);
    }
  };

  const handleSavePresence = (e: React.FormEvent) => {
    e.preventDefault();
    if (!presenceModalSchedule || !presenceTargetNip) return;

    if (!isPresencePeriodActive(presenceModalSchedule)) {
      showToast(
        'Periode Berakhir',
        `Periode jadwal berakhir pada ${presenceModalSchedule.end_date}. Nilai presensi sudah terkunci.`,
        'warning'
      );
      return;
    }

    const emp = db.employees.find((em) => em.nip === presenceTargetNip);
    const targetStoreId =
      (emp ? getEmployeeEffectiveAssessmentStoreId(emp) : '') ||
      presenceModalSchedule.target_store_id ||
      '';
    if (
      !canUserFillPresenceForStore(
        currentUser,
        presenceModalSchedule,
        targetStoreId
      )
    ) {
      showToast(
        'Akses Dibatasi',
        'Hanya pengisi presensi yang ditunjuk untuk lokasi ini yang berhak mengisi atau mengubah nilai.',
        'warning'
      );
      return;
    }

    const existingEntry = db.store_presence_entries.find(
      (p) =>
        p.scheduled_assessment_id === presenceModalSchedule.id &&
        p.target_employee_nip === presenceTargetNip
    );

    const { matchedRubric, scale: matchedScale, normalizedScore: score } =
      previewPresenceRubricAndScore(
        db.presence_rubrics,
        lateCount,
        unexcusedAbsence
      );

    mutateDb((prev) => {
      if (existingEntry) {
        return {
          ...prev,
          store_presence_entries: prev.store_presence_entries.map((p) =>
            p.id === existingEntry.id
              ? {
                  ...p,
                  store_id: targetStoreId || p.store_id,
                  late_count: lateCount,
                  unexcused_absence: unexcusedAbsence,
                  rubric_id: matchedRubric?.id,
                  presence_score: score,
                  filled_by_nip: currentUser.nip,
                  filled_at: new Date().toISOString(),
                }
              : p
          ),
        };
      }
      return {
        ...prev,
        store_presence_entries: [
          ...prev.store_presence_entries,
          {
            id: newUuid(),
            scheduled_assessment_id: presenceModalSchedule.id,
            store_id: targetStoreId || currentUser.store_id,
            target_employee_nip: presenceTargetNip,
            late_count: lateCount,
            unexcused_absence: unexcusedAbsence,
            rubric_id: matchedRubric?.id,
            presence_score: score,
            filled_by_nip: currentUser.nip,
            filled_at: new Date().toISOString(),
          },
        ],
      };
    });

    showToast(
      existingEntry ? 'Nilai Presensi Diperbarui' : 'Nilai Presensi Disimpan',
      matchedRubric && matchedScale === '1-4'
        ? `Skor rubrik ${matchedRubric.score} (Skala 1–4 → ${score}/100) tersimpan. Dapat diubah hingga ${presenceModalSchedule.end_date}.`
        : `Skor presensi (${score}/100) tersimpan. Dapat diubah hingga ${presenceModalSchedule.end_date}.`
    );
  };

  const handleSavePresencePicReassign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPresencePicSchedule) return;
    const storeIds = getPresenceStoreIdsForSchedule(db, editPresencePicSchedule);
    const nextMap: Record<string, string> = {};
    for (const stId of storeIds) {
      const chosen =
        editPresencePicMap[stId] ||
        resolveStorePresenceCandidates(db, stId).recommendedNip ||
        '';
      if (chosen) nextMap[stId] = chosen;
    }
    mutateDb((prev) => ({
      ...prev,
      scheduled_assessments: prev.scheduled_assessments.map((s) =>
        s.id === editPresencePicSchedule.id
          ? {
              ...s,
              presence_assessor_by_store: nextMap,
              presence_scoring_mode: editPresenceScoringMode,
            }
          : s
      ),
    }));
    setEditPresencePicSchedule(null);
    showToast(
      'Pengaturan Presensi Diperbarui',
      'Pengisi nilai presensi dan cara hitung nilai presensi berhasil disimpan.'
    );
  };

  const addDaysToIsoDate = (isoDate: string, days: number): string => {
    const parts = isoDate.split('-').map(Number);
    const dt =
      parts.length === 3 && parts.every((n) => !Number.isNaN(n))
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date();
    dt.setDate(dt.getDate() + days);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const handleSaveScheduleDates = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDateSchedule) return;
    if (!editStartDate || !editEndDate) {
      showToast(
        'Tanggal Belum Lengkap',
        'Tanggal mulai dan tanggal berakhir wajib diisi.',
        'error'
      );
      return;
    }
    if (editEndDate < editStartDate) {
      showToast(
        'Rentang Tanggal Tidak Valid',
        'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.',
        'error'
      );
      return;
    }
    const target = editDateSchedule;
    mutateDb((prev) => ({
      ...prev,
      scheduled_assessments: prev.scheduled_assessments.map((s) =>
        s.id === target.id
          ? { ...s, start_date: editStartDate, end_date: editEndDate }
          : s
      ),
    }));
    setEditDateSchedule(null);
    showToast(
      'Tanggal Jadwal Diperbarui',
      target.include_presence
        ? `Periode ${target.period_label} diubah menjadi ${editStartDate} s.d. ${editEndDate}. Pengisian nilai presensi mengikuti batas terbaru ini.`
        : `Periode ${target.period_label} diubah menjadi ${editStartDate} s.d. ${editEndDate}.`
    );
  };

  const myPresenceTasks = useMemo<PresenceTaskCardData[]>(() => {
    if (!currentUser) return [];
    return getPresenceTasksForUser(db, currentUser.nip);
  }, [db, currentUser]);

  // Submit Questionnaire Answers
  const handleOpenAssignment = (asg: AssessmentAssignment) => {
    const initialMap: Record<
      string,
      {
        optionId?: string;
        customOptionId?: string;
        selectedOptionLabel?: string;
        essayText?: string;
        manualScore?: number;
        essaySubAnswers?: Record<
          string,
          { text: string; manualScore?: number; graderNote?: string }
        >;
      }
    > = {};
    for (const ans of asg.answers) {
      const subMap: Record<
        string,
        { text: string; manualScore?: number; graderNote?: string }
      > = {};
      if (Array.isArray(ans.essay_sub_answers)) {
        for (const sa of ans.essay_sub_answers) {
          subMap[sa.sub_question_id] = {
            text: sa.text || '',
            manualScore:
              typeof sa.numeric_score === 'number' && !Number.isNaN(sa.numeric_score)
                ? sa.numeric_score
                : undefined,
            graderNote: sa.grader_note,
          };
        }
      }
      initialMap[ans.question_id] = {
        optionId: ans.selected_option_id,
        customOptionId: ans.custom_option_id,
        selectedOptionLabel: ans.selected_option_label,
        essayText: ans.essay_text,
        manualScore: ans.numeric_score,
        essaySubAnswers: subMap,
      };
    }
    setBaseAnswersMap(initialMap);
    setConfirmResetDraft(false);
    skipNextAutoSaveRef.current = true;
    if (asg.status === 'completed') {
      clearAssignmentDraft(asg.id);
      setDraftRestoredAt(null);
      setDraftSavedAt(null);
      setAnswersMap(initialMap);
      setDraftVersion((v) => v + 1);
    } else {
      const savedDraft = readAssignmentDraft(asg.id, currentUser?.nip);
      if (savedDraft) {
        setAnswersMap({ ...initialMap, ...savedDraft.answers });
        setDraftRestoredAt(savedDraft.savedAt);
        setDraftSavedAt(savedDraft.savedAt);
      } else {
        setAnswersMap(initialMap);
        setDraftRestoredAt(null);
        setDraftSavedAt(null);
      }
    }
    setActiveAssignment(asg);
  };

  // Auto-save draft answers to device cache (localStorage) when filling an incomplete assignment
  useEffect(() => {
    if (!activeAssignment || activeAssignment.status === 'completed') return;
    if (!currentUser?.nip) return;
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      const saved = writeAssignmentDraft(
        activeAssignment.id,
        currentUser.nip,
        answersMap
      );
      setDraftSavedAt(saved ? saved.savedAt : null);
      setDraftVersion((v) => v + 1);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [answersMap, activeAssignment, currentUser?.nip]);

  const activeDraftIds = useMemo(() => {
    return listActiveDraftIds(db.assessment_assignments, currentUser?.nip);
  }, [db.assessment_assignments, currentUser?.nip, draftVersion]);

  const handleCloseFillModal = () => {
    if (activeAssignment && activeAssignment.status !== 'completed' && currentUser?.nip) {
      writeAssignmentDraft(activeAssignment.id, currentUser.nip, answersMap);
      setDraftVersion((v) => v + 1);
    }
    setConfirmResetDraft(false);
    setActiveAssignment(null);
  };

  const handleResetLocalDraft = () => {
    if (!activeAssignment) return;
    clearAssignmentDraft(activeAssignment.id);
    skipNextAutoSaveRef.current = true;
    setAnswersMap(baseAnswersMap);
    setDraftRestoredAt(null);
    setDraftSavedAt(null);
    setConfirmResetDraft(false);
    setDraftVersion((v) => v + 1);
    showToast('Draf Dihapus', 'Form dikembalikan ke kondisi awal.', 'info');
  };

  useEffect(() => {
    if (!pendingNavTarget) return;
    if (isTasksMode && pendingNavTarget.menu === 'my-assessments') {
      if (pendingNavTarget.searchQuery) {
        schedulesTable.setSearch(pendingNavTarget.searchQuery);
      }
      if (pendingNavTarget.entityId) {
        const asg = db.assessment_assignments.find(
          (a) =>
            a.id === pendingNavTarget.entityId &&
            a.assessor_nip === currentUser?.nip
        );
        if (asg) {
          handleOpenAssignment(asg);
        }
      }
      clearPendingNavTarget(pendingNavTarget.nonce);
      return;
    }
    if (!isTasksMode && pendingNavTarget.menu === 'scheduled-assessments') {
      setSubTab('schedules');
      if (pendingNavTarget.searchQuery) {
        schedulesTable.setSearch(pendingNavTarget.searchQuery);
      }
      if (pendingNavTarget.entityId) {
        const exists = db.scheduled_assessments.some(
          (s) => s.id === pendingNavTarget.entityId
        );
        if (exists) {
          setMatrixScheduleId(pendingNavTarget.entityId);
        }
      }
      clearPendingNavTarget(pendingNavTarget.nonce);
    }
  }, [
    pendingNavTarget,
    clearPendingNavTarget,
    isTasksMode,
    currentUser?.nip,
    db.assessment_assignments,
    db.scheduled_assessments,
  ]);

  const handleSubmitAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;

    const finalAnswers: AssessmentQuestionAnswer[] = [];
    for (const qId of activeAssignment.assigned_question_ids) {
      const q = db.questions.find((item) => item.id === qId);
      const entry = answersMap[qId];
      if (!q) continue;

      if (q.type === 'Essay') {
        if (isCaseStudyEssay(q)) {
          const subQuestions = q.essay_sub_questions || [];
          const subMap = entry?.essaySubAnswers || {};
          const builtSubAnswers: EssaySubAnswer[] = [];
          for (let sIdx = 0; sIdx < subQuestions.length; sIdx++) {
            const sq = subQuestions[sIdx];
            const rawSub = subMap[sq.id];
            const text = (rawSub?.text || '').trim();
            if (!text) {
              showToast(
                'Jawaban Belum Lengkap',
                `Harap isi jawaban sub-pertanyaan #${sIdx + 1} pada "${stripHtmlToPlainText(q.title)}".`,
                'error'
              );
              return;
            }
            const hasSubScore =
              typeof rawSub?.manualScore === 'number' &&
              !Number.isNaN(rawSub.manualScore);
            builtSubAnswers.push({
              sub_question_id: sq.id,
              text,
              numeric_score: hasSubScore ? rawSub!.manualScore : undefined,
              is_graded: hasSubScore,
              grader_note: rawSub?.graderNote?.trim() || undefined,
            });
          }
          const avgResult = computeCaseStudyAverageScore(
            subQuestions,
            builtSubAnswers
          );
          finalAnswers.push({
            question_id: q.id,
            essay_text: formatCaseStudySummaryText(subQuestions, builtSubAnswers),
            essay_sub_answers: builtSubAnswers,
            numeric_score: avgResult.allGraded ? avgResult.average : undefined,
            is_essay_graded: avgResult.allGraded,
          });
        } else {
          if (!entry?.essayText?.trim()) {
            showToast(
              'Jawaban Belum Lengkap',
              `Harap isi jawaban Essay untuk "${stripHtmlToPlainText(q.title)}".`,
              'error'
            );
            return;
          }
          const hasManual =
            typeof entry.manualScore === 'number' &&
            !Number.isNaN(entry.manualScore);
          finalAnswers.push({
            question_id: q.id,
            essay_text: entry.essayText.trim(),
            numeric_score: hasManual ? entry.manualScore : undefined,
            is_essay_graded: hasManual,
          });
        }
      } else if (q.answer_source === 'custom') {
        if (!entry?.customOptionId) {
          showToast(
            'Jawaban Belum Lengkap',
            `Harap pilih jawaban untuk "${stripHtmlToPlainText(q.title)}".`,
            'error'
          );
          return;
        }
        const customOpt = (q.custom_options || []).find(
          (o) => o.id === entry.customOptionId
        );
        const computedScore =
          q.custom_scoring_mode === 'key'
            ? customOpt?.is_correct
              ? Number(q.custom_correct_score ?? 100)
              : 0
            : Number(customOpt?.score ?? 0);
        finalAnswers.push({
          question_id: q.id,
          custom_option_id: entry.customOptionId,
          selected_option_label: customOpt?.label || entry.selectedOptionLabel || '',
          numeric_score: computedScore,
        });
      } else {
        if (!entry?.optionId) {
          showToast(
            'Jawaban Belum Lengkap',
            `Harap pilih jawaban untuk "${stripHtmlToPlainText(q.title)}".`,
            'error'
          );
          return;
        }
        const opt = db.answer_options.find((o) => o.id === entry.optionId);
        finalAnswers.push({
          question_id: q.id,
          selected_option_id: entry.optionId,
          selected_option_label: opt?.description,
          numeric_score: opt?.score ?? 0,
        });
      }
    }

    const targetEmp = db.employees.find(
      (e) => e.nip === activeAssignment.target_employee_nip
    );

    let followUpNotice = '';
    let followUpTone: 'success' | 'info' = 'success';

    mutateDb((prev) => {
      const updatedAssignments = prev.assessment_assignments.map((a) =>
        a.id === activeAssignment.id
          ? {
              ...a,
              status: 'completed' as const,
              submitted_at: new Date().toISOString(),
              answers: finalAnswers,
              target_position_id_snapshot:
                a.target_position_id_snapshot || targetEmp?.position_id || '',
              target_store_id_snapshot:
                a.target_store_id_snapshot || targetEmp?.store_id || '',
              target_employment_status_snapshot:
                a.target_employment_status_snapshot ||
                targetEmp?.employment_status ||
                '',
            }
          : a
      );

      const stateAfterSubmit = {
        ...prev,
        assessment_assignments: updatedAssignments,
      };
      const completedUpdated = updatedAssignments.find(
        (a) => a.id === activeAssignment.id
      );

      if (completedUpdated) {
        const followUp = buildFollowUpScheduleOnComplete(
          stateAfterSubmit,
          completedUpdated,
          currentUser.nip
        );
        if (followUp.createdSchedule) {
          if (followUp.needsManualAssignment) {
            followUpNotice = `Jadwal lanjutan "${followUp.targetAssessmentName}" dibuat dan menunggu penetapan penilai oleh Admin.`;
            followUpTone = 'info';
          } else {
            followUpNotice = `Jadwal lanjutan "${followUp.targetAssessmentName}" otomatis dikirim ke ${followUp.assignedNames.join(', ')}.`;
          }
          return {
            ...stateAfterSubmit,
            scheduled_assessments: [
              followUp.createdSchedule,
              ...stateAfterSubmit.scheduled_assessments,
            ],
            assessment_assignments: [
              ...followUp.createdAssignments,
              ...stateAfterSubmit.assessment_assignments,
            ],
          };
        }
      }

      return stateAfterSubmit;
    });

    clearAssignmentDraft(activeAssignment.id);
    setDraftRestoredAt(null);
    setDraftSavedAt(null);
    setConfirmResetDraft(false);
    setDraftVersion((v) => v + 1);
    setActiveAssignment(null);
    if (followUpNotice) {
      showToast('Penilaian Dikirim', followUpNotice, followUpTone);
    } else {
      showToast('Penilaian Dikirim', 'Terima kasih, hasil evaluasi Anda telah tersimpan.');
    }
  };

  // Swap Assessor (Ganti Penilai) permission & handler
  const getSwapEligibility = (
    asg: AssessmentAssignment,
    allScheduleAsgs: AssessmentAssignment[]
  ): { allowed: boolean; reason?: string } => {
    if (currentUser.role === 'User') {
      return { allowed: false };
    }
    const sch = db.scheduled_assessments.find(
      (s) => s.id === asg.scheduled_assessment_id
    );
    if (
      sch?.scheduling_mode === 'Self Asesment' ||
      asg.assessor_nip === asg.target_employee_nip
    ) {
      return {
        allowed: false,
        reason: 'Mode Self Asesment dikerjakan langsung oleh peserta yang bersangkutan.',
      };
    }
    const targetEmp = db.employees.find((e) => e.nip === asg.target_employee_nip);
    const storeId = targetEmp?.store_id || asg.target_store_id_snapshot || '';
    if (visibleStoreIds && storeId && !visibleStoreIds.includes(storeId)) {
      return { allowed: false, reason: 'Di luar cakupan toko Handling Anda.' };
    }
    const isScheduleDone =
      allScheduleAsgs.length > 0 &&
      allScheduleAsgs.every((a) => a.status === 'completed');

    if (currentUser.role === 'SuperAdmin') {
      if (isScheduleDone) {
        return {
          allowed: false,
          reason: 'Seluruh penugasan pada jadwal ini sudah selesai.',
        };
      }
      return { allowed: true };
    }

    if (asg.status !== 'pending') {
      return {
        allowed: false,
        reason:
          'Admin / SuperUser hanya dapat mengganti penilai yang berstatus Belum Menilai (Pending).',
      };
    }
    return { allowed: true };
  };

  const openSwapModal = (asg: AssessmentAssignment) => {
    setSwapAssignmentId(asg.id);
    setSwapNewAssessorNip('');
    setSwapSearch('');
  };

  const handleConfirmSwapAssessor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapAssignmentId || !swapNewAssessorNip) return;

    const targetAsg = db.assessment_assignments.find((a) => a.id === swapAssignmentId);
    if (!targetAsg) return;
    const schedule = db.scheduled_assessments.find(
      (s) => s.id === targetAsg.scheduled_assessment_id
    );
    const asm = db.assessments.find((a) => a.id === targetAsg.assessment_id);
    const allScheduleAsgs = db.assessment_assignments.filter(
      (a) => a.scheduled_assessment_id === targetAsg.scheduled_assessment_id
    );
    const eligibility = getSwapEligibility(targetAsg, allScheduleAsgs);
    if (!eligibility.allowed) {
      showToast(
        'Tidak Diizinkan',
        eligibility.reason || 'Anda tidak memiliki hak mengganti penilai ini.',
        'error'
      );
      return;
    }

    const oldAssessor = db.employees.find((em) => em.nip === targetAsg.assessor_nip);
    const newAssessor = db.employees.find((em) => em.nip === swapNewAssessorNip);
    const targetEmp = db.employees.find(
      (em) => em.nip === targetAsg.target_employee_nip
    );
    if (!newAssessor || !isEmployeeCanAssess(newAssessor)) {
      showToast(
        'Validasi',
        'Penilai pengganti harus karyawan aktif dengan izin Bisa Menilai aktif.',
        'error'
      );
      return;
    }
    if (newAssessor.nip === targetAsg.target_employee_nip) {
      showToast(
        'Validasi',
        'Karyawan tidak dapat menjadi penilai bagi dirinya sendiri.',
        'error'
      );
      return;
    }
    const isDuplicateAssessor = allScheduleAsgs.some(
      (a) =>
        a.id !== targetAsg.id &&
        a.target_employee_nip === targetAsg.target_employee_nip &&
        a.assessor_nip === newAssessor.nip
    );
    if (isDuplicateAssessor) {
      showToast(
        'Penilai Duplikat',
        `${newAssessor.name} sudah terdaftar sebagai penilai lain untuk karyawan ini pada jadwal tersebut.`,
        'warning'
      );
      return;
    }

    const wasCompleted = targetAsg.status === 'completed';

    mutateDb(
      (prev) => {
        const assessorSnapshot = schedule?.use_quarterly_role_resolution
          ? resolveEmployeeQuarterlyRoles(
              newAssessor,
              prev.employee_role_tracks,
              schedule.track_record_year || schedule.year,
              ((schedule.track_record_quarter || schedule.quarter || 1) as
                | 1
                | 2
                | 3
                | 4)
            )
          : null;

        return {
          ...prev,
          assessment_assignments: prev.assessment_assignments.map((a) =>
            a.id === targetAsg.id
              ? {
                  ...a,
                  assessor_nip: newAssessor.nip,
                  status: 'pending',
                  submitted_at: undefined,
                  answers: [],
                  target_position_id_snapshot:
                    a.target_position_id_snapshot || targetEmp?.position_id || '',
                  target_store_id_snapshot:
                    a.target_store_id_snapshot || targetEmp?.store_id || '',
                  target_employment_status_snapshot:
                    a.target_employment_status_snapshot ||
                    targetEmp?.employment_status ||
                    '',
                  assessor_position_id_snapshot:
                    assessorSnapshot?.assessorPositionId || newAssessor.position_id,
                  assessor_employment_status_snapshot:
                    assessorSnapshot?.assessorStatus ||
                    newAssessor.employment_status,
                  assessor_source_category:
                    assessorSnapshot?.assessorSourceCategory || 'Utama',
                }
              : a
          ),
        scheduled_assessments: prev.scheduled_assessments.map((s) => {
          if (s.id !== targetAsg.scheduled_assessment_id || !s.assessor_nips) {
            return s;
          }
          return {
            ...s,
            assessor_nips: s.assessor_nips.map((nip) =>
              nip === targetAsg.assessor_nip ? newAssessor.nip : nip
            ),
          };
        }),
        };
      },
      {
        module_name: 'Penilaian Terjadwal',
        action_type: 'GANTI_PENILAI',
        summary: `Mengganti penilai untuk ${targetEmp?.name || targetAsg.target_employee_nip} (${asm?.name || ''} · ${schedule?.period_label || ''}${schedule?.stage_label ? ` · ${schedule.stage_label}` : ''}): ${oldAssessor?.name || targetAsg.assessor_nip} -> ${newAssessor.name}`,
        before_data: {
          assessor_nip: targetAsg.assessor_nip,
          assessor_name: oldAssessor?.name || targetAsg.assessor_nip,
          status: targetAsg.status,
        },
        after_data: {
          assessor_nip: newAssessor.nip,
          assessor_name: newAssessor.name,
          status: 'pending',
          reset_completed_answers: wasCompleted,
        },
        target_ref: targetAsg.id,
        store_id: targetEmp?.store_id || targetAsg.target_store_id_snapshot,
        area_id: targetEmp?.area_id,
      }
    );

    setSwapAssignmentId(null);
    showToast(
      'Penilai Diganti',
      `${oldAssessor?.name || targetAsg.assessor_nip} digantikan oleh ${newAssessor.name}.${
        wasCompleted ? ' Jawaban penilai sebelumnya di-reset agar penilai baru dapat mengisi ulang.' : ''
      }`
    );
  };

  // Save Refresh Monthly Monitoring (First-Fill Lock per month)
  const handleSaveRefreshLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!refreshProgramId) return;
    const prog = db.employee_refresh_programs.find((p) => p.id === refreshProgramId);
    if (!prog) return;

    const existingMonthLog = prog.logs.find(
      (l) => l.month_number === monitoringMonth
    );
    if (existingMonthLog) {
      showToast(
        'Bulan Sudah Terisi (First-Fill Lock)',
        `Monitoring Bulan ke-${monitoringMonth} telah diisi oleh NIP ${existingMonthLog.filled_by_nip}.`,
        'warning'
      );
      return;
    }

    const newConsecutive =
      monthlyResult === 'Tercapai / On Track' ? prog.consecutive_pass_count + 1 : 0;
    const ga = db.group_assessments.find((g) => g.id === prog.group_assessment_id);
    const recoveryTarget = ga?.recovery_consecutive_periods ?? 2;
    const isRecovered = newConsecutive >= recoveryTarget;

    mutateDb((prev) => ({
      ...prev,
      employee_refresh_programs: prev.employee_refresh_programs.map((p) =>
        p.id === refreshProgramId
          ? {
              ...p,
              consecutive_pass_count: newConsecutive,
              status: isRecovered ? 'Pulih Permanen' : p.status,
              logs: [
                ...p.logs,
                {
                  id: newUuid(),
                  refresh_program_id: prog.id,
                  month_number: monitoringMonth,
                  actual_achievement: actualAchievement.trim(),
                  monitoring_notes: monitoringNotes.trim(),
                  monthly_result: monthlyResult,
                  filled_by_nip: currentUser.nip,
                  filled_at: new Date().toISOString(),
                },
              ],
            }
          : p
      ),
    }));

    setRefreshProgramId(null);
    setActualAchievement('');
    setMonitoringNotes('');
    showToast(
      isRecovered ? 'Status Refresh Pulih Permanen!' : 'Log Monitoring Tersimpan',
      isRecovered
        ? 'Karyawan memenuhi target berturut-turut dan status Refresh teranulir permanen.'
        : `Capaian Bulan ke-${monitoringMonth} berhasil dicatat.`
    );
  };

  return (
    <div className="space-y-6">
      {isTasksMode ? (
        <PageHeader
          title="Penilaian"
          subtitle="Daftar tugas kuesioner penilaian yang harus Anda kerjakan serta riwayat pengisian Anda."
        />
      ) : (
        <>
          <PageHeader
            title="Penilaian Terjadwal"
            subtitle="Kelola jadwal evaluasi, isi presensi toko, serta pantau progres bulanan program Refresh."
            actions={
              <>
                {currentUser.role !== 'User' && (
                  <button
                    type="button"
                    onClick={() => exportSchedulesToExcel(scopedSchedules, db)}
                    aria-label="Export Excel"
                    title="Export Excel"
                    className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sm:px-3.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="hidden sm:inline">Export Excel</span>
                  </button>
                )}
                {canCreateSchedule && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    aria-label="Buat Penilaian Terjadwal"
                    title="Buat Penilaian Terjadwal"
                    className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-2 rounded-lg bg-orange-600 sm:px-4 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                  >
                    <CalendarPlus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    <span className="hidden sm:inline">Buat Penilaian Terjadwal</span>
                  </button>
                )}
              </>
            }
          />

          {/* Sub-Tabs */}
          <div className="flex flex-wrap md:flex-nowrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 w-full">
            {currentUser.role !== 'User' && (
              <button
                type="button"
                onClick={() => setSubTab('schedules')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveSubTab === 'schedules'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Daftar Jadwal Penilaian
              </button>
            )}
            {showAdhocQueueTab && (
              <button
                type="button"
                onClick={() => setSubTab('adhoc-queue')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  effectiveSubTab === 'adhoc-queue'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Antrean Ad-Hoc
                {adhocQueueItems.length > 0 ? ` (${adhocQueueItems.length})` : ''}
              </button>
            )}
            {showRefreshMonitoringTab && (
              <button
                type="button"
                onClick={() => setSubTab('refresh-monitoring')}
                className={`flex-auto text-center rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  effectiveSubTab === 'refresh-monitoring'
                    ? 'bg-orange-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Monitoring Refresh Bulanan
              </button>
            )}
          </div>
        </>
      )}

      {/* SUB-TAB 1: DAFTAR JADWAL */}
      {!isTasksMode && effectiveSubTab === 'schedules' && currentUser.role !== 'User' && (
        <Card className="overflow-hidden">
          {scopedSchedules.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ClipboardCheck className="h-6 w-6" />}
                title="Belum Ada Jadwal Penilaian"
                description="Mulai jadwalkan evaluasi HOD dengan menekan tombol Buat Penilaian Terjadwal."
                actionLabel={canCreateSchedule ? 'Buat Jadwal Pertama' : undefined}
                onAction={canCreateSchedule ? openCreateModal : undefined}
              />
            </div>
          ) : (
            <>
              <TableToolbar
                search={schedulesTable.search}
                onSearchChange={schedulesTable.setSearch}
                searchPlaceholder="Cari instrumen, periode, toko, karyawan..."
                filterFields={scheduleFilterFields}
                appliedFilters={schedulesTable.appliedFilters}
                onApplyFilters={schedulesTable.setAppliedFilters}
                onResetFilters={schedulesTable.resetFilters}
              />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                    <tr>
                      <SortableTh
                        label="Instrumen & Periode"
                        sortKey="instrument"
                        sort={scheduleSort.sort}
                        onToggle={scheduleSort.toggleSort}
                        className="min-w-[230px] px-4 py-3"
                      />
                      <SortableTh
                        label="Mode Penjadwalan"
                        sortKey="mode"
                        sort={scheduleSort.sort}
                        onToggle={scheduleSort.toggleSort}
                        className="min-w-[130px] px-4 py-3"
                      />
                      <SortableTh
                        label="Target & Toko"
                        sortKey="target"
                        sort={scheduleSort.sort}
                        onToggle={scheduleSort.toggleSort}
                        className="min-w-[240px] px-4 py-3"
                      />
                      <SortableTh
                        label="Rentang Tanggal"
                        sortKey="date"
                        sort={scheduleSort.sort}
                        onToggle={scheduleSort.toggleSort}
                        className="min-w-[165px] px-4 py-3"
                      />
                      <SortableTh
                        label="Progres Tugas"
                        sortKey="progress"
                        sort={scheduleSort.sort}
                        onToggle={scheduleSort.toggleSort}
                        align="right"
                        className="min-w-[110px] px-4 py-3"
                      />
                      <SortableTh
                        label="Presensi"
                        sortKey="presence"
                        sort={scheduleSort.sort}
                        onToggle={scheduleSort.toggleSort}
                        align="right"
                        className="min-w-[95px] px-4 py-3"
                      />
                      <th className="min-w-[72px] w-20 px-4 py-3 font-semibold text-right whitespace-nowrap">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {schedulesTable.totalItems === 0 ? (
                      <EmptyTableRow colSpan={7} onReset={schedulesTable.resetAll} />
                    ) : (
                      schedulesTable.paginatedItems.map((sch) => {
                        const asm = db.assessments.find((a) => a.id === sch.assessment_id);
                        const store = db.stores.find(
                          (s) => s.id === (sch.target_store_id || sch.mass_assessor_store_id)
                        );
                        const targetEmp = sch.target_employee_nip
                          ? db.employees.find((e) => e.nip === sch.target_employee_nip)
                          : null;
                        const tasks = db.assessment_assignments.filter(
                          (a) => a.scheduled_assessment_id === sch.id
                        );
                        const done = tasks.filter((t) => t.status === 'completed').length;

                        const openMatrix = () => {
                          setMatrixScheduleId(sch.id);
                          setMatrixStoreFilter('ALL');
                          setMatrixStatusFilter('ALL');
                          setMatrixSearch('');
                          setSelectedMatrixAssignment(null);
                        };

                        return (
                          <tr
                            key={sch.id}
                            onClick={openMatrix}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/80 cursor-pointer transition-colors"
                          >
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                {asm?.name || sch.assessment_id}
                                {sch.stage_label ? (
                                  <span className="ml-1.5 font-mono text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                                    · {sch.stage_label}
                                  </span>
                                ) : null}
                                {sch.tracking_month_number ? (
                                  <span className="ml-1.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                                    · Bulan ke-{sch.tracking_month_number}
                                  </span>
                                ) : null}
                                {sch.parent_scheduled_assessment_id ||
                                sch.follow_up_assessment_id_override ||
                                asm?.follow_up_assessment_id ? (
                                  <span className="ml-1.5 font-mono text-[11px] font-semibold text-orange-700 dark:text-orange-400">
                                    · Tahap {sch.follow_up_step ?? 1}
                                    {sch.follow_up_label ? ` (${sch.follow_up_label})` : ''}
                                  </span>
                                ) : null}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Periode {sch.period_label}
                                {sch.use_quarterly_role_resolution
                                  ? ` · Track Record TW${sch.track_record_quarter || sch.quarter} (${getQuarterMonthsSummary(((sch.track_record_quarter || sch.quarter || 1) as 1 | 2 | 3 | 4))} ${sch.track_record_year || sch.year})`
                                  : ''}
                                {' · '}
                                {sch.detail || 'Tanpa catatan'}
                              </p>
                              {sch.parent_scheduled_assessment_id &&
                                tasks.length === 0 && (
                                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                                      Perlu Penetapan Penilai
                                    </span>
                                    {currentUser.role !== 'User' && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setAssignFollowUpScheduleId(sch.id);
                                          setAssignFollowUpNip('');
                                          setAssignFollowUpSearch('');
                                        }}
                                        className="rounded-md bg-orange-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-orange-700 cursor-pointer"
                                      >
                                        Tetapkan Penilai
                                      </button>
                                    )}
                                  </div>
                                )}
                            </td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{sch.scheduling_mode}</td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800 dark:text-slate-200">
                                {targetEmp
                                  ? `${targetEmp.name} (NIP ${targetEmp.nip})`
                                  : sch.scheduling_mode === 'Self Asesment'
                                    ? `${tasks.length} Peserta (${sch.target_employment_status || 'Semua Status'} · ${(() => {
                                        const pos = db.positions.find(
                                          (p) => p.id === sch.target_position_id
                                        );
                                        return pos ? formatPositionLabel(pos) : 'Semua Posisi';
                                      })()})`
                                    : `${sch.target_employment_status || '-'} · ${(() => {
                                        const pos = db.positions.find(
                                          (p) => p.id === sch.target_position_id
                                        );
                                        return pos ? formatPositionLabel(pos) : '-';
                                      })()}`}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {(() => {
                                  const massIds = getScheduleMassStoreIds(sch);
                                  if (
                                    sch.scheduling_mode ===
                                      'Penilai Massal per Penempatan' &&
                                    massIds.length > 1
                                  ) {
                                    const names = massIds
                                      .map((sid) => {
                                        const st = db.stores.find(
                                          (x) => x.id === sid
                                        );
                                        return st ? formatStoreLabel(st) : sid;
                                      })
                                      .join(', ');
                                    const targetLoc = targetEmp
                                      ? formatStoreLabel(
                                          db.stores.find(
                                            (s) =>
                                              s.id ===
                                              (sch.target_store_id ||
                                                targetEmp.store_id)
                                          ),
                                          ''
                                        )
                                      : '';
                                    return (
                                      <span title={`Penilai: ${names}`}>
                                        {targetLoc ? `${targetLoc} · ` : ''}
                                        Penilai: {massIds.length} Lokasi
                                      </span>
                                    );
                                  }
                                  return store
                                    ? formatStoreLabel(store)
                                    : targetEmp
                                      ? formatStoreLabel(
                                          db.stores.find(
                                            (s) => s.id === targetEmp.store_id
                                          ),
                                          '-'
                                        )
                                      : sch.scheduling_mode === 'Self Asesment'
                                        ? 'Multi-Toko / Sesuai Filter'
                                        : '-';
                                })()}
                              </p>
                            </td>
                            <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                              {sch.start_date} s.d. {sch.end_date}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {done}/{tasks.length}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {sch.include_presence ? (() => {
                                const targetEntries = getPresenceTargetEntriesForSchedule(db, sch);
                                const targetSet = new Set(targetEntries.map((t) => t.nip));
                                const filledCount = db.store_presence_entries.filter(
                                  (p) =>
                                    p.scheduled_assessment_id === sch.id &&
                                    targetSet.has(p.target_employee_nip)
                                ).length;
                                const picEntries = Object.entries(
                                  sch.presence_assessor_by_store || {}
                                ).filter(([, nip]) => Boolean(nip));
                                const picLabel =
                                  picEntries.length === 1
                                    ? db.employees.find((e) => e.nip === picEntries[0][1])?.name ||
                                      picEntries[0][1]
                                    : picEntries.length > 1
                                      ? `${picEntries.length} PIC Lokasi`
                                      : 'SuperUser (Default)';
                                const modeLabel =
                                  sch.presence_scoring_mode === 'equal_question'
                                    ? 'Setara 1 soal'
                                    : '80/20%';
                                return (
                                  <div className="space-y-0.5">
                                    <span className="block text-[11px] font-semibold text-orange-700 dark:text-orange-400 tabular-nums">
                                      {filledCount}/{targetEntries.length} terisi · {modeLabel}
                                    </span>
                                    <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[160px] ml-auto">
                                      {picLabel}
                                    </span>
                                  </div>
                                );
                              })() : (
                                <span className="text-[11px] text-slate-400 dark:text-slate-500">Tidak aktif</span>
                              )}
                            </td>
                            <td
                              className="px-4 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center justify-end">
                                <RowActionMenu
                                  ariaLabel={`Aksi untuk ${asm?.name || sch.assessment_id}`}
                                  items={[
                                    {
                                      key: 'matrix',
                                      label: 'Rekap Penilai',
                                      icon: <Users className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                      onClick: openMatrix,
                                    },
                                    {
                                      key: 'edit-dates',
                                      label: 'Ubah / Perpanjang Tanggal',
                                      icon: <CalendarClock className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                      hidden:
                                        currentUser.role !== 'SuperAdmin' &&
                                        currentUser.role !== 'Admin',
                                      onClick: () => {
                                        setEditStartDate(sch.start_date || '');
                                        setEditEndDate(sch.end_date || '');
                                        setEditDateSchedule(sch);
                                      },
                                    },
                                    {
                                      key: 'presence',
                                      label: 'Input / Ubah Presensi',
                                      icon: <ClipboardCheck className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                      hidden:
                                        !sch.include_presence ||
                                        !(
                                          currentUser.role === 'SuperAdmin' ||
                                          currentUser.role === 'Admin' ||
                                          getPresenceStoreIdsForSchedule(db, sch).some((stId) =>
                                            canUserFillPresenceForStore(currentUser, sch, stId)
                                          )
                                        ),
                                      onClick: () => {
                                        const targets = getPresenceTargetEntriesForSchedule(db, sch);
                                        const hasPicMap = Boolean(
                                          sch.presence_assessor_by_store &&
                                            Object.keys(sch.presence_assessor_by_store).length > 0
                                        );
                                        const allowedTargets = hasPicMap &&
                                          currentUser.role !== 'SuperAdmin' &&
                                          currentUser.role !== 'Admin'
                                          ? targets.filter((t) =>
                                              canUserFillPresenceForStore(currentUser, sch, t.storeId)
                                            )
                                          : targets;
                                        const firstTarget = allowedTargets[0]?.nip || '';
                                        setPresenceModalSchedule(sch);
                                        handleSelectPresenceTarget(sch, firstTarget);
                                      },
                                    },
                                    {
                                      key: 'presence-pic',
                                      label: 'Pengaturan Presensi & PIC',
                                      icon: <RefreshCw className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />,
                                      hidden:
                                        !sch.include_presence ||
                                        (currentUser.role !== 'SuperAdmin' &&
                                          currentUser.role !== 'Admin'),
                                      onClick: () => {
                                        setEditPresencePicMap({
                                          ...(sch.presence_assessor_by_store || {}),
                                        });
                                        setEditPresenceScoringMode(
                                          sch.presence_scoring_mode === 'equal_question'
                                            ? 'equal_question'
                                            : 'weighted_80_20'
                                        );
                                        setEditPresencePicSchedule(sch);
                                      },
                                    },
                                    {
                                      key: 'delete',
                                      label: 'Hapus Jadwal',
                                      icon: <Trash2 className="h-3.5 w-3.5" />,
                                      danger: true,
                                      dividerBefore: true,
                                      hidden: currentUser.role !== 'SuperAdmin',
                                      onClick: () => setDeleteScheduleTarget(sch),
                                    },
                                  ]}
                                />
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
                page={schedulesTable.page}
                pageSize={schedulesTable.pageSize}
                totalItems={schedulesTable.totalItems}
                onPageChange={schedulesTable.setPage}
                onPageSizeChange={schedulesTable.setPageSize}
              />
            </>
          )}
        </Card>
      )}

      {/* TUGAS PENILAIAN SAYA (Menu Penilaian) */}
      {isTasksMode && (
        <div className="space-y-6">
          <PresenceTasksSection
            db={db}
            tasks={myPresenceTasks}
            onOpenPresence={(task) => {
              const firstTarget = task.targetEntries[0]?.nip || '';
              setPresenceModalSchedule(task.schedule);
              handleSelectPresenceTarget(task.schedule, firstTarget);
            }}
          />

          {myAssignments.length === 0 ? (
            myPresenceTasks.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6" />}
                title="Belum Ada Tugas Penilaian"
                description="Anda belum memiliki formulir kuesioner atau tugas presensi yang harus diisi saat ini."
              />
            ) : null
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {myAssignments.map((asg) => {
                const sch = db.scheduled_assessments.find(
                  (s) => s.id === asg.scheduled_assessment_id
                );
                const asm = db.assessments.find((a) => a.id === asg.assessment_id);
                const target = db.employees.find(
                  (e) => e.nip === asg.target_employee_nip
                );
                const targetPos = db.positions.find(
                  (p) => p.id === target?.position_id
                );

                return (
                  <Card key={asg.id} className="p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            {asm?.name} · {sch?.period_label}
                            {sch?.stage_label ? ` · ${sch.stage_label}` : ''}
                            {sch?.tracking_month_number
                              ? ` · Bulan ke-${sch.tracking_month_number}`
                              : ''}
                          </p>
                          <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                            {asg.assessor_nip === asg.target_employee_nip
                              ? `Self Asesment: ${target?.name || asg.target_employee_nip}`
                              : `Menilai: ${target?.name || asg.target_employee_nip}`}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            NIP {target?.nip} · {formatPositionLabel(targetPos)} · Batas {sch?.end_date}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <SemanticStatusText
                            tone={asg.status === 'completed' ? 'success' : 'warning'}
                            label={asg.status === 'completed' ? 'Selesai' : 'Menunggu'}
                          />
                          {asg.status !== 'completed' && activeDraftIds.has(asg.id) && (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Draf tersimpan
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
                        Total butir pertanyaan: {asg.assigned_question_ids.length} soal
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenAssignment(asg)}
                      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        asg.status === 'completed'
                          ? 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          : 'bg-orange-600 text-white hover:bg-orange-700'
                      }`}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {asg.status === 'completed'
                        ? 'Tinjau / Ubah Jawaban'
                        : activeDraftIds.has(asg.id)
                          ? 'Lanjutkan Penilaian'
                          : 'Kerjakan Penilaian'}
                    </button>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: ANTREAN AD-HOC (TRIGGER GRUP ASESMEN) */}
      {!isTasksMode && effectiveSubTab === 'adhoc-queue' && showAdhocQueueTab && (
        <AdhocQueuePanel items={adhocQueueItems} />
      )}

      {/* SUB-TAB 3: MONITORING REFRESH BULANAN */}
      {!isTasksMode && effectiveSubTab === 'refresh-monitoring' && showRefreshMonitoringTab && (
        <div className="space-y-4">
          {scopedRefreshPrograms.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-6 w-6" />}
              title="Tidak Ada Karyawan dalam Program Refresh"
              description="Saat ini tidak terdapat karyawan dalam status pembinaan Refresh di cakupan toko Anda."
            />
          ) : (
            scopedRefreshPrograms.map((prog) => {
              const emp = db.employees.find((e) => e.nip === prog.employee_nip);
              const store = db.stores.find((s) => s.id === prog.store_id);
              const ga = db.group_assessments.find(
                (g) => g.id === prog.group_assessment_id
              );

              return (
                <Card key={prog.id} className="p-5 space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800/70 pb-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>{formatStoreLabel(store)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Mulai {prog.start_period}</span>
                        <span aria-hidden="true">·</span>
                        <span>Durasi {prog.duration_months} Bulan</span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-slate-100">
                        {emp?.name} (NIP {emp?.nip}) — Sanksi {prog.sanction_level}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{ga?.name}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <SemanticStatusText
                        tone={prog.status === 'Pulih Permanen' ? 'success' : 'warning'}
                        label={prog.status}
                      />
                      {(currentUser.role === 'SuperUser' ||
                        currentUser.role === 'SuperAdmin') &&
                        prog.status === 'Aktif' && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextMonth = Math.min(
                                prog.duration_months,
                                prog.logs.length + 1
                              );
                              setMonitoringMonth(nextMonth);
                              setRefreshProgramId(prog.id);
                            }}
                            className="rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer whitespace-nowrap"
                          >
                            Isi Monitoring Bulan ke-{Math.min(prog.duration_months, prog.logs.length + 1)}
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Roadmap & Monthly Logs */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: prog.duration_months }).map((_, idx) => {
                      const mNum = idx + 1;
                      const roadmapItem = ga?.roadmap.find(
                        (r) => r.month_number === mNum
                      );
                      const log = prog.logs.find((l) => l.month_number === mNum);
                      const filler = log
                        ? db.employees.find((e) => e.nip === log.filled_by_nip)
                        : null;

                      return (
                        <div
                          key={mNum}
                          className={`rounded-xl border p-3.5 text-xs ${
                            log
                              ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60'
                              : 'border-dashed border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              Bulan ke-{mNum}
                            </span>
                            {log ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                <Lock className="h-3 w-3 text-orange-600 dark:text-orange-400" />
                                Terkunci ({filler?.name || log.filled_by_nip})
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500">Belum diisi</span>
                            )}
                          </div>
                          {roadmapItem && (
                            <p className="mt-1.5 font-medium text-slate-700 dark:text-slate-300">
                              {roadmapItem.activity_focus}
                            </p>
                          )}
                          {log ? (
                            <div className="mt-2 space-y-1 border-t border-slate-200 dark:border-slate-800 pt-2">
                              <p className="text-slate-600 dark:text-slate-400">{log.actual_achievement}</p>
                              <SemanticStatusText
                                tone={
                                  log.monthly_result === 'Tercapai / On Track'
                                    ? 'success'
                                    : log.monthly_result === 'Perlu Perhatian'
                                      ? 'warning'
                                      : 'danger'
                                }
                                label={log.monthly_result}
                              />
                            </div>
                          ) : (
                            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                              Target: {roadmapItem?.monthly_target || '-'}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Modal: Buat Penilaian Terjadwal (3 Mode Dinamis) */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Buat Penilaian Terjadwal"
        subtitle="Pilih instrumen penilaian; form menyesuaikan otomatis dengan mode penjadwalannya."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateSchedule} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Instrumen Penilaian
              </label>
              <SearchableSelect
                value={selectedAssessmentId}
                onChange={(nextId) => {
                  const nextAsm = availableAssessments.find((a) => a.id === nextId);
                  setSelectedAssessmentId(nextId);
                  setMassTargetConfigs([]);
                  setFollowUpAssessmentIdOverride('');
                  setFollowUpStageLabelOverride('');
                  setFollowUpScopeOverride('');
                  setFollowUpAssessorOverrides({});
                  setStageLabel(nextAsm?.stage_options?.[0] || '');
                  setTrackingMonthNumber(nextAsm?.track_month_sequence ? '1' : '');
                  const nextQuarterly =
                    nextAsm?.scheduling_mode === 'Penilai Random sesuai Komposisi' &&
                    Boolean(nextAsm.use_quarterly_role_resolution);
                  setUseQuarterlyResolution(nextQuarterly);
                  if (nextQuarterly && nextAsm) {
                    const defQ = (nextAsm.quarterly_resolution_quarter ||
                      getCurrentCalendarQuarter()) as 1 | 2 | 3 | 4;
                    const defY =
                      nextAsm.quarterly_resolution_year || new Date().getFullYear();
                    applyTrackRecordPeriod(defQ, defY);
                  }
                  setSelectedAssessorNips([]);
                  const targetFilterFn =
                    nextAsm?.scheduling_mode === 'Self Asesment'
                      ? isEmployeeSelfAssessable
                      : isEmployeeAssessable;
                  const currentTargetEmp = db.employees.find(
                    (em) => em.nip === targetEmployeeNip && targetFilterFn(em)
                  );
                  const resolvedTarget =
                    currentTargetEmp ||
                    db.employees.find(
                      (em) =>
                        targetFilterFn(em) &&
                        em.role === 'User' &&
                        (!visibleStoreIds ||
                          visibleStoreIds.includes(
                            getEmployeeEffectiveAssessmentStoreId(em)
                          ))
                    ) ||
                    db.employees.find(
                      (em) =>
                        targetFilterFn(em) &&
                        (!visibleStoreIds ||
                          visibleStoreIds.includes(
                            getEmployeeEffectiveAssessmentStoreId(em)
                          ))
                    );
                  if (resolvedTarget && resolvedTarget.nip !== targetEmployeeNip) {
                    setTargetEmployeeNip(resolvedTarget.nip);
                  } else if (!resolvedTarget) {
                    setTargetEmployeeNip('');
                  }
                  setTargetRoleContext(
                    detectDefaultTargetContext(resolvedTarget, nextAsm)
                  );
                }}
                searchable
                placeholder="-- Pilih Instrumen Penilaian --"
                searchPlaceholder="Cari instrumen penilaian..."
                ariaLabel="Instrumen Penilaian"
                options={availableAssessments.map((a) => ({
                  value: a.id,
                  label: a.name,
                  sublabel: a.scheduling_mode,
                }))}
              />
            </div>

            {((activeAssessmentObj?.stage_options?.length || 0) > 0 ||
              Boolean(activeAssessmentObj?.track_month_sequence)) && (
              <div
                className={`sm:col-span-2 grid grid-cols-1 gap-3 ${
                  (activeAssessmentObj?.stage_options?.length || 0) > 0 &&
                  Boolean(activeAssessmentObj?.track_month_sequence)
                    ? 'sm:grid-cols-2'
                    : ''
                }`}
              >
                {(activeAssessmentObj?.stage_options?.length || 0) > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Urutan / Tahap Penilaian
                    </label>
                    <SearchableSelect
                      value={stageLabel}
                      onChange={(val) => setStageLabel(val)}
                      searchable
                      placeholder="-- Pilih Tahap --"
                      searchPlaceholder="Cari tahap penilaian..."
                      ariaLabel="Urutan / Tahap Penilaian"
                      options={activeAssessmentObj!.stage_options!.map((stage) => ({
                        value: stage,
                        label: stage,
                      }))}
                    />
                  </div>
                )}

                {Boolean(activeAssessmentObj?.track_month_sequence) && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Bulan ke-n <span className="text-red-600 dark:text-red-400">*</span>
                    </label>
                    <SearchableSelect
                      value={trackingMonthNumber}
                      onChange={(val) => setTrackingMonthNumber(val)}
                      placeholder="-- Pilih Bulan ke-n --"
                      searchPlaceholder="Cari bulan..."
                      ariaLabel="Bulan ke-n"
                      buttonClassName="font-mono tabular-nums"
                      options={Array.from(
                        {
                          length: Math.max(
                            1,
                            Math.min(
                              24,
                              Number(activeAssessmentObj?.max_tracking_months || 3)
                            )
                          ),
                        },
                        (_, idx) => idx + 1
                      ).map((m) => ({
                        value: String(m),
                        label: `Bulan ke-${m}`,
                      }))}
                    />
                  </div>
                )}
              </div>
            )}

            <div
              className={`sm:col-span-2 grid grid-cols-2 gap-2.5 ${
                periodType === 'year'
                  ? 'md:grid-cols-[1.5fr_0.75fr_1fr]'
                  : 'md:grid-cols-[1.25fr_0.7fr_0.95fr_1.1fr]'
              }`}
            >
              <div className={periodType === 'year' ? 'col-span-2 md:col-span-1' : 'min-w-0'}>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Label Periode
                </label>
                <input
                  type="text"
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  placeholder={
                    periodType === 'month'
                      ? `Contoh: ${formatSchedulePeriodLabel({ periodType: 'month', year: yearNum, month: monthNum })}`
                      : periodType === 'semester'
                        ? `Contoh: Semester ${semesterNum} ${yearNum}`
                        : periodType === 'year'
                          ? `Contoh: ${yearNum}`
                          : `Contoh: TW${quarterNum} ${yearNum}`
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                  required
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tahun
                </label>
                <input
                  type="number"
                  min={2000}
                  max={2100}
                  value={yearNum}
                  onChange={(e) => {
                    const nextY = Number(e.target.value);
                    setYearNum(nextY);
                    if (
                      activeAssessmentObj?.scheduling_mode ===
                        'Penilai Random sesuai Komposisi' &&
                      useQuarterlyResolution &&
                      periodType === 'quarter'
                    ) {
                      setTrackRecordYear(nextY);
                    }
                    syncPeriodLabel(
                      periodType,
                      nextY,
                      monthNum,
                      quarterNum,
                      semesterNum
                    );
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono tabular-nums"
                  required
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Jenis Periode
                </label>
                <SearchableSelect
                  value={periodType}
                  onChange={(val) => {
                    const nextType = val as SchedulePeriodType;
                    setPeriodType(nextType);
                    syncPeriodLabel(
                      nextType,
                      yearNum,
                      monthNum,
                      quarterNum,
                      semesterNum
                    );
                  }}
                  searchable={false}
                  minPopoverWidth={0}
                  ariaLabel="Jenis Periode"
                  options={SCHEDULE_PERIOD_TYPE_OPTIONS}
                />
              </div>

              {periodType === 'month' && (
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Bulan
                  </label>
                  <SearchableSelect
                    value={String(monthNum)}
                    onChange={(val) => {
                      const nextM = Number(val);
                      setMonthNum(nextM);
                      syncPeriodLabel(
                        'month',
                        yearNum,
                        nextM,
                        quarterNum,
                        semesterNum
                      );
                    }}
                    searchable={false}
                    minPopoverWidth={0}
                    ariaLabel="Bulan"
                    options={MONTH_OPTIONS_ID}
                  />
                </div>
              )}

              {periodType === 'quarter' && (
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Triwulan
                  </label>
                  <SearchableSelect
                    value={String(quarterNum)}
                    onChange={(val) => {
                      const nextQ = Number(val) as 1 | 2 | 3 | 4;
                      setQuarterNum(nextQ);
                      if (
                        activeAssessmentObj?.scheduling_mode ===
                          'Penilai Random sesuai Komposisi' &&
                        useQuarterlyResolution
                      ) {
                        setTrackRecordQuarter(nextQ);
                      }
                      syncPeriodLabel(
                        'quarter',
                        yearNum,
                        monthNum,
                        nextQ,
                        semesterNum
                      );
                    }}
                    searchable={false}
                    minPopoverWidth={0}
                    ariaLabel="Triwulan"
                    options={QUARTER_OPTIONS_ID}
                  />
                </div>
              )}

              {periodType === 'semester' && (
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Semester
                  </label>
                  <SearchableSelect
                    value={String(semesterNum)}
                    onChange={(val) => {
                      const nextS = Number(val) as 1 | 2;
                      setSemesterNum(nextS);
                      syncPeriodLabel(
                        'semester',
                        yearNum,
                        monthNum,
                        quarterNum,
                        nextS
                      );
                    }}
                    searchable={false}
                    minPopoverWidth={0}
                    ariaLabel="Semester"
                    options={SEMESTER_OPTIONS_ID}
                  />
                </div>
              )}
            </div>
          </div>

          {/* MODE 1: PENILAI SPESIFIK */}
          {activeAssessmentObj?.scheduling_mode === 'Penilai Spesifik' && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Mode: Penilai Spesifik (Kuota Maksimal {activeAssessmentObj.assessor_quota} Penilai)
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Karyawan yang Dinilai
                </label>
                {(() => {
                  const activeTargets = db.employees.filter(
                    (e) =>
                      isEmployeeAssessable(e) &&
                      (!visibleStoreIds ||
                        visibleStoreIds.includes(
                          getEmployeeEffectiveAssessmentStoreId(e)
                        ))
                  );
                  return (
                    <SearchableSelect
                      value={targetEmployeeNip}
                      onChange={(nip) => {
                        setTargetEmployeeNip(nip);
                        const nextEmp = db.employees.find((em) => em.nip === nip);
                        setTargetRoleContext(
                          detectDefaultTargetContext(nextEmp, activeAssessmentObj)
                        );
                      }}
                      searchable
                      placeholder={
                        activeTargets.length === 0
                          ? '-- Tidak ada karyawan yang dapat dinilai --'
                          : '-- Pilih Karyawan --'
                      }
                      searchPlaceholder="Cari nama, panggilan, NIP..."
                      ariaLabel="Karyawan yang Dinilai"
                      disabled={activeTargets.length === 0}
                      options={activeTargets.map((e) => {
                        const ovStore = hasActiveAssessmentStoreOverride(e)
                          ? db.stores.find(
                              (s) => s.id === getEmployeeEffectiveAssessmentStoreId(e)
                            )
                          : undefined;
                        return {
                          value: e.nip,
                          label: e.name,
                          secondaryLabel: e.nickname?.trim()
                            ? `(${e.nickname.trim()})`
                            : undefined,
                          sublabel: ovStore
                            ? `${e.nip} · Penilaian: ${ovStore.code?.trim() || ovStore.name}`
                            : e.nip,
                        };
                      })}
                    />
                  );
                })()}
              </div>
              {renderTargetContextSelector()}
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Pilih Penilai ({selectedAssessorNips.length}/
                  {activeAssessmentObj.assessor_quota})
                </label>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
                  {(() => {
                    const activeAssessors = db.employees.filter(
                      (e) => isEmployeeCanAssess(e) && e.nip !== targetEmployeeNip
                    );
                    if (activeAssessors.length === 0) {
                      return (
                        <p className="col-span-2 text-xs text-slate-400 dark:text-slate-500">
                          Tidak ada penilai aktif (izin Bisa Menilai) yang tersedia.
                        </p>
                      );
                    }
                    return activeAssessors.map((e) => {
                      const checked = selectedAssessorNips.includes(e.nip);
                      return (
                        <label
                          key={e.nip}
                          className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(ev) => {
                              if (ev.target.checked) {
                                if (
                                  selectedAssessorNips.length >=
                                  activeAssessmentObj.assessor_quota
                                ) {
                                  showToast(
                                    'Batas Kuota Tercapai',
                                    `Maksimal ${activeAssessmentObj.assessor_quota} penilai.`,
                                    'warning'
                                  );
                                  return;
                                }
                                setSelectedAssessorNips((prev) => [...prev, e.nip]);
                              } else {
                                setSelectedAssessorNips((prev) =>
                                  prev.filter((n) => n !== e.nip)
                                );
                              }
                            }}
                            className="accent-orange-600"
                          />
                          <span>
                            {e.name}
                            {e.nickname?.trim() ? ` (${e.nickname.trim()})` : ''} ({e.role})
                            {hasActiveAssessmentStoreOverride(e) && (() => {
                              const ovSt = db.stores.find(
                                (s) => s.id === getEmployeeEffectiveAssessmentStoreId(e)
                              );
                              return ovSt ? (
                                <span className="ml-1 text-[11px] font-medium text-orange-700 dark:text-orange-400">
                                  · Penilaian: {ovSt.code?.trim() || ovSt.name}
                                </span>
                              ) : null;
                            })()}
                          </span>
                        </label>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* MODE 2: PENILAI RANDOM SESUAI KOMPOSISI */}
          {activeAssessmentObj?.scheduling_mode ===
            'Penilai Random sesuai Komposisi' && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Mode: Penilai Random sesuai Komposisi
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tipe Karyawan Target
                  </label>
                  <SearchableSelect
                    value={targetStatus}
                    onChange={(val) =>
                      setTargetStatus(val as EmploymentStatus)
                    }
                    searchable
                    placeholder="-- Belum ada Status Karyawan --"
                    searchPlaceholder="Cari tipe karyawan..."
                    ariaLabel="Tipe Karyawan Target"
                    options={Array.from(
                      new Set([
                        ...getEmploymentStatusOptions(db),
                        ...(targetStatus ? [targetStatus] : []),
                      ])
                    ).map((s) => ({
                      value: s,
                      label: s,
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Lokasi Target (Toko)
                  </label>
                  <SearchableSelect
                    value={targetStoreId}
                    onChange={(val) => setTargetStoreId(val)}
                    searchable
                    placeholder="-- Pilih Lokasi Target --"
                    searchPlaceholder="Cari lokasi / toko..."
                    ariaLabel="Lokasi Target (Toko)"
                    options={db.stores
                      .filter(
                        (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
                      )
                      .map((st) => ({
                        value: st.id,
                        label: formatStoreLabel(st),
                      }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jabatan Target
                  </label>
                  <SearchableSelect
                    value={targetPositionId}
                    onChange={(val) => setTargetPositionId(val)}
                    searchable
                    placeholder="-- Pilih Jabatan Target --"
                    searchPlaceholder="Cari jabatan / posisi..."
                    ariaLabel="Jabatan Target"
                    options={db.positions.map((p) => ({
                      value: p.id,
                      label: formatPositionLabel(p),
                    }))}
                  />
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Resolusi Posisi Triwulan (Track Record)
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Menilai = posisi dominan 3 bulan TW termasuk Magang/Refresh/PLT (seri ambil terlama) · Dinilai = posisi utama aktual bulan terakhir TW.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={useQuarterlyResolution}
                    aria-label="Aktifkan Resolusi Posisi Triwulan pada Jadwal"
                    onClick={() => {
                      const nextOn = !useQuarterlyResolution;
                      setUseQuarterlyResolution(nextOn);
                      if (nextOn) {
                        const defQ = (activeAssessmentObj?.quarterly_resolution_quarter ||
                          trackRecordQuarter ||
                          quarterNum) as 1 | 2 | 3 | 4;
                        const defY =
                          activeAssessmentObj?.quarterly_resolution_year ||
                          trackRecordYear ||
                          yearNum;
                        applyTrackRecordPeriod(defQ, defY);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      useQuarterlyResolution ? 'bg-orange-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow transition-transform ${
                        useQuarterlyResolution ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {useQuarterlyResolution && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Rentang Triwulan Track Record
                        </label>
                        <SearchableSelect
                          value={String(trackRecordQuarter)}
                          onChange={(val) =>
                            applyTrackRecordPeriod(
                              Number(val) as 1 | 2 | 3 | 4,
                              trackRecordYear
                            )
                          }
                          searchable={false}
                          compact
                          ariaLabel="Rentang Triwulan Track Record"
                          options={[
                            { value: '1', label: 'TW 1 (Jan – Mar)' },
                            { value: '2', label: 'TW 2 (Apr – Jun)' },
                            { value: '3', label: 'TW 3 (Jul – Sep)' },
                            { value: '4', label: 'TW 4 (Okt – Des)' },
                          ]}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Tahun Track Record
                        </label>
                        <input
                          type="number"
                          min={2020}
                          max={2100}
                          value={trackRecordYear}
                          onChange={(e) =>
                            applyTrackRecordPeriod(
                              trackRecordQuarter,
                              Number(e.target.value)
                            )
                          }
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Histori diambil:{' '}
                      <strong className="font-semibold text-slate-700 dark:text-slate-300">
                        {getQuarterMonthsSummary(trackRecordQuarter)} {trackRecordYear}
                      </strong>
                      {' · '}Posisi dinilai: Akhir{' '}
                      <strong className="font-semibold text-slate-700 dark:text-slate-300">
                        {quarterlyResolutionPreview?.lastMonthLabel ||
                          `${getQuarterMonthsSummary(trackRecordQuarter).split('–')[1]} ${trackRecordYear}`}
                      </strong>
                      {' · '}Pelaporan Dashboard &amp; Grup Asesment:{' '}
                      <strong className="font-semibold text-slate-800 dark:text-slate-200">
                        TW{trackRecordQuarter} {trackRecordYear}
                      </strong>
                    </p>
                  </div>
                )}
              </div>

              {useQuarterlyResolution && quarterlyResolutionPreview && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/70 pb-2">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      Ringkasan Resolusi TW{quarterlyResolutionPreview.quarter}{' '}
                      {quarterlyResolutionPreview.year} (
                      {quarterlyResolutionPreview.monthRangeLabel})
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Target terpilih ({quarterlyResolutionPreview.lastMonthLabel}):{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {quarterlyResolutionPreview.matchedTargets.length} karyawan
                      </strong>
                    </p>
                  </div>

                  {quarterlyResolutionPreview.matchedTargets.length === 0 ? (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      Tidak ada karyawan aktif dengan posisi resmi aktual (
                      {quarterlyResolutionPreview.lastMonthLabel}) yang cocok untuk filter target di atas.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Dinilai sesuai posisi resmi akhir {quarterlyResolutionPreview.lastMonthLabel}:{' '}
                        <span className="text-slate-800 dark:text-slate-200">
                          {quarterlyResolutionPreview.matchedTargets
                            .slice(0, 6)
                            .map((item) =>
                              item.res.hasAssessmentStoreOverride
                                ? `${item.emp.name} (Pengalihan Toko)`
                                : item.emp.name
                            )
                            .join(', ')}
                          {quarterlyResolutionPreview.matchedTargets.length > 6
                            ? ` +${quarterlyResolutionPreview.matchedTargets.length - 6} lainnya`
                            : ''}
                        </span>
                      </p>
                    </div>
                  )}

                  {quarterlyResolutionPreview.shiftedAssessors.length > 0 && (
                    <div className="border-t border-slate-100 dark:border-slate-800/70 pt-2 space-y-1">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                        Penyesuaian Peran Menilai vs Dinilai ({quarterlyResolutionPreview.shiftedAssessors.length}):
                      </p>
                      <div className="max-h-28 overflow-y-auto space-y-1">
                        {quarterlyResolutionPreview.shiftedAssessors.map(({ emp, res }) => {
                          const assessorPos = db.positions.find(
                            (p) => p.id === res.assessorPositionId
                          );
                          const targetPos = db.positions.find(
                            (p) => p.id === res.targetPositionId
                          );
                          const assessorPosCode = formatPositionCode(
                            assessorPos,
                            res.assessorPositionId
                          );
                          const targetPosCode = formatPositionCode(
                            targetPos,
                            res.targetPositionId
                          );
                          return (
                            <p
                              key={emp.nip}
                              className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums"
                            >
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {emp.name}
                              </span>
                              {' · '}
                              <span>
                                Menilai:{' '}
                                <strong className="text-orange-700 dark:text-orange-400">
                                  {assessorPosCode}
                                  {res.assessorSourceCategory !== 'Utama'
                                    ? ` (${res.assessorSourceCategory})`
                                    : ''}
                                </strong>
                              </span>
                              {' · '}
                              <span>
                                Dinilai:{' '}
                                <strong className="text-slate-800 dark:text-slate-200">
                                  {targetPosCode}
                                </strong>
                              </span>
                            </p>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includePresence}
                  onChange={(e) => setIncludePresence(e.target.checked)}
                  className="accent-orange-600 h-4 w-4"
                />
                Sertakan Nilai Presensi (diisi 1 PIC resmi per lokasi)
              </label>
              {includePresence && (
                <div className="space-y-2.5">
                  <PresenceScoringModeSelector
                    value={presenceScoringMode}
                    onChange={setPresenceScoringMode}
                    compact
                  />
                  <PresenceAssessorConfigPanel
                    db={db}
                    storeIds={targetStoreId ? [targetStoreId] : []}
                    valueByStore={presenceAssessorByStore}
                    onChange={setPresenceAssessorByStore}
                    compact
                  />
                </div>
              )}
            </div>
          )}

          {/* MODE 3: PENILAI MASSAL PER PENEMPATAN */}
          {activeAssessmentObj?.scheduling_mode ===
            'Penilai Massal per Penempatan' &&
            (activeAssessmentObj.require_mass_confirmation !== false ? (
              <MassPlacementConfirmationPanel
                db={db}
                assessment={activeAssessmentObj}
                visibleStoreIds={visibleStoreIds}
                configs={massTargetConfigs}
                onChangeConfigs={setMassTargetConfigs}
                detectDefaultTargetContext={detectDefaultTargetContext}
                formatStoreLabel={formatStoreLabel}
              />
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Mode: Penilai Massal per Penempatan (Cepat · 1 Target)
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Karyawan yang Dinilai
                    </label>
                    {(() => {
                      const activeTargets = db.employees.filter(
                        (e) =>
                          isEmployeeAssessable(e) &&
                          (!visibleStoreIds ||
                            visibleStoreIds.includes(
                              getEmployeeEffectiveAssessmentStoreId(e)
                            ))
                      );
                      return (
                        <SearchableSelect
                          value={targetEmployeeNip}
                          onChange={(nip) => {
                            setTargetEmployeeNip(nip);
                            const nextEmp = db.employees.find((em) => em.nip === nip);
                            setTargetRoleContext(
                              detectDefaultTargetContext(nextEmp, activeAssessmentObj)
                            );
                          }}
                          searchable
                          placeholder={
                            activeTargets.length === 0
                              ? '-- Tidak ada karyawan yang dapat dinilai --'
                              : '-- Pilih Karyawan --'
                          }
                          searchPlaceholder="Cari nama, panggilan, NIP..."
                          ariaLabel="Karyawan yang Dinilai"
                          disabled={activeTargets.length === 0}
                          options={activeTargets.map((e) => {
                            const ovStore = hasActiveAssessmentStoreOverride(e)
                              ? db.stores.find(
                                  (s) => s.id === getEmployeeEffectiveAssessmentStoreId(e)
                                )
                              : undefined;
                            return {
                              value: e.nip,
                              label: e.name,
                              secondaryLabel: e.nickname?.trim()
                                ? `(${e.nickname.trim()})`
                                : undefined,
                              sublabel: ovStore
                                ? `${e.nip} · Penilaian: ${ovStore.code?.trim() || ovStore.name}`
                                : e.nip,
                            };
                          })}
                        />
                      );
                    })()}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Lokasi Penilai Massal (Toko)
                    </label>
                    <SearchableSelect
                      value={massAssessorStoreId}
                      onChange={(val) => setMassAssessorStoreId(val)}
                      searchable
                      placeholder="-- Pilih Lokasi Penilai --"
                      searchPlaceholder="Cari lokasi / toko..."
                      ariaLabel="Lokasi Penilai Massal (Toko)"
                      options={db.stores
                        .filter(
                          (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
                        )
                        .map((st) => ({
                          value: st.id,
                          label: formatStoreLabel(st),
                        }))}
                    />
                  </div>
                </div>
                {renderTargetContextSelector()}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {(() => {
                    const massCount = getAssessorsForTarget(
                      db,
                      targetEmployeeNip,
                      massAssessorStoreId ? [massAssessorStoreId] : []
                    ).length;
                    return `${massCount} karyawan aktif berizin Bisa Menilai di toko acuan terpilih (selain karyawan target) akan otomatis ditugaskan sebagai penilai.`;
                  })()}
                </p>
              </div>
            ))}

          {/* MODE 4: SELF ASESMENT */}
          {activeAssessmentObj?.scheduling_mode === 'Self Asesment' && (
            <div className="space-y-3 rounded-xl border border-orange-200 dark:border-orange-800/70 bg-orange-50/40 dark:bg-orange-950/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Mode: Self Asesment (Peserta Menilai Diri Sendiri)
                </p>
                <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelfTargetMode('individual')}
                    className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      selfTargetMode === 'individual'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Per Karyawan
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelfTargetMode('bulk')}
                    className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                      selfTargetMode === 'bulk'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Massal per Filter
                  </button>
                </div>
              </div>

              {selfTargetMode === 'individual' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Peserta Self Asesment
                    </label>
                    {(() => {
                      const activeTargets = db.employees.filter(
                        (e) =>
                          isEmployeeSelfAssessable(e) &&
                          (!visibleStoreIds ||
                            visibleStoreIds.includes(
                              getEmployeeEffectiveAssessmentStoreId(e)
                            ))
                      );
                      return (
                        <SearchableSelect
                          value={targetEmployeeNip}
                          onChange={(nip) => {
                            setTargetEmployeeNip(nip);
                            const nextEmp = db.employees.find((em) => em.nip === nip);
                            setTargetRoleContext(
                              detectDefaultTargetContext(nextEmp, activeAssessmentObj)
                            );
                          }}
                          searchable
                          placeholder={
                            activeTargets.length === 0
                              ? '-- Tidak ada peserta memenuhi izin Dinilai & Menilai --'
                              : '-- Pilih Peserta --'
                          }
                          searchPlaceholder="Cari nama, panggilan, NIP..."
                          ariaLabel="Peserta Self Asesment"
                          disabled={activeTargets.length === 0}
                          options={activeTargets.map((e) => {
                            const ovStore = hasActiveAssessmentStoreOverride(e)
                              ? db.stores.find(
                                  (s) => s.id === getEmployeeEffectiveAssessmentStoreId(e)
                                )
                              : undefined;
                            return {
                              value: e.nip,
                              label: e.name,
                              secondaryLabel: e.nickname?.trim()
                                ? `(${e.nickname.trim()})`
                                : undefined,
                              sublabel: ovStore
                                ? `${e.nip} · Penilaian: ${ovStore.code?.trim() || ovStore.name}`
                                : e.nip,
                            };
                          })}
                        />
                      );
                    })()}
                  </div>
                  {renderTargetContextSelector()}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Filter Toko
                      </label>
                      <SearchableSelect
                        value={selfStoreFilter}
                        onChange={(val) => setSelfStoreFilter(val)}
                        searchable
                        placeholder="Semua Toko"
                        searchPlaceholder="Cari toko / lokasi..."
                        ariaLabel="Filter Toko"
                        options={[
                          { value: 'ALL', label: 'Semua Toko' },
                          ...db.stores
                            .filter(
                              (st) => !visibleStoreIds || visibleStoreIds.includes(st.id)
                            )
                            .map((st) => ({
                              value: st.id,
                              label: formatStoreLabel(st),
                            })),
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Filter Posisi
                      </label>
                      <SearchableSelect
                        value={selfPositionFilter}
                        onChange={(val) => setSelfPositionFilter(val)}
                        searchable
                        placeholder="Semua Posisi"
                        searchPlaceholder="Cari posisi..."
                        ariaLabel="Filter Posisi"
                        options={[
                          { value: 'ALL', label: 'Semua Posisi' },
                          ...db.positions.map((p) => ({
                            value: p.id,
                            label: formatPositionLabel(p),
                          })),
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Filter Status Karyawan
                      </label>
                      <SearchableSelect
                        value={selfStatusFilter}
                        onChange={(val) => setSelfStatusFilter(val)}
                        searchable
                        placeholder="Semua Status"
                        searchPlaceholder="Cari status karyawan..."
                        ariaLabel="Filter Status Karyawan"
                        options={[
                          { value: 'ALL', label: 'Semua Status' },
                          ...getEmploymentStatusOptions(db).map((s) => ({
                            value: s,
                            label: s,
                          })),
                        ]}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] font-medium text-orange-800 dark:text-orange-300">
                    {(() => {
                      const matchedCount = db.employees.filter((em) => {
                        if (!isEmployeeSelfAssessable(em)) return false;
                        const effStoreId = getEmployeeEffectiveAssessmentStoreId(em);
                        if (visibleStoreIds && !visibleStoreIds.includes(effStoreId)) {
                          return false;
                        }
                        if (selfStoreFilter !== 'ALL' && effStoreId !== selfStoreFilter) {
                          return false;
                        }
                        return Boolean(
                          matchEmployeeRolePair(
                            em,
                            selfStatusFilter === 'ALL' ? undefined : selfStatusFilter,
                            selfPositionFilter === 'ALL' ? undefined : selfPositionFilter
                          )
                        );
                      }).length;
                      return `${matchedCount} karyawan aktif (Bisa Dinilai & Bisa Menilai) cocok dengan filter ini dan akan menerima tugas di menu Penilaian.`;
                    })()}
                  </p>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={includePresence}
                  onChange={(e) => setIncludePresence(e.target.checked)}
                  className="accent-orange-600 h-4 w-4"
                />
                Sertakan Nilai Presensi (diisi 1 PIC resmi per lokasi)
              </label>
              {includePresence && (() => {
                const selfStoreIds: string[] = [];
                const seenSt = new Set<string>();
                if (selfTargetMode === 'individual') {
                  const em = db.employees.find((x) => x.nip === targetEmployeeNip);
                  const st = em ? getEmployeeEffectiveAssessmentStoreId(em) : '';
                  if (st) selfStoreIds.push(st);
                } else {
                  for (const em of db.employees) {
                    if (!isEmployeeSelfAssessable(em)) continue;
                    const effStoreId = getEmployeeEffectiveAssessmentStoreId(em);
                    if (visibleStoreIds && !visibleStoreIds.includes(effStoreId)) continue;
                    if (selfStoreFilter !== 'ALL' && effStoreId !== selfStoreFilter) continue;
                    if (
                      matchEmployeeRolePair(
                        em,
                        selfStatusFilter === 'ALL' ? undefined : selfStatusFilter,
                        selfPositionFilter === 'ALL' ? undefined : selfPositionFilter
                      )
                    ) {
                      if (effStoreId && !seenSt.has(effStoreId)) {
                        seenSt.add(effStoreId);
                        selfStoreIds.push(effStoreId);
                      }
                    }
                  }
                }
                return (
                  <div className="space-y-2.5">
                    <PresenceScoringModeSelector
                      value={presenceScoringMode}
                      onChange={setPresenceScoringMode}
                      compact
                    />
                    <PresenceAssessorConfigPanel
                      db={db}
                      storeIds={selfStoreIds}
                      valueByStore={presenceAssessorByStore}
                      onChange={setPresenceAssessorByStore}
                      compact
                    />
                  </div>
                );
              })()}
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Sistem otomatis menetapkan peserta sebagai penilai bagi dirinya sendiri (hasil tetap menunggu Bagikan Hasil sebelum tampil di Dashboard peserta).
              </p>
            </div>
          )}

          {/* Override konfigurasi penilaian lanjutan (jika instrumen memiliki relasi berantai) */}
          {activeAssessmentObj?.follow_up_assessment_id && (() => {
            const previews: FollowUpTargetPreview[] = [];
            const seen = new Set<string>();
            const pushEmp = (emp: Employee | undefined, storeId?: string) => {
              if (!emp || seen.has(emp.nip)) return;
              seen.add(emp.nip);
              previews.push({
                emp,
                storeId:
                  storeId || getEmployeeEffectiveAssessmentStoreId(emp) || '',
              });
            };
            const modeNow = activeAssessmentObj.scheduling_mode;
            if (modeNow === 'Penilai Spesifik') {
              pushEmp(db.employees.find((em) => em.nip === targetEmployeeNip));
            } else if (modeNow === 'Penilai Massal per Penempatan') {
              if (activeAssessmentObj.require_mass_confirmation !== false) {
                for (const cfg of massTargetConfigs) {
                  pushEmp(db.employees.find((em) => em.nip === cfg.nip));
                }
              } else {
                pushEmp(db.employees.find((em) => em.nip === targetEmployeeNip));
              }
            } else if (modeNow === 'Self Asesment') {
              if (selfTargetMode === 'individual') {
                pushEmp(db.employees.find((em) => em.nip === targetEmployeeNip));
              } else {
                for (const em of db.employees) {
                  if (!isEmployeeSelfAssessable(em)) continue;
                  const effStoreId = getEmployeeEffectiveAssessmentStoreId(em);
                  if (visibleStoreIds && !visibleStoreIds.includes(effStoreId)) {
                    continue;
                  }
                  if (selfStoreFilter !== 'ALL' && effStoreId !== selfStoreFilter) {
                    continue;
                  }
                  if (
                    matchEmployeeRolePair(
                      em,
                      selfStatusFilter === 'ALL' ? undefined : selfStatusFilter,
                      selfPositionFilter === 'ALL' ? undefined : selfPositionFilter
                    )
                  ) {
                    pushEmp(em, effStoreId);
                  }
                }
              }
            } else if (modeNow === 'Penilai Random sesuai Komposisi') {
              const cleanStatus = targetStatus.trim().toLowerCase();
              if (useQuarterlyResolution) {
                const resMap = buildQuarterlyResolutionMap(
                  db.employees,
                  db.employee_role_tracks,
                  trackRecordYear,
                  trackRecordQuarter
                );
                for (const em of db.employees) {
                  if (!isEmployeeAssessable(em)) continue;
                  const res = resMap.get(em.nip);
                  if (!res) continue;
                  if (res.targetStoreId !== targetStoreId) continue;
                  if (res.targetPositionId !== targetPositionId) continue;
                  if (cleanStatus && res.targetStatus.toLowerCase() !== cleanStatus) {
                    continue;
                  }
                  pushEmp(em, res.targetStoreId);
                }
              } else {
                for (const em of db.employees) {
                  if (!isEmployeeAssessable(em)) continue;
                  const effStoreId = getEmployeeEffectiveAssessmentStoreId(em);
                  if (effStoreId !== targetStoreId) continue;
                  if (
                    matchEmployeeRolePair(
                      em,
                      targetStatus || undefined,
                      targetPositionId || undefined
                    )
                  ) {
                    pushEmp(em, effStoreId);
                  }
                }
              }
            }

            return (
              <ScheduleFollowUpOverridePanel
                db={db}
                sourceAssessment={activeAssessmentObj}
                targetEmployees={previews}
                assessmentIdOverride={followUpAssessmentIdOverride}
                stageLabelOverride={followUpStageLabelOverride}
                scopeOverride={followUpScopeOverride}
                assessorOverrides={followUpAssessorOverrides}
                onChangeAssessmentIdOverride={setFollowUpAssessmentIdOverride}
                onChangeStageLabelOverride={setFollowUpStageLabelOverride}
                onChangeScopeOverride={setFollowUpScopeOverride}
                onChangeAssessorOverrides={setFollowUpAssessorOverrides}
              />
            );
          })()}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Mulai
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Berakhir
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm font-mono"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Detail / Keterangan Jadwal
            </label>
            <textarea
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              rows={2}
              placeholder="Catatan pelaksanaan jadwal penilaian..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              {activeAssessmentObj?.scheduling_mode ===
                'Penilai Massal per Penempatan' &&
              activeAssessmentObj.require_mass_confirmation !== false
                ? (() => {
                    const totalSch = massTargetConfigs.length;
                    const totalAsg = massTargetConfigs.reduce(
                      (sum, cfg) =>
                        sum +
                        getAssessorsForTarget(db, cfg.nip, cfg.storeIds).length,
                      0
                    );
                    return totalSch > 0
                      ? `Buat ${totalSch} Jadwal · ${totalAsg} Tugas Penilai`
                      : 'Luncurkan Jadwal';
                  })()
                : 'Luncurkan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Input / Ubah Nilai Presensi (Editable during active period) */}
      <Modal
        open={Boolean(presenceModalSchedule)}
        onClose={() => setPresenceModalSchedule(null)}
        title="Pengisian Nilai Presensi Lokasi"
        subtitle={
          presenceModalSchedule
            ? `Periode ${presenceModalSchedule.period_label} · Batas ${presenceModalSchedule.end_date}`
            : ''
        }
        maxWidthClass="max-w-lg"
      >
        {presenceModalSchedule && (
          <form onSubmit={handleSavePresence} className="space-y-4">
            {(() => {
              const allTargetEntries = getPresenceTargetEntriesForSchedule(
                db,
                presenceModalSchedule
              );
              const hasPicMap = Boolean(
                presenceModalSchedule.presence_assessor_by_store &&
                  Object.keys(presenceModalSchedule.presence_assessor_by_store)
                    .length > 0
              );
              const scopedTargetEntries =
                hasPicMap &&
                currentUser.role !== 'SuperAdmin' &&
                currentUser.role !== 'Admin'
                  ? allTargetEntries.filter((t) =>
                      canUserFillPresenceForStore(
                        currentUser,
                        presenceModalSchedule,
                        t.storeId
                      )
                    )
                  : allTargetEntries;
              const selectedEntry = scopedTargetEntries.find(
                (t) => t.nip === presenceTargetNip
              );
              const selectedStoreId = selectedEntry?.storeId || '';
              const existingEntry = db.store_presence_entries.find(
                (p) =>
                  p.scheduled_assessment_id === presenceModalSchedule.id &&
                  p.target_employee_nip === presenceTargetNip
              );
              const filledBy = existingEntry
                ? db.employees.find((e) => e.nip === existingEntry.filled_by_nip)
                : null;
              const assignedPicNip = selectedStoreId
                ? presenceModalSchedule.presence_assessor_by_store?.[selectedStoreId]
                : undefined;
              const assignedPic = assignedPicNip
                ? db.employees.find((e) => e.nip === assignedPicNip)
                : null;
              const periodActive = isPresencePeriodActive(presenceModalSchedule);
              const canEditSelected =
                periodActive &&
                Boolean(selectedEntry) &&
                canUserFillPresenceForStore(
                  currentUser,
                  presenceModalSchedule,
                  selectedStoreId
                );
              const preview = previewPresenceRubricAndScore(
                db.presence_rubrics,
                lateCount,
                unexcusedAbsence
              );

              return (
                <>
                  <div
                    className={`rounded-lg border px-3 py-2 text-[11px] flex items-center gap-2 ${
                      periodActive
                        ? 'border-orange-200 dark:border-orange-800/70 bg-orange-50/70 dark:bg-orange-950/30 text-orange-800 dark:text-orange-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {periodActive ? (
                      <>
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Periode aktif s.d. <strong>{presenceModalSchedule.end_date}</strong> — nilai dapat diubah oleh PIC lokasi yang ditunjuk.
                        </span>
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Periode berakhir ({presenceModalSchedule.end_date}) — nilai presensi terkunci (hanya baca).
                        </span>
                      </>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Karyawan Target ({scopedTargetEntries.length} orang)
                    </label>
                    <SearchableSelect
                      value={presenceTargetNip}
                      onChange={(val) =>
                        handleSelectPresenceTarget(presenceModalSchedule, val)
                      }
                      searchable
                      placeholder="-- Pilih Karyawan Target --"
                      searchPlaceholder="Cari nama atau NIP..."
                      ariaLabel="Karyawan Target"
                      options={scopedTargetEntries.map((t) => {
                        const emp = db.employees.find((e) => e.nip === t.nip);
                        const saved = db.store_presence_entries.find(
                          (p) =>
                            p.scheduled_assessment_id === presenceModalSchedule.id &&
                            p.target_employee_nip === t.nip
                        );
                        return {
                          value: t.nip,
                          label: emp?.name || t.nip,
                          secondaryLabel: saved ? `(Skor ${saved.presence_score})` : '(Belum)',
                          sublabel: `${t.nip}${saved ? ' · Sudah diisi' : ' · Belum diisi'}`,
                        };
                      })}
                    />
                    {assignedPic && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        PIC Presensi Lokasi: <strong className="text-slate-700 dark:text-slate-200">{assignedPic.name}</strong> ({assignedPic.nip})
                      </p>
                    )}
                  </div>

                  {existingEntry && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                      <p>
                        Terakhir disimpan oleh <strong>{filledBy?.name || existingEntry.filled_by_nip}</strong> · Skor tersimpan:{' '}
                        <strong className="font-mono text-slate-900 dark:text-slate-100">
                          {(() => {
                            const r = existingEntry.rubric_id
                              ? db.presence_rubrics.find((x) => x.id === existingEntry.rubric_id)
                              : undefined;
                            if (r && getRubricScale(r) === '1-4') {
                              return `${normalizePresenceScore(existingEntry.presence_score <= 4 && existingEntry.presence_score > 0 ? existingEntry.presence_score : r.score, '1-4')}/100 (Skala 1–4)`;
                            }
                            return `${existingEntry.presence_score}/100`;
                          })()}
                        </strong>
                      </p>
                      <p>
                        Terlambat {existingEntry.late_count}x · Tanpa Kabar {existingEntry.unexcused_absence}x
                      </p>
                    </div>
                  )}

                  {!canEditSelected && periodActive && assignedPic && assignedPic.nip !== currentUser.nip && (
                    <p className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                      Mode tinjau saja. Untuk mencegah bentrok, hanya <strong>{assignedPic.name}</strong> yang berhak mengisi/mengubah presensi lokasi ini.
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Jumlah Terlambat
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={lateCount}
                        disabled={!canEditSelected}
                        onChange={(e) => setLateCount(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:bg-slate-100 dark:disabled:bg-slate-800 px-3 py-2 text-sm font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Tanpa Kabar (Alpa)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={unexcusedAbsence}
                        disabled={!canEditSelected}
                        onChange={(e) =>
                          setUnexcusedAbsence(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:bg-slate-100 dark:disabled:bg-slate-800 px-3 py-2 text-sm font-mono"
                        required
                      />
                    </div>
                  </div>

                  {canEditSelected && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">
                        Pratinjau skor rubrik{preview.matchedRubric ? ` (${preview.matchedRubric.name})` : ''}:
                      </span>
                      <span className="font-mono font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                        {preview.scale === '1-4' && preview.matchedRubric
                          ? `${preview.matchedRubric.score}/4 → ${preview.normalizedScore}/100`
                          : `${preview.normalizedScore}/100`}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setPresenceModalSchedule(null)}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Tutup
                    </button>
                    {canEditSelected && (
                      <button
                        type="submit"
                        className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                      >
                        {existingEntry ? 'Perbarui Nilai Presensi' : 'Simpan Nilai Presensi'}
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </form>
        )}
      </Modal>

      {/* Modal: Ganti Pengisi Presensi per Lokasi (Admin/SuperAdmin) */}
      <Modal
        open={Boolean(editPresencePicSchedule)}
        onClose={() => setEditPresencePicSchedule(null)}
        title="Pengaturan Presensi & PIC Lokasi"
        subtitle={
          editPresencePicSchedule
            ? `Periode ${editPresencePicSchedule.period_label} · Atur cara hitung & 1 PIC resmi per lokasi`
            : ''
        }
        maxWidthClass="max-w-lg"
      >
        {editPresencePicSchedule && (
          <form onSubmit={handleSavePresencePicReassign} className="space-y-4">
            <PresenceScoringModeSelector
              value={editPresenceScoringMode}
              onChange={setEditPresenceScoringMode}
            />
            <PresenceAssessorConfigPanel
              db={db}
              storeIds={getPresenceStoreIdsForSchedule(db, editPresencePicSchedule)}
              valueByStore={editPresencePicMap}
              onChange={setEditPresencePicMap}
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditPresencePicSchedule(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                Simpan Pengaturan Presensi
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Ubah / Perpanjang Tanggal Jadwal (Admin/SuperAdmin) */}
      <Modal
        open={Boolean(editDateSchedule)}
        onClose={() => setEditDateSchedule(null)}
        title="Ubah / Perpanjang Tanggal Jadwal"
        subtitle={
          editDateSchedule
            ? `${
                db.assessments.find((a) => a.id === editDateSchedule.assessment_id)
                  ?.name || editDateSchedule.assessment_id
              } · Periode ${editDateSchedule.period_label}`
            : ''
        }
        maxWidthClass="max-w-md"
      >
        {editDateSchedule && (() => {
          const todayIso = (() => {
            const now = new Date();
            return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
              2,
              '0'
            )}-${String(now.getDate()).padStart(2, '0')}`;
          })();
          const baseExtendIso =
            editEndDate && editEndDate >= todayIso ? editEndDate : todayIso;
          const isInvalidRange = Boolean(
            editStartDate && editEndDate && editEndDate < editStartDate
          );

          return (
            <form onSubmit={handleSaveScheduleDates} className="space-y-4">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400">
                Jadwal saat ini:{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {editDateSchedule.start_date} s.d. {editDateSchedule.end_date}
                </strong>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    required
                    value={editStartDate}
                    onChange={(e) => setEditStartDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tanggal Berakhir
                  </label>
                  <input
                    type="date"
                    required
                    min={editStartDate || undefined}
                    value={editEndDate}
                    onChange={(e) => setEditEndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  Perpanjang cepat batas akhir (dari{' '}
                  <span className="font-mono">{baseExtendIso}</span>)
                </p>
                <div className="flex flex-wrap gap-2">
                  {[3, 7, 14].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() =>
                        setEditEndDate(addDaysToIsoDate(baseExtendIso, days))
                      }
                      className="rounded-lg border border-orange-200 dark:border-orange-800/70 bg-orange-50/70 dark:bg-orange-950/30 px-3 py-1.5 text-[11px] font-semibold text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/60 cursor-pointer"
                    >
                      +{days} Hari
                    </button>
                  ))}
                </div>
              </div>

              {isInvalidRange && (
                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                  Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.
                </p>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {editDateSchedule.include_presence
                  ? 'Perubahan tanggal langsung memperbarui batas waktu di daftar penilai, otomatis membuka kembali pengisian/perubahan Nilai Presensi selama tanggal masih aktif, dan tercatat di Riwayat Perubahan.'
                  : 'Perubahan tanggal langsung memperbarui batas waktu di daftar penilai serta tercatat di Riwayat Perubahan.'}
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditDateSchedule(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isInvalidRange || !editStartDate || !editEndDate}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
                >
                  Simpan Tanggal
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Modal: Kerjakan Formulir Penilaian */}
      <Modal
        open={Boolean(activeAssignment)}
        onClose={handleCloseFillModal}
        title="Formulir Kuesioner Penilaian"
        subtitle={`Menilai: ${
          db.employees.find((e) => e.nip === activeAssignment?.target_employee_nip)
            ?.name || ''
        }`}
        maxWidthClass="max-w-2xl"
      >
        {activeAssignment && (() => {
          const activeAsm = db.assessments.find(
            (a) => a.id === activeAssignment.assessment_id
          );
          const shouldShuffleAnswers = Boolean(activeAsm?.randomize_answer_order);
          const savedTimeLabel = draftSavedAt ? formatDraftTimeLabel(draftSavedAt) : '';

          return (
          <form onSubmit={handleSubmitAssignment} className="space-y-5">
            {activeAssignment.status !== 'completed' && (draftRestoredAt || draftSavedAt) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {draftRestoredAt && draftSavedAt === draftRestoredAt
                      ? `Progres pengisian sebelumnya dipulihkan dari perangkat ini${savedTimeLabel ? ` (${savedTimeLabel})` : ''}.`
                      : `Draf tersimpan otomatis di perangkat${savedTimeLabel ? ` · ${savedTimeLabel}` : ''}.`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {confirmResetDraft ? (
                    <>
                      <span className="font-medium">Kosongkan draf?</span>
                      <button
                        type="button"
                        onClick={handleResetLocalDraft}
                        className="rounded border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 px-2 py-0.5 font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        Ya
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetDraft(false)}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Batal
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmResetDraft(true)}
                      className="font-semibold underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-200 cursor-pointer"
                    >
                      Mulai Ulang
                    </button>
                  )}
                </div>
              </div>
            )}
            <ParentReferencePanel
              db={db}
              schedule={db.scheduled_assessments.find(
                (s) => s.id === activeAssignment.scheduled_assessment_id
              )}
            />
            {activeAssignment.assigned_question_ids.map((qId, idx) => {
              const q = db.questions.find((item) => item.id === qId);
              if (!q) return null;
              const rawOptions = db.answer_options.filter((o) =>
                q.answer_option_ids.includes(o.id)
              );
              const options =
                shouldShuffleAnswers && q.type === 'Pilihan Ganda'
                  ? deterministicShuffle(rawOptions, `${activeAssignment.id}:${q.id}`)
                  : rawOptions;
              const val = answersMap[q.id] || {};

              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
                >
                  <div>
                    <p className="text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                      Pertanyaan {idx + 1} · {q.type}
                    </p>
                    <RichTextContent
                      html={q.title}
                      className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100"
                    />
                    <RichTextContent
                      html={q.description}
                      className="mt-1 text-xs text-slate-600 dark:text-slate-400"
                    />
                  </div>

                  {q.type === 'Essay' ? (
                    isCaseStudyEssay(q) ? (
                      <div className="space-y-3 pt-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Pertanyaan Studi Kasus ({q.essay_sub_questions?.length || 0} Sub-Pertanyaan)
                        </p>
                        {(q.essay_sub_questions || []).map((sq, sIdx) => {
                          const subEntry = val.essaySubAnswers?.[sq.id] || {
                            text: '',
                          };
                          return (
                            <div
                              key={sq.id}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2"
                            >
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                <span className="font-mono text-orange-600 dark:text-orange-400 mr-1.5">
                                  {sIdx + 1}.
                                </span>
                                {sq.prompt}
                              </p>
                              <textarea
                                rows={3}
                                value={subEntry.text}
                                onChange={(e) =>
                                  setAnswersMap((prev) => ({
                                    ...prev,
                                    [q.id]: {
                                      ...prev[q.id],
                                      essaySubAnswers: {
                                        ...(prev[q.id]?.essaySubAnswers || {}),
                                        [sq.id]: {
                                          ...(prev[q.id]?.essaySubAnswers?.[sq.id] || {
                                            text: '',
                                          }),
                                          text: e.target.value,
                                        },
                                      },
                                    },
                                  }))
                                }
                                placeholder={
                                  sq.placeholder ||
                                  'Tuliskan jawaban untuk sub-pertanyaan ini...'
                                }
                                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 px-3 py-2 text-xs"
                                required
                              />
                              {(currentUser.role === 'SuperAdmin' ||
                                currentUser.role === 'Admin' ||
                                currentUser.role === 'SuperUser') && (
                                <div className="flex items-center gap-2">
                                  <label className="text-[11px] text-slate-600 dark:text-slate-400">
                                    Skor Sub #{sIdx + 1} (opsional, 0–100):
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={subEntry.manualScore ?? ''}
                                    onChange={(e) =>
                                      setAnswersMap((prev) => ({
                                        ...prev,
                                        [q.id]: {
                                          ...prev[q.id],
                                          essaySubAnswers: {
                                            ...(prev[q.id]?.essaySubAnswers || {}),
                                            [sq.id]: {
                                              ...(prev[q.id]?.essaySubAnswers?.[
                                                sq.id
                                              ] || { text: '' }),
                                              manualScore:
                                                e.target.value === ''
                                                  ? undefined
                                                  : Number(e.target.value),
                                            },
                                          },
                                        },
                                      }))
                                    }
                                    className="w-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono tabular-nums"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={val.essayText || ''}
                        onChange={(e) =>
                          setAnswersMap((prev) => ({
                            ...prev,
                            [q.id]: { ...prev[q.id], essayText: e.target.value },
                          }))
                        }
                        placeholder="Tuliskan evaluasi kualitatif atau catatan pembinaan..."
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                        required
                      />
                      {(currentUser.role === 'SuperAdmin' ||
                        currentUser.role === 'Admin' ||
                        currentUser.role === 'SuperUser') && (
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] text-slate-600 dark:text-slate-400">
                            Skor Manual Essay (opsional, 0–100):
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={val.manualScore ?? ''}
                            onChange={(e) =>
                              setAnswersMap((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...prev[q.id],
                                  manualScore:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                },
                              }))
                            }
                            className="w-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-mono"
                          />
                        </div>
                      )}
                    </div>
                    )
                  ) : q.answer_source === 'custom' ? (
                    <div className="space-y-2">
                      {(shouldShuffleAnswers && q.type === 'Pilihan Ganda'
                        ? deterministicShuffle(
                            q.custom_options || [],
                            `${activeAssignment.id}:${q.id}`
                          )
                        : q.custom_options || []
                      ).map((customOpt) => (
                        <label
                          key={customOpt.id}
                          className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                            val.customOptionId === customOpt.id
                              ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-slate-900 dark:text-slate-100 font-medium'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q_${q.id}`}
                            checked={val.customOptionId === customOpt.id}
                            onChange={() =>
                              setAnswersMap((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...prev[q.id],
                                  customOptionId: customOpt.id,
                                  selectedOptionLabel: customOpt.label,
                                  optionId: undefined,
                                },
                              }))
                            }
                            className="mt-0.5 accent-orange-600"
                          />
                          <span>{customOpt.label}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {options.map((opt) => (
                        <label
                          key={opt.id}
                          className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                            val.optionId === opt.id
                              ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/40 text-slate-900 dark:text-slate-100 font-medium'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q_${q.id}`}
                            checked={val.optionId === opt.id}
                            onChange={() =>
                              setAnswersMap((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...prev[q.id],
                                  optionId: opt.id,
                                  customOptionId: undefined,
                                  selectedOptionLabel: opt.description,
                                },
                              }))
                            }
                            className="mt-0.5 accent-orange-600"
                          />
                          <span>{opt.description}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleCloseFillModal}
                className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
              >
                Kirim Penilaian
              </button>
            </div>
          </form>
          );
        })()}
      </Modal>

      {/* Modal: Isi Monitoring Refresh Bulanan */}
      <Modal
        open={Boolean(refreshProgramId)}
        onClose={() => setRefreshProgramId(null)}
        title={`Monitoring Program Refresh — Bulan ke-${monitoringMonth}`}
        subtitle="Dilindungi First-Fill Lock agar tidak terjadi pengisian ganda oleh SuperUser lain."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveRefreshLog} className="space-y-4">
          {(() => {
            const prog = db.employee_refresh_programs.find(
              (p) => p.id === refreshProgramId
            );
            const ga = db.group_assessments.find(
              (g) => g.id === prog?.group_assessment_id
            );
            const roadmapItem = ga?.roadmap.find(
              (r) => r.month_number === monitoringMonth
            );
            return (
              roadmapItem && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 text-xs space-y-1">
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    Fokus: {roadmapItem.activity_focus}
                  </p>
                  <p className="text-slate-600 dark:text-slate-400">Target: {roadmapItem.monthly_target}</p>
                  {roadmapItem.simple_prompt && (
                    <p className="text-orange-700 dark:text-orange-400 font-medium">
                      Pertanyaan Monitoring: {roadmapItem.simple_prompt}
                    </p>
                  )}
                </div>
              )
            );
          })()}

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Capaian Aktual
            </label>
            <textarea
              rows={3}
              value={actualAchievement}
              onChange={(e) => setActualAchievement(e.target.value)}
              placeholder="Deskripsikan realisasi target bulan ini..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Catatan Pembinaan Tambahan
            </label>
            <input
              type="text"
              value={monitoringNotes}
              onChange={(e) => setMonitoringNotes(e.target.value)}
              placeholder="Catatan evaluasi SuperUser..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Hasil Bulanan
            </label>
            <SearchableSelect
              value={monthlyResult}
              onChange={(val) =>
                setMonthlyResult(val as MonthlyMonitoringResult)
              }
              searchable={false}
              ariaLabel="Hasil Bulanan"
              options={[
                { value: 'Tercapai / On Track', label: 'Tercapai / On Track' },
                { value: 'Perlu Perhatian', label: 'Perlu Perhatian' },
                { value: 'Tidak Tercapai', label: 'Tidak Tercapai' },
              ]}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRefreshProgramId(null)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
            >
              Simpan &amp; Kunci Log Bulanan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Matriks Rekap Penilai per Toko */}
      <Modal
        open={Boolean(matrixScheduleId)}
        onClose={() => {
          setMatrixScheduleId(null);
          setSelectedMatrixAssignment(null);
        }}
        title={(() => {
          const sch = db.scheduled_assessments.find((s) => s.id === matrixScheduleId);
          const asm = db.assessments.find((a) => a.id === sch?.assessment_id);
          return `Matriks Rekap Penilai — ${asm?.name || 'Penilaian'}`;
        })()}
        subtitle={(() => {
          const sch = db.scheduled_assessments.find((s) => s.id === matrixScheduleId);
          const asm = db.assessments.find((a) => a.id === sch?.assessment_id);
          const ag = db.assessment_groups.find((g) => g.id === asm?.assessment_group_id);
          if (!sch) return '';
          const trQuarter = ((sch.track_record_quarter || sch.quarter || 1) as
            | 1
            | 2
            | 3
            | 4);
          const trYear = sch.track_record_year || sch.year;
          const trNote = sch.use_quarterly_role_resolution
            ? ` · Track Record TW${trQuarter} (${getQuarterMonthsSummary(trQuarter)} ${trYear})`
            : '';
          return `Periode ${sch.period_label}${sch.stage_label ? ` · ${sch.stage_label}` : ''}${sch.tracking_month_number ? ` · Bulan ke-${sch.tracking_month_number}` : ''}${trNote} · Kelompok ${ag?.name || '-'} · Mode ${sch.scheduling_mode}`;
        })()}
        maxWidthClass="max-w-6xl"
      >
        {(() => {
          const sch = db.scheduled_assessments.find((s) => s.id === matrixScheduleId);
          if (!sch) return null;
          const asm = db.assessments.find((a) => a.id === sch.assessment_id);
          const ag = db.assessment_groups.find((g) => g.id === asm?.assessment_group_id);
          const canSeeAssessorNames = canUserViewAssessorNames(
            currentUser,
            asm?.assessment_group_id,
            db
          );

          const allScheduleAssignments = db.assessment_assignments.filter(
            (a) => a.scheduled_assessment_id === sch.id
          );

          // Collect target employees scoped to currentUser's visible stores
          const targetMap = new Map<string, AssessmentAssignment[]>();
          for (const asg of allScheduleAssignments) {
            const emp = db.employees.find((e) => e.nip === asg.target_employee_nip);
            if (visibleStoreIds) {
              const matchesSnapshot = Boolean(
                asg.target_store_id_snapshot &&
                  visibleStoreIds.includes(asg.target_store_id_snapshot)
              );
              const matchesEmpStore = Boolean(
                emp &&
                  (visibleStoreIds.includes(emp.store_id) ||
                    visibleStoreIds.includes(getEmployeeEffectiveAssessmentStoreId(emp)))
              );
              const matchesScheduleStore = Boolean(
                sch.target_store_id && visibleStoreIds.includes(sch.target_store_id)
              );
              if (!matchesSnapshot && !matchesEmpStore && !matchesScheduleStore) {
                continue;
              }
            }
            const list = targetMap.get(asg.target_employee_nip) || [];
            list.push(asg);
            targetMap.set(asg.target_employee_nip, list);
          }

          // Group by store_id
          const storeBuckets = new Map<
            string,
            {
              targetNip: string;
              employee: (typeof db.employees)[number] | undefined;
              positionCode: string;
              assignments: AssessmentAssignment[];
            }[]
          >();

          for (const [targetNip, rawList] of targetMap.entries()) {
            const emp = db.employees.find((e) => e.nip === targetNip);
            const frozenPosId =
              rawList.find((a) => a.target_position_id_snapshot)
                ?.target_position_id_snapshot ||
              sch.target_position_id ||
              emp?.position_id;
            const pos = db.positions.find((p) => p.id === frozenPosId);
            const positionCode =
              (pos?.code || '').trim() ||
              (pos?.name || '').trim().slice(0, 4).toUpperCase() ||
              '-';
            const sortedAssignments = [...rawList].sort((a, b) =>
              a.id.localeCompare(b.id)
            );

            // Apply status filter at row level when filtering Selesai/Belum
            if (
              matrixStatusFilter === 'completed' &&
              !sortedAssignments.some((a) => a.status === 'completed')
            ) {
              continue;
            }
            if (
              matrixStatusFilter === 'pending' &&
              !sortedAssignments.some((a) => a.status !== 'completed')
            ) {
              continue;
            }

            const storeKey = emp?.store_id || sch.target_store_id || 'UNASSIGNED';
            if (matrixStoreFilter !== 'ALL' && storeKey !== matrixStoreFilter) {
              continue;
            }
            const matrixSearchLower = matrixSearch.trim().toLowerCase();
            if (matrixSearchLower) {
              const targetMatch = [
                emp?.name || '',
                emp?.nickname || '',
                targetNip,
                positionCode,
              ].some((val) => val.toLowerCase().includes(matrixSearchLower));
              const assessorMatch =
                canSeeAssessorNames &&
                sortedAssignments.some((a) => {
                  const assessor = db.employees.find((e) => e.nip === a.assessor_nip);
                  return [
                    assessor?.name || '',
                    assessor?.nickname || '',
                    a.assessor_nip,
                  ].some((val) => val.toLowerCase().includes(matrixSearchLower));
                });
              if (!targetMatch && !assessorMatch) {
                continue;
              }
            }
            const bucket = storeBuckets.get(storeKey) || [];
            bucket.push({
              targetNip,
              employee: emp,
              positionCode,
              assignments: sortedAssignments,
            });
            storeBuckets.set(storeKey, bucket);
          }

          // Collect all distinct store IDs present in this schedule (before store filter) for the dropdown
          const availableStoreIds = Array.from(
            new Set(
              Array.from(targetMap.keys()).map((nip) => {
                const emp = db.employees.find((e) => e.nip === nip);
                return emp?.store_id || sch.target_store_id || 'UNASSIGNED';
              })
            )
          );

          const maxAssessorCols = Math.max(
            asm?.assessor_quota || 1,
            ...Array.from(targetMap.values()).map((arr) => arr.length),
            1
          );
          const slotColumns = Array.from({ length: maxAssessorCols }, (_, i) => i);

          const scopedAssignmentsAll = Array.from(targetMap.values()).flat();
          const totalDone = scopedAssignmentsAll.filter(
            (a) => a.status === 'completed'
          ).length;

          return (
            <div className="space-y-4">
              {sch.parent_scheduled_assessment_id &&
                allScheduleAssignments.length === 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                    <div>
                      <p className="font-semibold">
                        Jadwal lanjutan ini memerlukan penetapan penilai manual.
                      </p>
                      {sch.follow_up_assignment_note && (
                        <p className="mt-0.5 text-[11px]">
                          {sch.follow_up_assignment_note}
                        </p>
                      )}
                    </div>
                    {currentUser.role !== 'User' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAssignFollowUpScheduleId(sch.id);
                          setAssignFollowUpNip('');
                          setAssignFollowUpSearch('');
                        }}
                        className="shrink-0 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                      >
                        Tetapkan Penilai
                      </button>
                    )}
                  </div>
                )}

              <LinkedChainComparisonPanel db={db} scheduleId={sch.id} />

              {!canSeeAssessorNames && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <EyeOff className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p>
                    Identitas penilai pada kelompok <strong>{ag?.name || '-'}</strong> disamarkan sebagai{' '}
                    <strong>Penilai 1, Penilai 2 (Anonim)</strong> sesuai pengaturan Hak Akses Penilai. Anda tetap dapat melihat progres dan isi penilaian tiap penilai.
                  </p>
                </div>
              )}

              {/* Filter & Summary Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                    <input
                      type="text"
                      value={matrixSearch}
                      onChange={(e) => setMatrixSearch(e.target.value)}
                      placeholder={
                        canSeeAssessorNames
                          ? 'Cari karyawan atau penilai...'
                          : 'Cari karyawan atau NIP...'
                      }
                      aria-label="Cari karyawan dalam matriks penilai"
                      className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-8 pr-2.5 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                    />
                  </div>

                  <SearchableSelect
                    value={matrixStoreFilter}
                    onChange={(val) => setMatrixStoreFilter(val)}
                    searchable
                    compact
                    placeholder={`Semua Toko (${availableStoreIds.length})`}
                    searchPlaceholder="Cari toko / lokasi..."
                    ariaLabel="Filter Toko Matriks"
                    buttonClassName="w-auto min-w-[160px]"
                    options={[
                      {
                        value: 'ALL',
                        label: `Semua Toko (${availableStoreIds.length})`,
                      },
                      ...availableStoreIds.map((stId) => {
                        const st = db.stores.find((s) => s.id === stId);
                        return {
                          value: stId,
                          label: st ? formatStoreLabel(st) : 'Penempatan Umum',
                        };
                      }),
                    ]}
                  />

                  <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-xs">
                    {(
                      [
                        { id: 'ALL', label: 'Semua' },
                        { id: 'completed', label: 'Sudah Menilai' },
                        { id: 'pending', label: 'Belum Menilai' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMatrixStatusFilter(opt.id)}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          matrixStatusFilter === opt.id
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  <span>{targetMap.size} Karyawan</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {totalDone}/{scopedAssignmentsAll.length} Selesai
                  </span>
                  {canSeeAssessorNames && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-sans text-emerald-700 dark:text-emerald-400 font-medium">
                        <Eye className="h-3.5 w-3.5" />
                        Identitas Terbuka
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 dark:text-slate-400 px-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" />
                  </span>
                  Sudah Menilai (klik sel untuk lihat detail jawaban &amp; nilai)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400">
                    <Clock className="h-3 w-3" />
                  </span>
                  Belum Menilai
                </span>
              </div>

              {storeBuckets.size === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada data penugasan penilai yang sesuai filter saat ini.
                </div>
              ) : (
                <div className="space-y-4">
                  {Array.from(storeBuckets.entries()).map(([storeId, rows]) => {
                    const st = db.stores.find((s) => s.id === storeId);
                    const sortedRows = [...rows].sort((a, b) =>
                      (a.employee?.name || a.targetNip).localeCompare(
                        b.employee?.name || b.targetNip
                      )
                    );
                    const storeAssignments = sortedRows.flatMap((r) => r.assignments);
                    const storeDone = storeAssignments.filter(
                      (a) => a.status === 'completed'
                    ).length;

                    return (
                      <div
                        key={storeId}
                        className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5">
                          <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {st ? formatStoreLabel(st) : 'Penempatan Umum'}
                          </h3>
                          <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                            <span>{sortedRows.length} karyawan</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {storeDone}/{storeAssignments.length} selesai
                            </span>
                          </div>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400">
                              <tr>
                                <th className="min-w-[190px] bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 font-semibold whitespace-nowrap border-r border-slate-200 dark:border-slate-800">
                                  Nama Karyawan
                                </th>
                                <th className="min-w-[80px] px-3 py-2.5 font-semibold text-center whitespace-nowrap border-r border-slate-200 dark:border-slate-800">
                                  Aktual
                                </th>
                                {slotColumns.map((colIdx) => (
                                  <th
                                    key={colIdx}
                                    className="px-3 py-2.5 font-semibold text-center whitespace-nowrap min-w-[125px]"
                                  >
                                    P{colIdx + 1}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                              {sortedRows.map((row) => {
                                const displayEmpName = row.employee?.nickname?.trim()
                                  ? `${row.employee.name} (${row.employee.nickname.trim()})`
                                  : row.employee?.name || row.targetNip;

                                return (
                                  <tr key={row.targetNip} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50">
                                    <td className="bg-white dark:bg-slate-900 px-3.5 py-2.5 border-r border-slate-200 dark:border-slate-800 min-w-[190px]">
                                      <p className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                        {displayEmpName}
                                      </p>
                                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                                        NIP {row.targetNip}
                                      </p>
                                    </td>
                                    <td className="px-3 py-2.5 text-center border-r border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/40">
                                      <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                        {row.positionCode}
                                      </span>
                                    </td>
                                    {slotColumns.map((colIdx) => {
                                      const asg = row.assignments[colIdx];
                                      if (!asg) {
                                        return (
                                          <td
                                            key={colIdx}
                                            className="px-2.5 py-2 text-center text-slate-300 dark:text-slate-600"
                                          >
                                            —
                                          </td>
                                        );
                                      }
                                      const assessor = db.employees.find(
                                        (e) => e.nip === asg.assessor_nip
                                      );
                                      const assessorLabel = canSeeAssessorNames
                                        ? assessor?.nickname?.trim() ||
                                          assessor?.name ||
                                          asg.assessor_nip
                                        : `Penilai ${colIdx + 1}`;
                                      const isDone = asg.status === 'completed';
                                      const evalScore = isDone
                                        ? scoreAssignment(asg, db).score
                                        : null;
                                      const isDimmed =
                                        (matrixStatusFilter === 'completed' && !isDone) ||
                                        (matrixStatusFilter === 'pending' && isDone);

                                      return (
                                        <td key={asg.id} className="p-1.5 align-middle">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setSelectedMatrixAssignment({
                                                assignmentId: asg.id,
                                                slotNumber: colIdx + 1,
                                              })
                                            }
                                            className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                                              isDone
                                                ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                                                : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                                            } ${isDimmed ? 'opacity-35' : ''}`}
                                          >
                                            <div className="flex items-center justify-between gap-1.5">
                                              <span className="truncate text-[11px] font-semibold">
                                                {assessorLabel}
                                              </span>
                                              {isDone ? (
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                              ) : (
                                                <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                              )}
                                            </div>
                                            <div className="mt-0.5 flex items-center justify-between text-[10px] font-mono tabular-nums">
                                              <span
                                                className={
                                                  isDone ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                                                }
                                              >
                                                {isDone ? 'Selesai' : 'Belum'}
                                              </span>
                                              {isDone && evalScore !== null && (
                                                <span className="font-bold text-emerald-800 dark:text-emerald-300">
                                                  {evalScore}
                                                </span>
                                              )}
                                            </div>
                                          </button>
                                        </td>
                                      );
                                    })}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Popup: Detail Jawaban & Skor dari Sel Penilai yang Diklik */}
      <Modal
        open={Boolean(selectedMatrixAssignment)}
        onClose={() => setSelectedMatrixAssignment(null)}
        title="Detail Penilaian Penilai"
        subtitle={(() => {
          if (!selectedMatrixAssignment) return '';
          const asg = db.assessment_assignments.find(
            (a) => a.id === selectedMatrixAssignment.assignmentId
          );
          if (!asg) return '';
          const targetEmp = db.employees.find(
            (e) => e.nip === asg.target_employee_nip
          );
          const frozenPosId =
            asg.target_position_id_snapshot || targetEmp?.position_id;
          const pos = db.positions.find((p) => p.id === frozenPosId);
          return `Dinilai: ${targetEmp?.name || asg.target_employee_nip}${pos ? ` · ${formatPositionLabel(pos)}` : ''}`;
        })()}
        maxWidthClass="max-w-2xl"
      >
        {(() => {
          if (!selectedMatrixAssignment) return null;
          const asg = db.assessment_assignments.find(
            (a) => a.id === selectedMatrixAssignment.assignmentId
          );
          if (!asg) return null;
          const asm = db.assessments.find((a) => a.id === asg.assessment_id);
          const assessor = db.employees.find((e) => e.nip === asg.assessor_nip);
          const effectiveAssessorPosId =
            asg.assessor_position_id_snapshot || assessor?.position_id;
          const assessorPos = db.positions.find(
            (p) => p.id === effectiveAssessorPosId
          );
          const canSeeAssessorNames = canUserViewAssessorNames(
            currentUser,
            asm?.assessment_group_id,
            db
          );
          const scoreResult = scoreAssignment(asg, db);
          const allScheduleAssignments = db.assessment_assignments.filter(
            (a) => a.scheduled_assessment_id === asg.scheduled_assessment_id
          );
          const swapEligibility = getSwapEligibility(asg, allScheduleAssignments);

          const questionIds = Array.from(
            new Set([
              ...asg.assigned_question_ids,
              ...asg.answers.map((ans) => ans.question_id),
            ])
          );

          return (
            <div className="space-y-4">
              <LinkedChainComparisonPanel
                db={db}
                scheduleId={asg.scheduled_assessment_id}
                targetEmployeeNip={asg.target_employee_nip}
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-xs">
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Penilai (P{selectedMatrixAssignment.slotNumber})</p>
                  <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                    {canSeeAssessorNames
                      ? assessor?.name || asg.assessor_nip
                      : `Penilai ${selectedMatrixAssignment.slotNumber} (Anonim)`}
                  </p>
                  {canSeeAssessorNames && (
                    <>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        NIP {asg.assessor_nip}
                        {assessorPos
                          ? ` · Menilai sebagai ${formatPositionLabel(assessorPos)}`
                          : ''}
                      </p>
                      {asg.assessor_source_category &&
                        asg.assessor_source_category !== 'Utama' && (
                          <p className="mt-0.5 text-[11px] font-medium text-orange-700 dark:text-orange-400">
                            Jalur Track Record: {asg.assessor_source_category}
                          </p>
                        )}
                    </>
                  )}
                </div>
                <div>
                  <p className="text-slate-500 dark:text-slate-400">Status Pengisian</p>
                  <p
                    className={`mt-0.5 font-semibold ${
                      asg.status === 'completed' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {asg.status === 'completed' ? 'Sudah Menilai' : 'Belum Menilai'}
                  </p>
                  {asg.submitted_at && (
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(asg.submitted_at).toLocaleString('id-ID')}
                    </p>
                  )}
                </div>
                <div className="sm:text-right">
                  <p className="text-slate-500 dark:text-slate-400">Skor Penilai Ini</p>
                  <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {scoreResult.score !== null ? scoreResult.score : '—'}
                  </p>
                  {scoreResult.pendingEssayCount > 0 && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400">
                      {scoreResult.pendingEssayCount} essay belum dinilai
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Daftar Pertanyaan &amp; Jawaban ({questionIds.length} butir)
                </h4>
                {questionIds.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                    Belum ada butir pertanyaan yang ditugaskan.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    {questionIds.map((qId, qIdx) => {
                      const q = db.questions.find((qq) => qq.id === qId);
                      const ans = asg.answers.find((a) => a.question_id === qId);
                      const opt = ans?.selected_option_id
                        ? db.answer_options.find((o) => o.id === ans.selected_option_id)
                        : null;
                      const customOpt =
                        q?.answer_source === 'custom' && ans?.custom_option_id
                          ? (q.custom_options || []).find(
                              (o) => o.id === ans.custom_option_id
                            )
                          : null;

                      return (
                        <div key={qId} className="p-3.5 text-xs space-y-1.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-1.5 font-semibold text-slate-900 dark:text-slate-100 min-w-0">
                              <span className="font-mono shrink-0">{qIdx + 1}.</span>
                              <div className="min-w-0 space-y-0.5">
                                <RichTextContent html={q?.title || qId} />
                                {q?.description && (
                                  <RichTextContent
                                    html={q.description}
                                    className="font-normal text-[11px] text-slate-500 dark:text-slate-400"
                                  />
                                )}
                              </div>
                            </div>
                            <span className="shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                              {q?.type || 'Pertanyaan'}
                            </span>
                          </div>

                          {!ans ? (
                            <p className="text-slate-400 dark:text-slate-500 italic">Belum diisi oleh penilai.</p>
                          ) : q?.type === 'Essay' ? (
                            isCaseStudyEssay(q) &&
                            Array.isArray(ans.essay_sub_answers) &&
                            ans.essay_sub_answers.length > 0 ? (
                              <div className="space-y-2">
                                {(q.essay_sub_questions || []).map((sq, sIdx) => {
                                  const sa = ans.essay_sub_answers?.find(
                                    (x) => x.sub_question_id === sq.id
                                  );
                                  return (
                                    <div
                                      key={sq.id}
                                      className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-2 space-y-1"
                                    >
                                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                                        {sIdx + 1}. {sq.prompt}
                                      </p>
                                      <p className="whitespace-pre-line text-slate-700 dark:text-slate-300">
                                        {sa?.text || '(Kosong)'}
                                      </p>
                                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                        {sa?.is_graded && typeof sa.numeric_score === 'number'
                                          ? `Skor sub #${sIdx + 1}: ${sa.numeric_score}`
                                          : 'Belum diberi skor'}
                                        {sa?.grader_note ? ` · Catatan: ${sa.grader_note}` : ''}
                                      </p>
                                    </div>
                                  );
                                })}
                                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                                  {ans.is_essay_graded
                                    ? `Rata-rata skor Studi Kasus: ${ans.numeric_score}`
                                    : 'Sebagian / seluruh sub-pertanyaan belum diberi skor numerik'}
                                </p>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <p className="whitespace-pre-line rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-2 text-slate-700 dark:text-slate-300">
                                  {ans.essay_text || '(Kosong)'}
                                </p>
                                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                                  {ans.is_essay_graded
                                    ? `Skor manual: ${ans.numeric_score}`
                                    : 'Belum diberi skor numerik'}
                                </p>
                              </div>
                            )
                          ) : (
                            <div className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5">
                              <span className="text-slate-800 dark:text-slate-200">
                                {opt?.description ||
                                  customOpt?.label ||
                                  ans.selected_option_label ||
                                  ans.selected_option_id ||
                                  ans.custom_option_id ||
                                  'Terisi'}
                              </span>
                              <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                                Skor: {ans.numeric_score ?? opt?.score ?? customOpt?.score ?? '—'}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div>
                  {swapEligibility.allowed ? (
                    <button
                      type="button"
                      onClick={() => openSwapModal(asg)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-950/40 px-3.5 py-2 text-xs font-semibold text-orange-700 dark:text-orange-400 hover:bg-orange-100 dark:hover:bg-orange-900/50 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Ganti Penilai
                    </button>
                  ) : (
                    swapEligibility.reason && (
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">{swapEligibility.reason}</p>
                    )
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMatrixAssignment(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modal: Ganti Penilai pada Tugas Terjadwal */}
      <Modal
        open={Boolean(swapAssignmentId)}
        onClose={() => setSwapAssignmentId(null)}
        title="Ganti Penilai"
        subtitle="Pilih karyawan aktif sebagai penilai pengganti. Aktivitas ini dicatat otomatis di Riwayat Perubahan."
        maxWidthClass="max-w-lg"
      >
        {(() => {
          if (!swapAssignmentId) return null;
          const targetAsg = db.assessment_assignments.find(
            (a) => a.id === swapAssignmentId
          );
          if (!targetAsg) return null;
          const targetEmp = db.employees.find(
            (e) => e.nip === targetAsg.target_employee_nip
          );
          const oldAssessor = db.employees.find(
            (e) => e.nip === targetAsg.assessor_nip
          );
          const siblingAssessorNips = db.assessment_assignments
            .filter(
              (a) =>
                a.scheduled_assessment_id === targetAsg.scheduled_assessment_id &&
                a.target_employee_nip === targetAsg.target_employee_nip &&
                a.id !== targetAsg.id
            )
            .map((a) => a.assessor_nip);

          const targetCompareStoreId =
            targetAsg.target_store_id_snapshot ||
            (targetEmp ? getEmployeeEffectiveAssessmentStoreId(targetEmp) : '');

          const candidates = db.employees
            .filter((e) => {
              if (!isEmployeeCanAssess(e)) return false;
              if (e.nip === targetAsg.target_employee_nip) return false;
              if (e.nip === targetAsg.assessor_nip) return false;
              if (siblingAssessorNips.includes(e.nip)) return false;
              const q = swapSearch.trim().toLowerCase();
              if (!q) return true;
              const st = db.stores.find((s) => s.id === e.store_id);
              const ovSt = hasActiveAssessmentStoreOverride(e)
                ? db.stores.find((s) => s.id === getEmployeeEffectiveAssessmentStoreId(e))
                : undefined;
              const pos = db.positions.find((p) => p.id === e.position_id);
              return (
                e.name.toLowerCase().includes(q) ||
                (e.nickname || '').toLowerCase().includes(q) ||
                e.nip.toLowerCase().includes(q) ||
                (st ? formatStoreLabel(st).toLowerCase().includes(q) : false) ||
                (ovSt ? formatStoreLabel(ovSt).toLowerCase().includes(q) : false) ||
                (pos ? formatPositionLabel(pos).toLowerCase().includes(q) : false)
              );
            })
            .sort((a, b) => {
              const aSameStore =
                getEmployeeEffectiveAssessmentStoreId(a) === targetCompareStoreId ? 0 : 1;
              const bSameStore =
                getEmployeeEffectiveAssessmentStoreId(b) === targetCompareStoreId ? 0 : 1;
              if (aSameStore !== bSameStore) return aSameStore - bSameStore;
              return a.name.localeCompare(b.name);
            });

          return (
            <form onSubmit={handleConfirmSwapAssessor} className="space-y-4">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3 text-xs space-y-1">
                <p>
                  Karyawan Dinilai:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {targetEmp?.name || targetAsg.target_employee_nip}
                  </strong>
                </p>
                <p>
                  Penilai Saat Ini:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {oldAssessor?.name || targetAsg.assessor_nip} (NIP {targetAsg.assessor_nip})
                  </strong>
                </p>
              </div>

              {targetAsg.status === 'completed' && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200">
                  Penugasan ini sudah berstatus <strong>Selesai</strong>. Mengganti penilai (hak khusus SuperAdmin) akan mengatur ulang status penugasan ini menjadi <strong>Pending</strong> dan menghapus jawaban penilai sebelumnya agar penilai baru dapat mengisi ulang.
                </div>
              )}

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  type="text"
                  value={swapSearch}
                  onChange={(e) => setSwapSearch(e.target.value)}
                  placeholder="Cari nama, panggilan, NIP, toko, atau posisi pengganti..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 pl-8 pr-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                {candidates.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                    Tidak ada penilai pengganti aktif yang memenuhi kriteria.
                  </p>
                ) : (
                  candidates.map((cand) => {
                    const st = db.stores.find((s) => s.id === cand.store_id);
                    const pos = db.positions.find((p) => p.id === cand.position_id);
                    const selected = swapNewAssessorNip === cand.nip;
                    return (
                      <label
                        key={cand.nip}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                          selected ? 'bg-orange-50 dark:bg-orange-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="radio"
                            name="swap_new_assessor"
                            checked={selected}
                            onChange={() => setSwapNewAssessorNip(cand.nip)}
                            className="accent-orange-600 h-4 w-4 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {cand.name}
                              {cand.nickname?.trim() ? ` (${cand.nickname.trim()})` : ''}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              NIP {cand.nip} · {pos ? formatPositionLabel(pos) : cand.position_id} ·{' '}
                              {st ? formatStoreLabel(st) : cand.store_id}
                              {hasActiveAssessmentStoreOverride(cand) && (() => {
                                const ovSt = db.stores.find(
                                  (s) => s.id === getEmployeeEffectiveAssessmentStoreId(cand)
                                );
                                return ovSt
                                  ? ` · Penilaian: ${ovSt.code?.trim() || ovSt.name}`
                                  : '';
                              })()}
                            </p>
                          </div>
                        </div>
                        {cand.store_id === targetEmp?.store_id && (
                          <span className="shrink-0 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                            Satu Toko
                          </span>
                        )}
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSwapAssignmentId(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!swapNewAssessorNip}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50 cursor-pointer"
                >
                  Simpan Penggantian Penilai
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Modal: Tetapkan Penilai Manual untuk Jadwal Lanjutan */}
      <Modal
        open={Boolean(assignFollowUpScheduleId)}
        onClose={() => {
          setAssignFollowUpScheduleId(null);
          setAssignFollowUpNip('');
          setAssignFollowUpSearch('');
        }}
        title="Tetapkan Penilai Tahap Lanjutan"
        subtitle="Pilih pengoreksi untuk mengisi penilaian lanjutan ini agar tidak bentrok."
        maxWidthClass="max-w-lg"
      >
        {(() => {
          const sch = db.scheduled_assessments.find(
            (s) => s.id === assignFollowUpScheduleId
          );
          if (!sch) return null;
          const parentSch = sch.parent_scheduled_assessment_id
            ? db.scheduled_assessments.find(
                (s) => s.id === sch.parent_scheduled_assessment_id
              )
            : undefined;
          const sourceAsm = parentSch
            ? db.assessments.find((a) => a.id === parentSch.assessment_id)
            : undefined;
          const targetAsm = db.assessments.find((a) => a.id === sch.assessment_id);
          const targetEmp = db.employees.find(
            (e) => e.nip === sch.target_employee_nip
          );
          if (!targetEmp || !targetAsm) return null;

          const resolution = sourceAsm
            ? resolveFollowUpCandidates(
                db,
                sourceAsm,
                targetEmp,
                sch.target_store_id,
                parentSch?.follow_up_assessor_scope_override
              )
            : {
                candidates: [],
                allEligibleCandidates: db.employees.filter(
                  (e) => e.is_active && e.nip !== targetEmp.nip
                ),
                skippedRefreshCandidates: [],
                manualCandidatePool: db.employees.filter(
                  (e) => e.is_active && e.nip !== targetEmp.nip
                ),
                winningTierIndex: -1,
                winningTierPositionId: null,
                winningLayer: 'none' as const,
              };
          const basePoolRaw =
            resolution.manualCandidatePool.length > 0
              ? resolution.manualCandidatePool
              : db.employees.filter(
                  (e) => e.is_active && e.nip !== targetEmp.nip
                );
          const preferredSet = new Set(
            (resolution.candidates.length > 0
              ? resolution.candidates
              : resolution.allEligibleCandidates
            ).map((e) => e.nip)
          );
          const basePool = [...basePoolRaw].sort((a, b) => {
            const prefA = preferredSet.has(a.nip) ? 0 : 1;
            const prefB = preferredSet.has(b.nip) ? 0 : 1;
            if (prefA !== prefB) return prefA - prefB;
            const refA = isEmployeeRefresh(a) ? 1 : 0;
            const refB = isEmployeeRefresh(b) ? 1 : 0;
            if (refA !== refB) return refA - refB;
            return a.name.localeCompare(b.name);
          });
          const q = assignFollowUpSearch.trim().toLowerCase();
          const filteredPool = q
            ? basePool.filter((e) => {
                const pos = db.positions.find((p) => p.id === e.position_id);
                const parBadge = getEmployeeParallelBadgeLabel(e, db.positions) || '';
                const refTxt = isEmployeeRefresh(e) ? 'refresh' : '';
                const hay = `${e.name} ${e.nip} ${pos?.code || ''} ${pos?.name || ''} ${parBadge} ${refTxt}`.toLowerCase();
                return hay.includes(q);
              })
            : basePool;

          const handleConfirmAssign = (e: React.FormEvent) => {
            e.preventDefault();
            const chosen = db.employees.find((em) => em.nip === assignFollowUpNip);
            if (!chosen) {
              showToast('Validasi Gagal', 'Silakan pilih pengoreksi terlebih dahulu.', 'error');
              return;
            }
            const targetPosId = sch.target_position_id || targetEmp.position_id;
            const newAsg: AssessmentAssignment = {
              id: generateUuid(),
              scheduled_assessment_id: sch.id,
              assessment_id: targetAsm.id,
              target_employee_nip: targetEmp.nip,
              assessor_nip: chosen.nip,
              assigned_question_ids: resolveAssignedQuestions(
                targetAsm,
                targetPosId,
                db.questions
              ),
              status: 'pending',
              answers: [],
              target_position_id_snapshot: targetPosId,
              target_store_id_snapshot: sch.target_store_id || targetEmp.store_id,
              target_employment_status_snapshot: targetEmp.employment_status,
              assessor_position_id_snapshot: chosen.position_id,
              assessor_employment_status_snapshot: chosen.employment_status,
            };
            mutateDb((prev) => ({
              ...prev,
              scheduled_assessments: prev.scheduled_assessments.map((s) =>
                s.id === sch.id
                  ? {
                      ...s,
                      assessor_nips: [chosen.nip],
                      follow_up_assignment_note: `Ditetapkan manual oleh ${currentUser.name}: ${chosen.name}.`,
                    }
                  : s
              ),
              assessment_assignments: [newAsg, ...prev.assessment_assignments],
            }));
            setAssignFollowUpScheduleId(null);
            setAssignFollowUpNip('');
            setAssignFollowUpSearch('');
            showToast(
              'Penilai Ditetapkan',
              `${chosen.name} berhasil ditunjuk sebagai pengoreksi.`
            );
          };

          return (
            <form onSubmit={handleConfirmAssign} className="space-y-3.5">
              {sch.follow_up_assignment_note && (
                <p className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                  {sch.follow_up_assignment_note}
                </p>
              )}
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={assignFollowUpSearch}
                  onChange={(e) => setAssignFollowUpSearch(e.target.value)}
                  placeholder="Cari nama, NIP, atau jabatan..."
                  className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-2.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPool.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-500">
                    Tidak ada kandidat yang cocok.
                  </p>
                ) : (
                  filteredPool.map((emp) => {
                    const pos = db.positions.find((p) => p.id === emp.position_id);
                    const st = db.stores.find((s) => s.id === emp.store_id);
                    const parBadge = getEmployeeParallelBadgeLabel(emp, db.positions);
                    const isRef = isEmployeeRefresh(emp);
                    const isRec = preferredSet.has(emp.nip);
                    const checked = assignFollowUpNip === emp.nip;
                    return (
                      <label
                        key={emp.nip}
                        className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer text-xs ${
                          checked
                            ? 'bg-orange-50/70 dark:bg-orange-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <input
                          type="radio"
                          name="followUpReviewer"
                          checked={checked}
                          onChange={() => setAssignFollowUpNip(emp.nip)}
                          className="accent-orange-600 h-4 w-4 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {emp.name}{' '}
                            <span className="font-normal text-slate-500 tabular-nums">
                              ({emp.nip})
                            </span>
                            {isRec && !isRef && (
                              <span className="ml-1.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                · Sesuai Aturan
                              </span>
                            )}
                            {isRef && (
                              <span className="ml-1.5 text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                                · Status Refresh
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {pos ? formatPositionLabel(pos) : '-'}
                            {parBadge ? ` · Paralel: ${parBadge}` : ''}
                            {st ? ` · ${formatStoreLabel(st)}` : ''}
                          </p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAssignFollowUpScheduleId(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!assignFollowUpNip}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-40 cursor-pointer"
                >
                  Simpan Pengoreksi
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteScheduleTarget)}
        onClose={() => setDeleteScheduleTarget(null)}
        onConfirm={handleConfirmDeleteSchedule}
        title="Hapus Jadwal Penilaian?"
        itemName={
          deleteScheduleTarget
            ? `${
                db.assessments.find((a) => a.id === deleteScheduleTarget.assessment_id)
                  ?.name || deleteScheduleTarget.assessment_id
              } · ${deleteScheduleTarget.period_label}`
            : undefined
        }
        description="Jadwal penilaian beserta seluruh tugas penilai dan catatan presensi yang terhubung akan dipindahkan ke Data Terhapus (Riwayat Perubahan) dan dapat dipulihkan oleh SuperAdmin."
      />
    </div>
  );
};
