import type {
  AnswerOption,
  AppDatabaseState,
  Area,
  Assessment,
  AssessmentAssignment,
  AssessmentGroup,
  AssessmentQuestionBlock,
  AssessmentStandard,
  AssessorCompositionRule,
  AuditMutationMeta,
  DeletedRecordEntry,
  Division,
  Employee,
  EmployeeHandlingStore,
  EmployeeRoleTrack,
  EmploymentStatusConfig,
  GroupAssessment,
  GroupAssessmentComponent,
  LocationType,
  Position,
  PresenceRubric,
  Question,
  QuestionCustomOption,
  QuestionGroup,
  ScheduledAssessment,
  StandardInterval,
  Store,
  StorePresenceEntry,
  TrashEntityType,
} from '../types';
import {
  formatAreaLabel,
  formatDivisionLabel,
  formatLocationTypeLabel,
  formatPositionLabel,
  formatStoreLabel,
} from './formatters';
import { stripHtmlToPlainText } from './richText';
import { isAllYearsStandard } from './scoringEngine';
import { newUuid } from './uuid';

export function buildTrashEntry(
  actor: Employee | null,
  fields: {
    entity_type: TrashEntityType;
    record_scope: 'main' | 'sub_item';
    entity_key: string;
    module_name: string;
    item_label: string;
    parent_ref?: string;
    parent_label?: string;
    related_summary?: string;
    payload: Record<string, unknown>;
    store_id?: string;
    area_id?: string;
  }
): DeletedRecordEntry {
  return {
    id: newUuid(),
    entity_type: fields.entity_type,
    record_scope: fields.record_scope,
    entity_key: fields.entity_key,
    module_name: fields.module_name,
    item_label: fields.item_label,
    parent_ref: fields.parent_ref || '',
    parent_label: fields.parent_label || '',
    related_summary: fields.related_summary || '',
    payload: structuredClone(fields.payload),
    deleted_at: new Date().toISOString(),
    deleted_by_nip: actor?.nip || 'SYSTEM',
    deleted_by_name: actor?.name || 'Sistem',
    deleted_by_role: actor?.role || 'SuperAdmin',
    store_id: fields.store_id ?? actor?.store_id ?? '',
    area_id: fields.area_id ?? actor?.area_id ?? '',
  };
}

export function softDeleteMainEntity(
  prev: AppDatabaseState,
  entityType: Exclude<
    TrashEntityType,
    | 'assessment_stage_option'
    | 'assessment_question_block'
    | 'assessment_assessor_rule'
    | 'question_custom_option'
    | 'assessment_standard_interval'
    | 'group_assessment_component'
    | 'employee_role_track'
  >,
  entityKey: string,
  actor: Employee | null
): AppDatabaseState {
  const pushTrash = (entry: DeletedRecordEntry, nextState: AppDatabaseState): AppDatabaseState => ({
    ...nextState,
    deleted_records: [entry, ...(nextState.deleted_records || [])],
  });

  switch (entityType) {
    case 'area': {
      const target = prev.areas.find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'area',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Konfigurasi · Area',
        item_label: formatAreaLabel(target),
        payload: { record: target },
        area_id: target.id,
      });
      return pushTrash(entry, {
        ...prev,
        areas: prev.areas.filter((x) => x.id !== entityKey),
      });
    }

    case 'location_type': {
      const target = (prev.location_types || []).find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'location_type',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Konfigurasi · Jenis Lokasi',
        item_label: formatLocationTypeLabel(target),
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        location_types: (prev.location_types || []).filter((x) => x.id !== entityKey),
      });
    }

    case 'division': {
      const target = (prev.divisions || []).find((x) => x.id === entityKey);
      if (!target) return prev;
      const locType = (prev.location_types || []).find((lt) => lt.id === target.location_type_id);
      const entry = buildTrashEntry(actor, {
        entity_type: 'division',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Konfigurasi · Divisi',
        item_label: formatDivisionLabel(target),
        parent_ref: target.location_type_id || '',
        parent_label: locType ? formatLocationTypeLabel(locType) : '',
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        divisions: (prev.divisions || []).filter((x) => x.id !== entityKey),
      });
    }

    case 'store': {
      const target = prev.stores.find((x) => x.id === entityKey);
      if (!target) return prev;
      const area = prev.areas.find((a) => a.id === target.area_id);
      const locType = (prev.location_types || []).find((lt) => lt.id === target.location_type_id);
      const entry = buildTrashEntry(actor, {
        entity_type: 'store',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Konfigurasi · Lokasi Penempatan',
        item_label: formatStoreLabel(target),
        parent_ref: target.area_id,
        parent_label: [
          area ? formatAreaLabel(area) : '',
          locType ? formatLocationTypeLabel(locType) : '',
        ]
          .filter(Boolean)
          .join(' · '),
        payload: { record: target },
        store_id: target.id,
        area_id: target.area_id,
      });
      return pushTrash(entry, {
        ...prev,
        stores: prev.stores.filter((x) => x.id !== entityKey),
      });
    }

    case 'position': {
      const target = prev.positions.find((x) => x.id === entityKey);
      if (!target) return prev;
      const div = (prev.divisions || []).find((d) => d.id === target.division_id);
      const entry = buildTrashEntry(actor, {
        entity_type: 'position',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Konfigurasi · Posisi',
        item_label: formatPositionLabel(target),
        parent_ref: target.division_id || '',
        parent_label: div ? formatDivisionLabel(div) : '',
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        positions: prev.positions.filter((x) => x.id !== entityKey),
      });
    }

    case 'employment_status': {
      const target = prev.employment_statuses.find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'employment_status',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Konfigurasi · Status Karyawan',
        item_label: target.name,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        employment_statuses: prev.employment_statuses.filter((x) => x.id !== entityKey),
      });
    }

    case 'presence_rubric': {
      const target = prev.presence_rubrics.find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'presence_rubric',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Konfigurasi · Nilai Presensi',
        item_label: `${target.name} (Skor ${target.score})`,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        presence_rubrics: prev.presence_rubrics.filter((x) => x.id !== entityKey),
      });
    }

    case 'employee': {
      const target = prev.employees.find((x) => x.nip === entityKey);
      if (!target) return prev;
      const handlingStores = prev.employee_handling_stores.filter(
        (h) => h.employee_nip === target.nip
      );
      const roleTracks = (prev.employee_role_tracks || []).filter(
        (t) => t.employee_nip === target.nip
      );
      const pos = prev.positions.find((p) => p.id === target.position_id);
      const entry = buildTrashEntry(actor, {
        entity_type: 'employee',
        record_scope: 'main',
        entity_key: target.nip,
        module_name: 'Karyawan',
        item_label: `${target.name} (NIP ${target.nip})`,
        related_summary: [
          pos ? formatPositionLabel(pos) : '',
          target.role,
          handlingStores.length > 0 ? `${handlingStores.length} toko handling` : '',
          roleTracks.length > 0 ? `${roleTracks.length} riwayat track` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        payload: {
          record: target,
          handling_stores: handlingStores,
          role_tracks: roleTracks,
        },
        store_id: target.store_id,
        area_id: target.area_id,
      });
      return pushTrash(entry, {
        ...prev,
        employees: prev.employees.filter((x) => x.nip !== entityKey),
        employee_handling_stores: prev.employee_handling_stores.filter(
          (h) => h.employee_nip !== entityKey
        ),
        employee_role_tracks: (prev.employee_role_tracks || []).filter(
          (t) => t.employee_nip !== entityKey
        ),
      });
    }

    case 'answer_option': {
      const target = prev.answer_options.find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'answer_option',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Pilihan Jawaban',
        item_label: `${target.description} (Nilai ${target.score})`,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        answer_options: prev.answer_options.filter((x) => x.id !== entityKey),
      });
    }

    case 'question_group': {
      const target = prev.question_groups.find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'question_group',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Kelompok Pertanyaan',
        item_label: target.name,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        question_groups: prev.question_groups.filter((x) => x.id !== entityKey),
      });
    }

    case 'question': {
      const target = prev.questions.find((x) => x.id === entityKey);
      if (!target) return prev;
      const qg = prev.question_groups.find((g) => g.id === target.question_group_id);
      const plainTitle = stripHtmlToPlainText(target.title);
      const entry = buildTrashEntry(actor, {
        entity_type: 'question',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Pertanyaan',
        item_label: plainTitle || '(Pertanyaan Tanpa Judul)',
        parent_ref: target.question_group_id,
        parent_label: qg?.name || '',
        related_summary: `${target.type}${target.level ? ` · ${target.level}` : ''}`,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        questions: prev.questions.filter((x) => x.id !== entityKey),
      });
    }

    case 'assessment_group': {
      const target = prev.assessment_groups.find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'assessment_group',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Kelompok Penilaian',
        item_label: target.name,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        assessment_groups: prev.assessment_groups.filter((x) => x.id !== entityKey),
      });
    }

    case 'assessment_standard': {
      const target = prev.assessment_standards.find((x) => x.id === entityKey);
      if (!target) return prev;
      const ag = prev.assessment_groups.find((g) => g.id === target.assessment_group_id);
      const pos = prev.positions.find((p) => p.id === target.position_id);
      const empType = (target.employment_status || '').trim() || 'Semua Jenis';
      const scope = isAllYearsStandard(target) ? 'Semua Tahun' : `Tahun ${target.year}`;
      const entry = buildTrashEntry(actor, {
        entity_type: 'assessment_standard',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Standar Penilaian',
        item_label: `${ag?.name || target.assessment_group_id} · ${empType} · ${
          pos ? formatPositionLabel(pos) : target.position_id
        } (${scope})`,
        parent_ref: target.assessment_group_id,
        parent_label: ag?.name || '',
        related_summary: target.mode,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        assessment_standards: prev.assessment_standards.filter((x) => x.id !== entityKey),
      });
    }

    case 'assessment': {
      const target = prev.assessments.find((x) => x.id === entityKey);
      if (!target) return prev;
      const ag = prev.assessment_groups.find((g) => g.id === target.assessment_group_id);
      const entry = buildTrashEntry(actor, {
        entity_type: 'assessment',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Penilaian',
        item_label: `${target.name} (${target.initial})`,
        parent_ref: target.assessment_group_id,
        parent_label: ag?.name || '',
        related_summary: `${target.question_blocks.length} blok soal · ${target.assessor_rules.length} aturan penilai`,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        assessments: prev.assessments.filter((x) => x.id !== entityKey),
      });
    }

    case 'group_assessment': {
      const target = prev.group_assessments.find((x) => x.id === entityKey);
      if (!target) return prev;
      const entry = buildTrashEntry(actor, {
        entity_type: 'group_assessment',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Grup Asesment',
        item_label: target.name,
        related_summary: `${target.components.length} komponen · ${target.roadmap.length} bulan roadmap`,
        payload: { record: target },
      });
      return pushTrash(entry, {
        ...prev,
        group_assessments: prev.group_assessments.filter((x) => x.id !== entityKey),
      });
    }

    case 'scheduled_assessment': {
      const target = prev.scheduled_assessments.find((x) => x.id === entityKey);
      if (!target) return prev;
      const asm = prev.assessments.find((a) => a.id === target.assessment_id);
      const assignments = prev.assessment_assignments.filter(
        (a) => a.scheduled_assessment_id === target.id
      );
      const presenceEntries = prev.store_presence_entries.filter(
        (p) => p.scheduled_assessment_id === target.id
      );
      const emp = target.target_employee_nip
        ? prev.employees.find((e) => e.nip === target.target_employee_nip)
        : undefined;
      const entry = buildTrashEntry(actor, {
        entity_type: 'scheduled_assessment',
        record_scope: 'main',
        entity_key: target.id,
        module_name: 'Penilaian Terjadwal',
        item_label: `${asm?.name || target.assessment_id} · ${target.period_label}${
          target.stage_label ? ` (${target.stage_label})` : ''
        }`,
        parent_ref: target.assessment_id,
        parent_label: asm?.name || '',
        related_summary: `Termasuk ${assignments.length} tugas penilai & ${presenceEntries.length} catatan presensi`,
        payload: {
          record: target,
          assignments,
          presence_entries: presenceEntries,
        },
        store_id: target.target_store_id || target.mass_assessor_store_id || emp?.store_id,
        area_id: emp?.area_id,
      });
      return pushTrash(entry, {
        ...prev,
        scheduled_assessments: prev.scheduled_assessments.filter((x) => x.id !== entityKey),
        assessment_assignments: prev.assessment_assignments.filter(
          (a) => a.scheduled_assessment_id !== entityKey
        ),
        store_presence_entries: prev.store_presence_entries.filter(
          (p) => p.scheduled_assessment_id !== entityKey
        ),
      });
    }
  }
}

export type RestoreResult =
  | {
      ok: true;
      next: AppDatabaseState;
      auditMeta: AuditMutationMeta;
      message: string;
    }
  | {
      ok: false;
      errorTitle: string;
      errorMessage: string;
    };

export function restoreTrashRecord(
  prev: AppDatabaseState,
  entry: DeletedRecordEntry
): RestoreResult {
  const withoutTrash = (prev.deleted_records || []).filter((d) => d.id !== entry.id);
  const payload = entry.payload || {};

  const makeSuccess = (
    nextState: AppDatabaseState,
    message: string
  ): RestoreResult => ({
    ok: true,
    next: { ...nextState, deleted_records: withoutTrash },
    message,
    auditMeta: {
      module_name: entry.module_name,
      action_type: 'RESTORE',
      summary: `Memulihkan (Restore) ${entry.item_label} dari Data Terhapus`,
      before_data: { status_sebelum: 'Di Data Terhapus', deleted_at: entry.deleted_at },
      after_data: {
        status_sesudah: 'Aktif Kembali',
        item_label: entry.item_label,
        entity_type: entry.entity_type,
      },
      target_ref: entry.entity_key,
      store_id: entry.store_id,
      area_id: entry.area_id,
    },
  });

  switch (entry.entity_type) {
    case 'area': {
      const record = payload.record as Area | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Area tidak lengkap.' };
      }
      if (prev.areas.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: `Area "${entry.item_label}" sudah ada di daftar aktif.` };
      }
      return makeSuccess({ ...prev, areas: [...prev.areas, record] }, `Area "${entry.item_label}" dipulihkan.`);
    }

    case 'location_type': {
      const record = payload.record as LocationType | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Jenis Lokasi tidak lengkap.' };
      }
      if ((prev.location_types || []).some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: `Jenis Lokasi "${entry.item_label}" sudah ada di daftar aktif.` };
      }
      return makeSuccess(
        { ...prev, location_types: [...(prev.location_types || []), record] },
        `Jenis Lokasi "${entry.item_label}" dipulihkan.`
      );
    }

    case 'division': {
      const record = payload.record as Division | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Divisi tidak lengkap.' };
      }
      if (
        record.location_type_id &&
        !(prev.location_types || []).some((lt) => lt.id === record.location_type_id)
      ) {
        return {
          ok: false,
          errorTitle: 'Jenis Lokasi Induk Belum Aktif',
          errorMessage: 'Jenis Lokasi induk divisi ini masih berada di Data Terhapus atau telah dihapus permanen. Pulihkan Jenis Lokasi induknya terlebih dahulu.',
        };
      }
      if ((prev.divisions || []).some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: `Divisi "${entry.item_label}" sudah ada di daftar aktif.` };
      }
      return makeSuccess(
        { ...prev, divisions: [...(prev.divisions || []), record] },
        `Divisi "${entry.item_label}" dipulihkan.`
      );
    }

    case 'store': {
      const record = payload.record as Store | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Lokasi Penempatan tidak lengkap.' };
      }
      if (record.area_id && !prev.areas.some((a) => a.id === record.area_id)) {
        return {
          ok: false,
          errorTitle: 'Area Induk Belum Aktif',
          errorMessage: 'Area induk lokasi ini masih berada di Data Terhapus atau telah dihapus permanen. Pulihkan Area induknya terlebih dahulu.',
        };
      }
      if (
        record.location_type_id &&
        !(prev.location_types || []).some((lt) => lt.id === record.location_type_id)
      ) {
        return {
          ok: false,
          errorTitle: 'Jenis Lokasi Induk Belum Aktif',
          errorMessage: 'Jenis Lokasi induk lokasi ini masih berada di Data Terhapus atau telah dihapus permanen. Pulihkan Jenis Lokasi induknya terlebih dahulu.',
        };
      }
      if (prev.stores.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: `Lokasi Penempatan "${entry.item_label}" sudah ada di daftar aktif.` };
      }
      return makeSuccess({ ...prev, stores: [...prev.stores, record] }, `Lokasi Penempatan "${entry.item_label}" dipulihkan.`);
    }

    case 'position': {
      const record = payload.record as Position | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Posisi tidak lengkap.' };
      }
      if (
        record.division_id &&
        !(prev.divisions || []).some((d) => d.id === record.division_id)
      ) {
        return {
          ok: false,
          errorTitle: 'Divisi Induk Belum Aktif',
          errorMessage: 'Divisi induk posisi ini masih berada di Data Terhapus atau telah dihapus permanen. Pulihkan Divisi induknya terlebih dahulu.',
        };
      }
      if (prev.positions.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: `Posisi "${entry.item_label}" sudah ada di daftar aktif.` };
      }
      return makeSuccess({ ...prev, positions: [...prev.positions, record] }, `Posisi "${entry.item_label}" dipulihkan.`);
    }

    case 'employment_status': {
      const record = payload.record as EmploymentStatusConfig | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Status Karyawan tidak lengkap.' };
      }
      if (
        prev.employment_statuses.some(
          (x) =>
            x.id === record.id ||
            x.name.trim().toLowerCase() === record.name.trim().toLowerCase()
        )
      ) {
        return {
          ok: false,
          errorTitle: 'Status Duplikat',
          errorMessage: `Status Karyawan "${record.name}" sudah ada di daftar aktif.`,
        };
      }
      return makeSuccess(
        { ...prev, employment_statuses: [...prev.employment_statuses, record] },
        `Status Karyawan "${record.name}" dipulihkan.`
      );
    }

    case 'presence_rubric': {
      const record = payload.record as PresenceRubric | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Rubrik Presensi tidak lengkap.' };
      }
      if (prev.presence_rubrics.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Rubrik presensi sudah aktif.' };
      }
      return makeSuccess(
        { ...prev, presence_rubrics: [...prev.presence_rubrics, record] },
        `Rubrik Presensi "${record.name}" dipulihkan.`
      );
    }

    case 'employee': {
      const record = payload.record as Employee | undefined;
      const handlingStores = Array.isArray(payload.handling_stores)
        ? (payload.handling_stores as EmployeeHandlingStore[])
        : [];
      const roleTracks = Array.isArray(payload.role_tracks)
        ? (payload.role_tracks as EmployeeRoleTrack[])
        : [];
      if (!record?.nip) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Karyawan tidak lengkap.' };
      }
      if (prev.employees.some((e) => e.nip === record.nip)) {
        return {
          ok: false,
          errorTitle: 'NIP Sudah Aktif',
          errorMessage: `NIP ${record.nip} sudah digunakan oleh karyawan aktif.`,
        };
      }
      if (
        record.email &&
        prev.employees.some(
          (e) => e.email.trim().toLowerCase() === record.email.trim().toLowerCase()
        )
      ) {
        return {
          ok: false,
          errorTitle: 'Email Sudah Aktif',
          errorMessage: `Email ${record.email} sudah digunakan oleh karyawan aktif.`,
        };
      }
      if (record.store_id && !prev.stores.some((s) => s.id === record.store_id)) {
        return {
          ok: false,
          errorTitle: 'Toko Penempatan Belum Aktif',
          errorMessage: 'Toko penempatan karyawan ini masih berada di Data Terhapus. Pulihkan Toko tersebut terlebih dahulu.',
        };
      }
      if (record.position_id && !prev.positions.some((p) => p.id === record.position_id)) {
        return {
          ok: false,
          errorTitle: 'Posisi Belum Aktif',
          errorMessage: 'Posisi karyawan ini masih berada di Data Terhapus. Pulihkan Posisi tersebut terlebih dahulu.',
        };
      }
      const validHandling = handlingStores.filter((h) =>
        prev.stores.some((s) => s.id === h.store_id)
      );
      const existingTrackIds = new Set((prev.employee_role_tracks || []).map((t) => t.id));
      const restoredTracks = roleTracks.filter((t) => !existingTrackIds.has(t.id));
      return makeSuccess(
        {
          ...prev,
          employees: [record, ...prev.employees],
          employee_handling_stores: [
            ...prev.employee_handling_stores,
            ...validHandling,
          ],
          employee_role_tracks: [
            ...(prev.employee_role_tracks || []),
            ...restoredTracks,
          ],
        },
        `Karyawan "${entry.item_label}" dipulihkan.`
      );
    }

    case 'answer_option': {
      const record = payload.record as AnswerOption | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Pilihan Jawaban tidak lengkap.' };
      }
      if (prev.answer_options.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Pilihan jawaban sudah aktif.' };
      }
      return makeSuccess(
        { ...prev, answer_options: [...prev.answer_options, record] },
        `Pilihan Jawaban "${record.description}" dipulihkan.`
      );
    }

    case 'question_group': {
      const record = payload.record as QuestionGroup | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Kelompok Pertanyaan tidak lengkap.' };
      }
      if (prev.question_groups.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Kelompok Pertanyaan sudah aktif.' };
      }
      return makeSuccess(
        { ...prev, question_groups: [...prev.question_groups, record] },
        `Kelompok Pertanyaan "${record.name}" dipulihkan.`
      );
    }

    case 'question': {
      const record = payload.record as Question | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Pertanyaan tidak lengkap.' };
      }
      if (
        record.question_group_id &&
        !prev.question_groups.some((g) => g.id === record.question_group_id)
      ) {
        return {
          ok: false,
          errorTitle: 'Kelompok Pertanyaan Induk Belum Aktif',
          errorMessage: 'Kelompok Pertanyaan induk untuk soal ini masih berada di Data Terhapus. Pulihkan kelompoknya terlebih dahulu.',
        };
      }
      if (prev.questions.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Pertanyaan sudah aktif.' };
      }
      return makeSuccess(
        { ...prev, questions: [record, ...prev.questions] },
        `Pertanyaan "${entry.item_label}" dipulihkan.`
      );
    }

    case 'assessment_group': {
      const record = payload.record as AssessmentGroup | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Kelompok Penilaian tidak lengkap.' };
      }
      if (prev.assessment_groups.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Kelompok Penilaian sudah aktif.' };
      }
      return makeSuccess(
        { ...prev, assessment_groups: [...prev.assessment_groups, record] },
        `Kelompok Penilaian "${record.name}" dipulihkan.`
      );
    }

    case 'assessment_standard': {
      const record = payload.record as AssessmentStandard | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Standar Penilaian tidak lengkap.' };
      }
      if (!prev.assessment_groups.some((g) => g.id === record.assessment_group_id)) {
        return {
          ok: false,
          errorTitle: 'Kelompok Penilaian Belum Aktif',
          errorMessage: 'Kelompok Penilaian untuk standar ini masih di Data Terhapus. Pulihkan terlebih dahulu.',
        };
      }
      if (!prev.positions.some((p) => p.id === record.position_id)) {
        return {
          ok: false,
          errorTitle: 'Posisi Belum Aktif',
          errorMessage: 'Posisi untuk standar ini masih di Data Terhapus. Pulihkan terlebih dahulu.',
        };
      }
      const empKey = (record.employment_status || '').trim().toLowerCase();
      const duplicate = prev.assessment_standards.find((s) => {
        if (s.assessment_group_id !== record.assessment_group_id) return false;
        if (s.position_id !== record.position_id) return false;
        if ((s.employment_status || '').trim().toLowerCase() !== empKey) return false;
        if (isAllYearsStandard(record)) return isAllYearsStandard(s);
        return !isAllYearsStandard(s) && s.year === record.year;
      });
      if (duplicate) {
        return {
          ok: false,
          errorTitle: 'Standar Bentrok / Sudah Ada',
          errorMessage: 'Sudah ada standar aktif dengan kombinasi Kelompok, Jenis Karyawan, Posisi, dan Cakupan Tahun yang sama.',
        };
      }
      return makeSuccess(
        { ...prev, assessment_standards: [record, ...prev.assessment_standards] },
        `Standar Penilaian "${entry.item_label}" dipulihkan.`
      );
    }

    case 'assessment': {
      const record = payload.record as Assessment | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Instrumen Penilaian tidak lengkap.' };
      }
      if (
        record.assessment_group_id &&
        !prev.assessment_groups.some((g) => g.id === record.assessment_group_id)
      ) {
        return {
          ok: false,
          errorTitle: 'Kelompok Penilaian Induk Belum Aktif',
          errorMessage: 'Kelompok Penilaian untuk instrumen ini masih di Data Terhapus. Pulihkan terlebih dahulu.',
        };
      }
      if (prev.assessments.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Instrumen Penilaian sudah aktif.' };
      }
      return makeSuccess(
        { ...prev, assessments: [record, ...prev.assessments] },
        `Instrumen Penilaian "${entry.item_label}" dipulihkan.`
      );
    }

    case 'group_assessment': {
      const record = payload.record as GroupAssessment | undefined;
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Grup Asesment tidak lengkap.' };
      }
      if (prev.group_assessments.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Grup Asesment sudah aktif.' };
      }
      return makeSuccess(
        { ...prev, group_assessments: [record, ...prev.group_assessments] },
        `Grup Asesment "${record.name}" dipulihkan.`
      );
    }

    case 'scheduled_assessment': {
      const record = payload.record as ScheduledAssessment | undefined;
      const assignments = Array.isArray(payload.assignments)
        ? (payload.assignments as AssessmentAssignment[])
        : [];
      const presenceEntries = Array.isArray(payload.presence_entries)
        ? (payload.presence_entries as StorePresenceEntry[])
        : [];
      if (!record?.id) {
        return { ok: false, errorTitle: 'Payload Tidak Valid', errorMessage: 'Data Penilaian Terjadwal tidak lengkap.' };
      }
      if (
        record.assessment_id &&
        !prev.assessments.some((a) => a.id === record.assessment_id)
      ) {
        return {
          ok: false,
          errorTitle: 'Instrumen Penilaian Belum Aktif',
          errorMessage: 'Instrumen Penilaian induk untuk jadwal ini masih di Data Terhapus. Pulihkan instrumen tersebut terlebih dahulu.',
        };
      }
      if (prev.scheduled_assessments.some((x) => x.id === record.id)) {
        return { ok: false, errorTitle: 'Sudah Ada', errorMessage: 'Jadwal penilaian sudah aktif.' };
      }
      return makeSuccess(
        {
          ...prev,
          scheduled_assessments: [record, ...prev.scheduled_assessments],
          assessment_assignments: [...prev.assessment_assignments, ...assignments],
          store_presence_entries: [...prev.store_presence_entries, ...presenceEntries],
        },
        `Jadwal Penilaian "${entry.item_label}" beserta ${assignments.length} tugas penilai dipulihkan.`
      );
    }

    // Sub-item restorations
    case 'assessment_stage_option': {
      const stageVal = String(payload.value ?? '');
      const parent = prev.assessments.find((a) => a.id === entry.parent_ref);
      if (!parent) {
        return {
          ok: false,
          errorTitle: 'Instrumen Induk Tidak Ditemukan',
          errorMessage: `Instrumen "${entry.parent_label || entry.parent_ref}" masih berada di Data Terhapus atau sudah dihapus permanen.`,
        };
      }
      const existingStages = parent.stage_options || [];
      const nextStages = existingStages.includes(stageVal)
        ? existingStages
        : [...existingStages, stageVal];
      return makeSuccess(
        {
          ...prev,
          assessments: prev.assessments.map((a) =>
            a.id === parent.id ? { ...a, stage_options: nextStages } : a
          ),
        },
        `Tahap "${stageVal}" dipulihkan ke instrumen "${parent.name}".`
      );
    }

    case 'assessment_question_block': {
      const block = payload.record as AssessmentQuestionBlock | undefined;
      const parent = prev.assessments.find((a) => a.id === entry.parent_ref);
      if (!block?.id || !parent) {
        return {
          ok: false,
          errorTitle: 'Instrumen Induk Tidak Ditemukan',
          errorMessage: `Instrumen "${entry.parent_label || entry.parent_ref}" masih berada di Data Terhapus atau sudah dihapus permanen.`,
        };
      }
      const exists = parent.question_blocks.some((b) => b.id === block.id);
      return makeSuccess(
        {
          ...prev,
          assessments: prev.assessments.map((a) =>
            a.id === parent.id
              ? {
                  ...a,
                  question_blocks: exists
                    ? a.question_blocks
                    : [...a.question_blocks, block],
                }
              : a
          ),
        },
        `Blok Soal "${entry.item_label}" dipulihkan ke instrumen "${parent.name}".`
      );
    }

    case 'assessment_assessor_rule': {
      const rule = payload.record as AssessorCompositionRule | undefined;
      const parent = prev.assessments.find((a) => a.id === entry.parent_ref);
      if (!rule?.id || !parent) {
        return {
          ok: false,
          errorTitle: 'Instrumen Induk Tidak Ditemukan',
          errorMessage: `Instrumen "${entry.parent_label || entry.parent_ref}" masih berada di Data Terhapus atau sudah dihapus permanen.`,
        };
      }
      const exists = parent.assessor_rules.some((r) => r.id === rule.id);
      return makeSuccess(
        {
          ...prev,
          assessments: prev.assessments.map((a) =>
            a.id === parent.id
              ? {
                  ...a,
                  assessor_rules: exists ? a.assessor_rules : [...a.assessor_rules, rule],
                }
              : a
          ),
        },
        `Aturan Penilai "${entry.item_label}" dipulihkan ke instrumen "${parent.name}".`
      );
    }

    case 'question_custom_option': {
      const opt = payload.record as QuestionCustomOption | undefined;
      const parent = prev.questions.find((q) => q.id === entry.parent_ref);
      if (!opt?.id || !parent) {
        return {
          ok: false,
          errorTitle: 'Pertanyaan Induk Tidak Ditemukan',
          errorMessage: `Pertanyaan "${entry.parent_label || entry.parent_ref}" masih berada di Data Terhapus atau sudah dihapus permanen.`,
        };
      }
      const existing = parent.custom_options || [];
      const exists = existing.some((o) => o.id === opt.id);
      return makeSuccess(
        {
          ...prev,
          questions: prev.questions.map((q) =>
            q.id === parent.id
              ? { ...q, custom_options: exists ? existing : [...existing, opt] }
              : q
          ),
        },
        `Opsi Jawaban Manual "${entry.item_label}" dipulihkan.`
      );
    }

    case 'assessment_standard_interval': {
      const interval = payload.record as StandardInterval | undefined;
      const parent = prev.assessment_standards.find((s) => s.id === entry.parent_ref);
      if (!interval?.id || !parent) {
        return {
          ok: false,
          errorTitle: 'Standar Induk Tidak Ditemukan',
          errorMessage: `Standar "${entry.parent_label || entry.parent_ref}" masih berada di Data Terhapus atau sudah dihapus permanen.`,
        };
      }
      const exists = parent.intervals.some((iv) => iv.id === interval.id);
      return makeSuccess(
        {
          ...prev,
          assessment_standards: prev.assessment_standards.map((s) =>
            s.id === parent.id
              ? {
                  ...s,
                  intervals: exists ? s.intervals : [...s.intervals, interval],
                }
              : s
          ),
        },
        `Interval "${entry.item_label}" dipulihkan ke standar.`
      );
    }

    case 'group_assessment_component': {
      const comp = payload.record as GroupAssessmentComponent | undefined;
      const parent = prev.group_assessments.find((g) => g.id === entry.parent_ref);
      if (!comp?.id || !parent) {
        return {
          ok: false,
          errorTitle: 'Grup Asesment Induk Tidak Ditemukan',
          errorMessage: `Grup Asesment "${entry.parent_label || entry.parent_ref}" masih berada di Data Terhapus atau sudah dihapus permanen.`,
        };
      }
      const exists = parent.components.some((c) => c.id === comp.id);
      return makeSuccess(
        {
          ...prev,
          group_assessments: prev.group_assessments.map((g) =>
            g.id === parent.id
              ? {
                  ...g,
                  components: exists ? g.components : [...g.components, comp],
                }
              : g
          ),
        },
        `Komponen "${entry.item_label}" dipulihkan ke Grup Asesment "${parent.name}".`
      );
    }

    case 'employee_role_track': {
      const track = payload.record as EmployeeRoleTrack | undefined;
      const parentNip = track?.employee_nip || entry.parent_ref;
      const parentEmp = prev.employees.find((e) => e.nip === parentNip);
      if (!track?.id || !parentEmp) {
        return {
          ok: false,
          errorTitle: 'Karyawan Induk Tidak Ditemukan',
          errorMessage: `Karyawan "${entry.parent_label || parentNip}" masih berada di Data Terhapus atau sudah dihapus permanen.`,
        };
      }
      const existing = prev.employee_role_tracks || [];
      const exists = existing.some((t) => t.id === track.id);
      return makeSuccess(
        {
          ...prev,
          employee_role_tracks: exists ? existing : [...existing, track],
        },
        `Riwayat Track Record "${entry.item_label}" dipulihkan untuk ${parentEmp.name}.`
      );
    }
  }
}

export function permanentlyDeleteTrashRecord(
  prev: AppDatabaseState,
  entry: DeletedRecordEntry
): { next: AppDatabaseState; auditMeta: AuditMutationMeta } {
  return {
    next: {
      ...prev,
      deleted_records: (prev.deleted_records || []).filter((d) => d.id !== entry.id),
    },
    auditMeta: {
      module_name: entry.module_name,
      action_type: 'PERMANENT_DELETE',
      summary: `Menghapus permanen ${entry.item_label}${
        entry.parent_label ? ` (induk: ${entry.parent_label})` : ''
      }`,
      before_data: {
        item_label: entry.item_label,
        entity_type: entry.entity_type,
        record_scope: entry.record_scope,
        related_summary: entry.related_summary || '-',
        deleted_at: entry.deleted_at,
      },
      after_data: { status: 'Dihapus Permanen dari Database' },
      target_ref: entry.entity_key,
      store_id: entry.store_id,
      area_id: entry.area_id,
    },
  };
}

export function softDeleteQuestionsInGroup(
  prev: AppDatabaseState,
  groupId: string,
  actor: Employee | null
): {
  next: AppDatabaseState;
  count: number;
  groupName: string;
  auditMeta: AuditMutationMeta | null;
} {
  const qg = prev.question_groups.find((g) => g.id === groupId);
  const targets = prev.questions.filter((q) => q.question_group_id === groupId);
  const groupName = qg?.name || '';

  if (targets.length === 0) {
    return { next: prev, count: 0, groupName, auditMeta: null };
  }

  const targetIds = new Set(targets.map((q) => q.id));
  const trashEntries = targets.map((target) => {
    const plainTitle = stripHtmlToPlainText(target.title);
    return buildTrashEntry(actor, {
      entity_type: 'question',
      record_scope: 'main',
      entity_key: target.id,
      module_name: 'Pertanyaan',
      item_label: plainTitle || '(Pertanyaan Tanpa Judul)',
      parent_ref: target.question_group_id,
      parent_label: groupName,
      related_summary: `${target.type}${target.level ? ` · ${target.level}` : ''}`,
      payload: { record: target },
    });
  });

  const next: AppDatabaseState = {
    ...prev,
    questions: prev.questions.filter((q) => !targetIds.has(q.id)),
    deleted_records: [...trashEntries, ...(prev.deleted_records || [])],
  };

  const auditMeta: AuditMutationMeta = {
    module_name: 'Pertanyaan',
    action_type: 'DELETE',
    summary: `Mengosongkan ${targets.length} pertanyaan dari kelompok "${groupName || groupId}" (dipindahkan ke Data Terhapus)`,
    before_data: {
      kelompok: groupName || groupId,
      jumlah_soal: targets.length,
    },
    after_data: {
      kelompok: groupName || groupId,
      jumlah_soal: 0,
      status: 'Dipindahkan ke Data Terhapus',
    },
    target_ref: groupId,
  };

  return {
    next,
    count: targets.length,
    groupName,
    auditMeta,
  };
}

export function permanentlyDeleteTrashRecordsBatch(
  prev: AppDatabaseState,
  entries: DeletedRecordEntry[]
): {
  next: AppDatabaseState;
  count: number;
  auditMeta: AuditMutationMeta[];
} {
  if (entries.length === 0) {
    return { next: prev, count: 0, auditMeta: [] };
  }

  const idSet = new Set(entries.map((e) => e.id));
  const existingToDelete = (prev.deleted_records || []).filter((d) => idSet.has(d.id));
  const deleteIdSet = new Set(existingToDelete.map((d) => d.id));

  if (existingToDelete.length === 0) {
    return { next: prev, count: 0, auditMeta: [] };
  }

  const auditMeta: AuditMutationMeta[] = existingToDelete.map((entry) => ({
    module_name: entry.module_name,
    action_type: 'PERMANENT_DELETE',
    summary: `Menghapus permanen (massal) ${entry.item_label}${
      entry.parent_label ? ` (induk: ${entry.parent_label})` : ''
    }`,
    before_data: {
      item_label: entry.item_label,
      entity_type: entry.entity_type,
      record_scope: entry.record_scope,
      related_summary: entry.related_summary || '-',
      deleted_at: entry.deleted_at,
    },
    after_data: { status: 'Dihapus Permanen dari Database' },
    target_ref: entry.entity_key,
    store_id: entry.store_id,
    area_id: entry.area_id,
  }));

  return {
    next: {
      ...prev,
      deleted_records: (prev.deleted_records || []).filter((d) => !deleteIdSet.has(d.id)),
    },
    count: existingToDelete.length,
    auditMeta,
  };
}

