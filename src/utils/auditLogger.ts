import type {
  ActivityActionType,
  ActivityLogEntry,
  AppDatabaseState,
  AuditMutationMeta,
  Employee,
} from '../types';
import {
  formatAreaLabel,
  formatDivisionLabel,
  formatLocationTypeLabel,
  formatPositionLabel,
  formatStoreLabel,
} from './formatters';
import { stripHtmlToPlainText } from './richText';
import { newUuid } from './uuid';

function resolveLocationContext(
  db: AppDatabaseState,
  storeId?: string,
  areaId?: string
): {
  store_id: string;
  store_label: string;
  area_id: string;
  area_label: string;
} {
  const store = storeId ? db.stores.find((s) => s.id === storeId) : undefined;
  const resolvedAreaId = store
    ? (store.area_id || '').trim()
    : (areaId || '').trim();
  const area = resolvedAreaId
    ? db.areas.find((a) => a.id === resolvedAreaId)
    : undefined;
  return {
    store_id: store?.id || storeId || '',
    store_label: store ? formatStoreLabel(store) : '',
    area_id: area?.id || resolvedAreaId || '',
    area_label: area ? formatAreaLabel(area) : '',
  };
}

function summarizeChangedFields(
  prevObj: Record<string, unknown>,
  nextObj: Record<string, unknown>,
  ignoredKeys: string[] = []
): {
  changedKeys: string[];
  beforeData: Record<string, unknown>;
  afterData: Record<string, unknown>;
} {
  const beforeData: Record<string, unknown> = {};
  const afterData: Record<string, unknown> = {};
  const changedKeys: string[] = [];

  const allKeys = Array.from(
    new Set([...Object.keys(prevObj), ...Object.keys(nextObj)])
  );
  for (const key of allKeys) {
    if (ignoredKeys.includes(key)) continue;
    const oldVal = prevObj[key];
    const newVal = nextObj[key];
    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      changedKeys.push(key);
      beforeData[key] = oldVal ?? null;
      afterData[key] = newVal ?? null;
    }
  }

  return { changedKeys, beforeData, afterData };
}

function makeBaseEntry(
  actor: Employee | null,
  db: AppDatabaseState,
  fields: {
    module_name: string;
    action_type: ActivityActionType | string;
    summary: string;
    before_data?: Record<string, unknown> | null;
    after_data?: Record<string, unknown> | null;
    target_ref?: string;
    store_id?: string;
    area_id?: string;
  }
): ActivityLogEntry {
  const loc = resolveLocationContext(
    db,
    fields.store_id ?? actor?.store_id,
    fields.area_id ?? actor?.area_id
  );
  return {
    id: newUuid(),
    occurred_at: new Date().toISOString(),
    actor_nip: actor?.nip || 'SYSTEM',
    actor_name: actor?.name || 'Sistem',
    actor_role: actor?.role || 'SuperAdmin',
    module_name: fields.module_name,
    action_type: fields.action_type,
    summary: fields.summary,
    before_data: fields.before_data ?? null,
    after_data: fields.after_data ?? null,
    target_ref: fields.target_ref || '',
    store_id: loc.store_id,
    store_label: loc.store_label,
    area_id: loc.area_id,
    area_label: loc.area_label,
  };
}

function diffCollection<T>(
  prevArr: T[],
  nextArr: T[],
  getKey: (item: T) => string,
  onCreated: (item: T) => ActivityLogEntry | null,
  onUpdated: (oldItem: T, newItem: T) => ActivityLogEntry | null,
  onDeleted: (item: T) => ActivityLogEntry | null
): ActivityLogEntry[] {
  const logs: ActivityLogEntry[] = [];
  const prevMap = new Map<string, T>();
  for (const item of prevArr) {
    prevMap.set(getKey(item), item);
  }
  const nextMap = new Map<string, T>();
  for (const item of nextArr) {
    nextMap.set(getKey(item), item);
  }

  for (const [key, item] of nextMap.entries()) {
    const old = prevMap.get(key);
    if (!old) {
      const entry = onCreated(item);
      if (entry) logs.push(entry);
    } else if (JSON.stringify(old) !== JSON.stringify(item)) {
      const entry = onUpdated(old, item);
      if (entry) logs.push(entry);
    }
  }

  for (const [key, old] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      const entry = onDeleted(old);
      if (entry) logs.push(entry);
    }
  }

  return logs;
}

export function buildAutoAuditLogs(
  prev: AppDatabaseState,
  next: AppDatabaseState,
  actor: Employee | null,
  explicitMeta?: AuditMutationMeta | AuditMutationMeta[]
): ActivityLogEntry[] {
  if (explicitMeta) {
    const metaList = Array.isArray(explicitMeta) ? explicitMeta : [explicitMeta];
    return metaList
      .filter((m) => Boolean(m.summary))
      .map((m) =>
        makeBaseEntry(actor, next, {
          module_name: m.module_name || 'Sistem',
          action_type: m.action_type || 'UPDATE',
          summary: m.summary || 'Perubahan data sistem',
          before_data: m.before_data,
          after_data: m.after_data,
          target_ref: m.target_ref,
          store_id: m.store_id,
          area_id: m.area_id,
        })
      );
  }

  const logs: ActivityLogEntry[] = [];

  // 1. Areas
  logs.push(
    ...diffCollection(
      prev.areas,
      next.areas,
      (x) => x.id,
      (a) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Area',
          action_type: 'CREATE',
          summary: `Menambahkan Area ${formatAreaLabel(a)}`,
          after_data: { code: a.code, name: a.name, description: a.description },
          target_ref: a.id,
          area_id: a.id,
        }),
      (oldA, newA) => {
        const diff = summarizeChangedFields(
          oldA as unknown as Record<string, unknown>,
          newA as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Area',
          action_type: 'UPDATE',
          summary: `Mengubah Area ${formatAreaLabel(newA)} (${diff.changedKeys.join(', ')})`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newA.id,
          area_id: newA.id,
        });
      },
      (a) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Konfigurasi · Area',
          action_type: 'DELETE',
          summary: `Menghapus Area ${formatAreaLabel(a)} (dipindah ke Data Terhapus)`,
          before_data: { code: a.code, name: a.name },
          target_ref: a.id,
          area_id: a.id,
        })
    )
  );

  // 1b. Location Types
  logs.push(
    ...diffCollection(
      prev.location_types || [],
      next.location_types || [],
      (x) => x.id,
      (lt) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Jenis Lokasi',
          action_type: 'CREATE',
          summary: `Menambahkan Jenis Lokasi ${formatLocationTypeLabel(lt)}`,
          after_data: { code: lt.code, name: lt.name, description: lt.description },
          target_ref: lt.id,
        }),
      (oldLt, newLt) => {
        const diff = summarizeChangedFields(
          oldLt as unknown as Record<string, unknown>,
          newLt as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Jenis Lokasi',
          action_type: 'UPDATE',
          summary: `Mengubah Jenis Lokasi ${formatLocationTypeLabel(newLt)} (${diff.changedKeys.join(', ')})`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newLt.id,
        });
      },
      (lt) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Konfigurasi · Jenis Lokasi',
          action_type: 'DELETE',
          summary: `Menghapus Jenis Lokasi ${formatLocationTypeLabel(lt)} (dipindah ke Data Terhapus)`,
          before_data: { code: lt.code, name: lt.name },
          target_ref: lt.id,
        })
    )
  );

  // 1c. Divisions
  logs.push(
    ...diffCollection(
      prev.divisions || [],
      next.divisions || [],
      (x) => x.id,
      (d) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Divisi',
          action_type: 'CREATE',
          summary: `Menambahkan Divisi ${formatDivisionLabel(d)}`,
          after_data: {
            code: d.code,
            name: d.name,
            location_type_id: d.location_type_id || null,
            description: d.description,
          },
          target_ref: d.id,
        }),
      (oldD, newD) => {
        const diff = summarizeChangedFields(
          oldD as unknown as Record<string, unknown>,
          newD as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Divisi',
          action_type: 'UPDATE',
          summary: `Mengubah Divisi ${formatDivisionLabel(newD)} (${diff.changedKeys.join(', ')})`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newD.id,
        });
      },
      (d) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Konfigurasi · Divisi',
          action_type: 'DELETE',
          summary: `Menghapus Divisi ${formatDivisionLabel(d)} (dipindah ke Data Terhapus)`,
          before_data: { code: d.code, name: d.name, location_type_id: d.location_type_id || null },
          target_ref: d.id,
        })
    )
  );

  // 2. Stores (Lokasi Penempatan)
  logs.push(
    ...diffCollection(
      prev.stores,
      next.stores,
      (x) => x.id,
      (s) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Lokasi Penempatan',
          action_type: 'CREATE',
          summary: `Menambahkan Lokasi Penempatan ${formatStoreLabel(s)}`,
          after_data: {
            code: s.code,
            name: s.name,
            area_id: (s.area_id || '').trim() || null,
            location_type_id: s.location_type_id || null,
          },
          target_ref: s.id,
          store_id: s.id,
          area_id: (s.area_id || '').trim(),
        }),
      (oldS, newS) => {
        const diff = summarizeChangedFields(
          oldS as unknown as Record<string, unknown>,
          newS as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Lokasi Penempatan',
          action_type: 'UPDATE',
          summary: `Mengubah Lokasi Penempatan ${formatStoreLabel(newS)} (${diff.changedKeys.join(', ')})`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newS.id,
          store_id: newS.id,
          area_id: newS.area_id,
        });
      },
      (s) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Konfigurasi · Lokasi Penempatan',
          action_type: 'DELETE',
          summary: `Menghapus Lokasi Penempatan ${formatStoreLabel(s)} (dipindah ke Data Terhapus)`,
          before_data: { code: s.code, name: s.name },
          target_ref: s.id,
          store_id: s.id,
          area_id: s.area_id,
        })
    )
  );

  // 3. Positions
  logs.push(
    ...diffCollection(
      prev.positions,
      next.positions,
      (x) => x.id,
      (p) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Posisi',
          action_type: 'CREATE',
          summary: `Menambahkan Posisi ${formatPositionLabel(p)}`,
          after_data: { code: p.code, name: p.name, division_id: p.division_id || null },
          target_ref: p.id,
        }),
      (oldP, newP) => {
        const diff = summarizeChangedFields(
          oldP as unknown as Record<string, unknown>,
          newP as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Posisi',
          action_type: 'UPDATE',
          summary: `Mengubah Posisi ${formatPositionLabel(newP)}`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newP.id,
        });
      },
      (p) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Konfigurasi · Posisi',
          action_type: 'DELETE',
          summary: `Menghapus Posisi ${formatPositionLabel(p)} (dipindah ke Data Terhapus)`,
          before_data: { code: p.code, name: p.name },
          target_ref: p.id,
        })
    )
  );

  // 4. Employment Statuses
  logs.push(
    ...diffCollection(
      prev.employment_statuses,
      next.employment_statuses,
      (x) => x.id,
      (es) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Status Karyawan',
          action_type: 'CREATE',
          summary: `Menambahkan Status Karyawan "${es.name}"`,
          after_data: { name: es.name, description: es.description },
          target_ref: es.id,
        }),
      (oldEs, newEs) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Status Karyawan',
          action_type: 'UPDATE',
          summary: `Mengubah Status Karyawan "${oldEs.name}" menjadi "${newEs.name}"`,
          before_data: { name: oldEs.name, description: oldEs.description },
          after_data: { name: newEs.name, description: newEs.description },
          target_ref: newEs.id,
        }),
      (es) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Konfigurasi · Status Karyawan',
          action_type: 'DELETE',
          summary: `Menghapus Status Karyawan "${es.name}" (dipindah ke Data Terhapus)`,
          before_data: { name: es.name },
          target_ref: es.id,
        })
    )
  );

  // 5. Employees (detects Store Transfer & general edits)
  logs.push(
    ...diffCollection(
      prev.employees,
      next.employees,
      (x) => x.nip,
      (emp) =>
        makeBaseEntry(actor, next, {
          module_name: 'Karyawan',
          action_type: 'CREATE',
          summary: `Menambahkan karyawan baru ${emp.name} (NIP ${emp.nip}) · Role ${emp.role}`,
          after_data: {
            nip: emp.nip,
            name: emp.name,
            role: emp.role,
            employment_status: emp.employment_status,
            is_active: emp.is_active,
            can_be_assessed: emp.can_be_assessed !== false,
            can_assess: emp.can_assess !== false,
            store: formatStoreLabel(next.stores.find((s) => s.id === emp.store_id), emp.store_id),
            ...(emp.assessment_store_id && emp.assessment_store_id !== emp.store_id
              ? {
                  assessment_store: formatStoreLabel(
                    next.stores.find((s) => s.id === emp.assessment_store_id),
                    emp.assessment_store_id
                  ),
                  assessment_store_until: emp.assessment_store_until || 'Manual',
                }
              : {}),
            position: formatPositionLabel(
              next.positions.find((p) => p.id === emp.position_id),
              emp.position_id
            ),
          },
          target_ref: emp.nip,
          store_id: emp.store_id,
          area_id: emp.area_id,
        }),
      (oldEmp, newEmp) => {
        const diff = summarizeChangedFields(
          oldEmp as unknown as Record<string, unknown>,
          newEmp as unknown as Record<string, unknown>,
          ['custom_password']
        );
        const storeChanged = oldEmp.store_id !== newEmp.store_id;
        const oldStoreLabel = formatStoreLabel(
          next.stores.find((s) => s.id === oldEmp.store_id),
          oldEmp.store_id
        );
        const newStoreLabel = formatStoreLabel(
          next.stores.find((s) => s.id === newEmp.store_id),
          newEmp.store_id
        );
        if (storeChanged) {
          diff.beforeData.store_label = oldStoreLabel;
          diff.afterData.store_label = newStoreLabel;
        }
        return makeBaseEntry(actor, next, {
          module_name: 'Karyawan',
          action_type: storeChanged ? 'MUTASI_TOKO' : 'UPDATE',
          summary: storeChanged
            ? `Mutasi toko ${newEmp.name} (NIP ${newEmp.nip}): ${oldStoreLabel} -> ${newStoreLabel}`
            : `Mengubah data karyawan ${newEmp.name} (NIP ${newEmp.nip}) [${diff.changedKeys.join(', ')}]`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newEmp.nip,
          store_id: newEmp.store_id,
          area_id: newEmp.area_id,
        });
      },
      (emp) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Karyawan',
          action_type: 'DELETE',
          summary: `Menghapus karyawan ${emp.name} (NIP ${emp.nip}) (dipindah ke Data Terhapus)`,
          before_data: { nip: emp.nip, name: emp.name },
          target_ref: emp.nip,
          store_id: emp.store_id,
          area_id: emp.area_id,
        })
    )
  );

  // 6. Handling Store changes (when edited without employee record changing)
  const prevHandlingStr = JSON.stringify(
    prev.employee_handling_stores.map((h) => `${h.employee_nip}:${h.store_id}`).sort()
  );
  const nextHandlingStr = JSON.stringify(
    next.employee_handling_stores.map((h) => `${h.employee_nip}:${h.store_id}`).sort()
  );
  if (prevHandlingStr !== nextHandlingStr) {
    const affectedNips = Array.from(
      new Set([
        ...prev.employee_handling_stores.map((h) => h.employee_nip),
        ...next.employee_handling_stores.map((h) => h.employee_nip),
      ])
    );
    for (const nip of affectedNips) {
      const prevIds = prev.employee_handling_stores
        .filter((h) => h.employee_nip === nip)
        .map((h) => h.store_id)
        .sort();
      const nextIds = next.employee_handling_stores
        .filter((h) => h.employee_nip === nip)
        .map((h) => h.store_id)
        .sort();
      if (JSON.stringify(prevIds) !== JSON.stringify(nextIds)) {
        const emp = next.employees.find((e) => e.nip === nip);
        const toLabels = (ids: string[]) =>
          ids.map((id) => formatStoreLabel(next.stores.find((s) => s.id === id), id));
        logs.push(
          makeBaseEntry(actor, next, {
            module_name: 'Karyawan · Handling Toko',
            action_type: 'UPDATE',
            summary: `Memperbarui Toko Handling untuk ${emp?.name || nip} (NIP ${nip})`,
            before_data: { handling_stores: toLabels(prevIds) },
            after_data: { handling_stores: toLabels(nextIds) },
            target_ref: nip,
            store_id: emp?.store_id,
            area_id: emp?.area_id,
          })
        );
      }
    }
  }

  // 6b. Employee Role Tracks (Riwayat Peran & Posisi)
  logs.push(
    ...diffCollection(
      prev.employee_role_tracks || [],
      next.employee_role_tracks || [],
      (x) => x.id,
      (tr) => {
        const emp = next.employees.find((e) => e.nip === tr.employee_nip);
        const pos = tr.position_id
          ? next.positions.find((p) => p.id === tr.position_id)
          : undefined;
        return makeBaseEntry(actor, next, {
          module_name: 'Karyawan · Track Record',
          action_type: 'CREATE',
          summary: `Menambah Track Record ${emp?.name || tr.employee_nip}: ${tr.employment_status}${pos ? ` (${formatPositionLabel(pos)})` : ''} mulai ${tr.start_date}`,
          after_data: {
            track_category: tr.track_category,
            employment_status: tr.employment_status,
            position: pos ? formatPositionLabel(pos) : '',
            start_date: tr.start_date,
            end_date: tr.end_date || 'Masih Berlangsung',
          },
          target_ref: tr.employee_nip,
          store_id: tr.store_id || emp?.store_id,
          area_id: emp?.area_id,
        });
      },
      (oldTr, newTr) => {
        const emp = next.employees.find((e) => e.nip === newTr.employee_nip);
        const diff = summarizeChangedFields(
          oldTr as unknown as Record<string, unknown>,
          newTr as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Karyawan · Track Record',
          action_type: 'UPDATE',
          summary: `Memperbarui Track Record ${emp?.name || newTr.employee_nip} (${newTr.employment_status})`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newTr.employee_nip,
          store_id: newTr.store_id || emp?.store_id,
          area_id: emp?.area_id,
        });
      },
      () => null
    )
  );

  // 7. Presence Rubrics & Assessor Visibility Configs
  logs.push(
    ...diffCollection(
      prev.presence_rubrics,
      next.presence_rubrics,
      (x) => x.id,
      (r) =>
        makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Nilai Presensi',
          action_type: 'CREATE',
          summary: `Menambahkan Rubrik Presensi "${r.name}" (Skor ${r.score} · Skala ${r.score_scale || '0-100'})`,
          after_data: {
            name: r.name,
            score: r.score,
            score_scale: r.score_scale || '0-100',
          },
          target_ref: r.id,
        }),
      (oldR, newR) => {
        const diff = summarizeChangedFields(
          oldR as unknown as Record<string, unknown>,
          newR as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Konfigurasi · Nilai Presensi',
          action_type: 'UPDATE',
          summary: `Mengubah Rubrik Presensi "${newR.name}"`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newR.id,
        });
      },
      (r) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Konfigurasi · Nilai Presensi',
          action_type: 'DELETE',
          summary: `Menghapus Rubrik Presensi "${r.name}" (dipindah ke Data Terhapus)`,
          before_data: {
            name: r.name,
            score: r.score,
            score_scale: r.score_scale || '0-100',
          },
          target_ref: r.id,
        })
    )
  );

  if (
    JSON.stringify(prev.assessor_visibility_configs) !==
    JSON.stringify(next.assessor_visibility_configs)
  ) {
    const diff = summarizeChangedFields(
      prev.assessor_visibility_configs as unknown as Record<string, unknown>,
      next.assessor_visibility_configs as unknown as Record<string, unknown>
    );
    logs.push(
      makeBaseEntry(actor, next, {
        module_name: 'Konfigurasi · Hak Akses Penilai',
        action_type: 'UPDATE',
        summary: 'Memperbarui konfigurasi hak akses identitas penilai per Kelompok Penilaian',
        before_data: diff.beforeData,
        after_data: diff.afterData,
        target_ref: next.assessor_visibility_configs.id,
      })
    );
  }

  // 8. Answer Options, Question Groups, Questions
  logs.push(
    ...diffCollection(
      prev.answer_options,
      next.answer_options,
      (x) => x.id,
      (o) =>
        makeBaseEntry(actor, next, {
          module_name: 'Pilihan Jawaban',
          action_type: 'CREATE',
          summary: `Menambahkan Pilihan Jawaban "${o.description}" (Skor ${o.score})`,
          after_data: { description: o.description, score: o.score },
          target_ref: o.id,
        }),
      (oldO, newO) =>
        makeBaseEntry(actor, next, {
          module_name: 'Pilihan Jawaban',
          action_type: 'UPDATE',
          summary: `Mengubah Pilihan Jawaban "${newO.description}"`,
          before_data: { description: oldO.description, score: oldO.score },
          after_data: { description: newO.description, score: newO.score },
          target_ref: newO.id,
        }),
      (o) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Pilihan Jawaban',
          action_type: 'DELETE',
          summary: `Menghapus Pilihan Jawaban "${o.description}" (dipindah ke Data Terhapus)`,
          before_data: { description: o.description, score: o.score },
          target_ref: o.id,
        })
    )
  );

  logs.push(
    ...diffCollection(
      prev.question_groups,
      next.question_groups,
      (x) => x.id,
      (qg) =>
        makeBaseEntry(actor, next, {
          module_name: 'Kelompok Pertanyaan',
          action_type: 'CREATE',
          summary: `Menambahkan Kelompok Pertanyaan "${qg.name}"`,
          after_data: { name: qg.name, is_leveled: qg.is_leveled },
          target_ref: qg.id,
        }),
      (oldQg, newQg) =>
        makeBaseEntry(actor, next, {
          module_name: 'Kelompok Pertanyaan',
          action_type: 'UPDATE',
          summary: `Mengubah Kelompok Pertanyaan "${newQg.name}"`,
          before_data: {
            name: oldQg.name,
            is_leveled: oldQg.is_leveled,
            sort_order: oldQg.sort_order ?? null,
          },
          after_data: {
            name: newQg.name,
            is_leveled: newQg.is_leveled,
            sort_order: newQg.sort_order ?? null,
          },
          target_ref: newQg.id,
        }),
      (qg) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Kelompok Pertanyaan',
          action_type: 'DELETE',
          summary: `Menghapus Kelompok Pertanyaan "${qg.name}" (dipindah ke Data Terhapus)`,
          before_data: { name: qg.name },
          target_ref: qg.id,
        })
    )
  );

  logs.push(
    ...diffCollection(
      prev.questions,
      next.questions,
      (x) => x.id,
      (q) => {
        const plainTitle = stripHtmlToPlainText(q.title);
        return makeBaseEntry(actor, next, {
          module_name: 'Pertanyaan',
          action_type: 'CREATE',
          summary: `Menambahkan Pertanyaan "${plainTitle}" (${q.type})`,
          after_data: { title: plainTitle, type: q.type },
          target_ref: q.id,
        });
      },
      (oldQ, newQ) => {
        const diff = summarizeChangedFields(
          oldQ as unknown as Record<string, unknown>,
          newQ as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Pertanyaan',
          action_type: 'UPDATE',
          summary: `Mengubah Pertanyaan "${stripHtmlToPlainText(newQ.title)}"`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newQ.id,
        });
      },
      (q) => {
        const plainTitle = stripHtmlToPlainText(q.title);
        return makeBaseEntry(actor, prev, {
          module_name: 'Pertanyaan',
          action_type: 'DELETE',
          summary: `Menghapus Pertanyaan "${plainTitle}" (dipindah ke Data Terhapus)`,
          before_data: { title: plainTitle, type: q.type },
          target_ref: q.id,
        });
      }
    )
  );

  // 9. Assessment Groups, Assessment Standards, Assessments, Group Assessments
  logs.push(
    ...diffCollection(
      prev.assessment_groups,
      next.assessment_groups,
      (x) => x.id,
      (ag) =>
        makeBaseEntry(actor, next, {
          module_name: 'Kelompok Penilaian',
          action_type: 'CREATE',
          summary: `Menambahkan Kelompok Penilaian "${ag.name}"`,
          after_data: { name: ag.name, notes: ag.notes },
          target_ref: ag.id,
        }),
      (oldAg, newAg) =>
        makeBaseEntry(actor, next, {
          module_name: 'Kelompok Penilaian',
          action_type: 'UPDATE',
          summary: `Mengubah Kelompok Penilaian "${newAg.name}"`,
          before_data: {
            name: oldAg.name,
            notes: oldAg.notes,
            sort_order: oldAg.sort_order ?? null,
          },
          after_data: {
            name: newAg.name,
            notes: newAg.notes,
            sort_order: newAg.sort_order ?? null,
          },
          target_ref: newAg.id,
        }),
      (ag) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Kelompok Penilaian',
          action_type: 'DELETE',
          summary: `Menghapus Kelompok Penilaian "${ag.name}" (dipindah ke Data Terhapus)`,
          before_data: { name: ag.name },
          target_ref: ag.id,
        })
    )
  );

  logs.push(
    ...diffCollection(
      prev.assessment_standards,
      next.assessment_standards,
      (x) => x.id,
      (st) => {
        const scopeText =
          st.is_all_years || st.year == null ? 'Semua Tahun' : `Tahun ${st.year}`;
        const empTypeText =
          (st.employment_status || '').trim() || 'Semua Jenis Karyawan';
        return makeBaseEntry(actor, next, {
          module_name: 'Standar Penilaian',
          action_type: 'CREATE',
          summary: `Menambahkan Standar Penilaian ${empTypeText} · ${scopeText} (${st.mode})`,
          after_data: {
            employment_status: empTypeText,
            year: st.year,
            is_all_years: Boolean(st.is_all_years || st.year == null),
            mode: st.mode,
            passing_score: st.passing_score,
          },
          target_ref: st.id,
        });
      },
      (oldSt, newSt) => {
        const diff = summarizeChangedFields(
          oldSt as unknown as Record<string, unknown>,
          newSt as unknown as Record<string, unknown>
        );
        const scopeText =
          newSt.is_all_years || newSt.year == null
            ? 'Semua Tahun'
            : `Tahun ${newSt.year}`;
        const empTypeText =
          (newSt.employment_status || '').trim() || 'Semua Jenis Karyawan';
        return makeBaseEntry(actor, next, {
          module_name: 'Standar Penilaian',
          action_type: 'UPDATE',
          summary: `Mengubah Standar Penilaian ${empTypeText} · ${scopeText}`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newSt.id,
        });
      },
      (st) => {
        const scopeText =
          st.is_all_years || st.year == null ? 'Semua Tahun' : `Tahun ${st.year}`;
        const empTypeText =
          (st.employment_status || '').trim() || 'Semua Jenis Karyawan';
        return makeBaseEntry(actor, prev, {
          module_name: 'Standar Penilaian',
          action_type: 'DELETE',
          summary: `Menghapus Standar Penilaian ${empTypeText} · ${scopeText} (dipindah ke Data Terhapus)`,
          before_data: {
            employment_status: empTypeText,
            year: st.year,
            is_all_years: Boolean(st.is_all_years || st.year == null),
            mode: st.mode,
          },
          target_ref: st.id,
        });
      }
    )
  );

  logs.push(
    ...diffCollection(
      prev.assessments,
      next.assessments,
      (x) => x.id,
      (a) =>
        makeBaseEntry(actor, next, {
          module_name: 'Penilaian',
          action_type: 'CREATE',
          summary: `Membuat instrumen Penilaian "${a.name}" (${a.initial})`,
          after_data: {
            initial: a.initial,
            name: a.name,
            scheduling_mode: a.scheduling_mode,
            stage_options: a.stage_options || [],
            use_quarterly_role_resolution: Boolean(a.use_quarterly_role_resolution),
            quarterly_resolution_quarter: a.quarterly_resolution_quarter ?? null,
            quarterly_resolution_year: a.quarterly_resolution_year ?? null,
            track_month_sequence: Boolean(a.track_month_sequence),
            max_tracking_months: a.max_tracking_months ?? null,
            require_mass_confirmation: a.require_mass_confirmation !== false,
          },
          target_ref: a.id,
        }),
      (oldA, newA) => {
        const diff = summarizeChangedFields(
          oldA as unknown as Record<string, unknown>,
          newA as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Penilaian',
          action_type: 'UPDATE',
          summary: `Mengubah instrumen Penilaian "${newA.name}"`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newA.id,
        });
      },
      (a) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Penilaian',
          action_type: 'DELETE',
          summary: `Menghapus instrumen Penilaian "${a.name}" (dipindah ke Data Terhapus)`,
          before_data: { initial: a.initial, name: a.name },
          target_ref: a.id,
        })
    )
  );

  logs.push(
    ...diffCollection(
      prev.group_assessments,
      next.group_assessments,
      (x) => x.id,
      (ga) =>
        makeBaseEntry(actor, next, {
          module_name: 'Grup Asesment',
          action_type: 'CREATE',
          summary: `Membuat Grup Asesment "${ga.name}"`,
          after_data: { name: ga.name, reading_frequency: ga.reading_frequency },
          target_ref: ga.id,
        }),
      (oldGa, newGa) => {
        const diff = summarizeChangedFields(
          oldGa as unknown as Record<string, unknown>,
          newGa as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Grup Asesment',
          action_type: 'UPDATE',
          summary: `Mengubah Grup Asesment "${newGa.name}"`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newGa.id,
        });
      },
      (ga) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Grup Asesment',
          action_type: 'DELETE',
          summary: `Menghapus Grup Asesment "${ga.name}" (dipindah ke Data Terhapus)`,
          before_data: { name: ga.name },
          target_ref: ga.id,
        })
    )
  );

  // 10. Scheduled Assessments
  logs.push(
    ...diffCollection(
      prev.scheduled_assessments,
      next.scheduled_assessments,
      (x) => x.id,
      (sch) => {
        const asm = next.assessments.find((a) => a.id === sch.assessment_id);
        const emp = sch.target_employee_nip
          ? next.employees.find((e) => e.nip === sch.target_employee_nip)
          : undefined;
        const stId = sch.target_store_id || sch.mass_assessor_store_id || emp?.store_id;
        return makeBaseEntry(actor, next, {
          module_name: 'Penilaian Terjadwal',
          action_type: 'CREATE',
          summary: `Menjadwalkan ${asm?.name || sch.assessment_id} (${sch.period_label}${sch.stage_label ? ` · ${sch.stage_label}` : ''}${sch.tracking_month_number ? ` · Bulan ke-${sch.tracking_month_number}` : ''})`,
          after_data: {
            period_label: sch.period_label,
            stage_label: sch.stage_label || '',
            tracking_month_number: sch.tracking_month_number ?? null,
            scheduling_mode: sch.scheduling_mode,
            target_employee_nip: sch.target_employee_nip || '',
            use_quarterly_role_resolution: Boolean(sch.use_quarterly_role_resolution),
            track_record_quarter: sch.track_record_quarter ?? null,
            track_record_year: sch.track_record_year ?? null,
          },
          target_ref: sch.id,
          store_id: stId,
          area_id: emp?.area_id,
        });
      },
      (oldSch, newSch) => {
        const asm = next.assessments.find((a) => a.id === newSch.assessment_id);
        const diff = summarizeChangedFields(
          oldSch as unknown as Record<string, unknown>,
          newSch as unknown as Record<string, unknown>
        );
        return makeBaseEntry(actor, next, {
          module_name: 'Penilaian Terjadwal',
          action_type: 'UPDATE',
          summary: `Memperbarui jadwal ${asm?.name || newSch.assessment_id} (${newSch.period_label})`,
          before_data: diff.beforeData,
          after_data: diff.afterData,
          target_ref: newSch.id,
          store_id: newSch.target_store_id || newSch.mass_assessor_store_id,
        });
      },
      (sch) =>
        makeBaseEntry(actor, prev, {
          module_name: 'Penilaian Terjadwal',
          action_type: 'DELETE',
          summary: `Menghapus jadwal periode ${sch.period_label} (dipindah ke Data Terhapus)`,
          before_data: { period_label: sch.period_label },
          target_ref: sch.id,
          store_id: sch.target_store_id || sch.mass_assessor_store_id,
        })
    )
  );

  // 11. Assessment Assignments (submit, essay grade, assessor swap)
  logs.push(
    ...diffCollection(
      prev.assessment_assignments,
      next.assessment_assignments,
      (x) => x.id,
      () => null,
      (oldAsg, newAsg) => {
        const target = next.employees.find((e) => e.nip === newAsg.target_employee_nip);
        const sch = next.scheduled_assessments.find(
          (s) => s.id === newAsg.scheduled_assessment_id
        );
        const asm = next.assessments.find((a) => a.id === newAsg.assessment_id);

        if (oldAsg.assessor_nip !== newAsg.assessor_nip) {
          const oldAssessor = next.employees.find((e) => e.nip === oldAsg.assessor_nip);
          const newAssessor = next.employees.find((e) => e.nip === newAsg.assessor_nip);
          return makeBaseEntry(actor, next, {
            module_name: 'Penilaian Terjadwal',
            action_type: 'GANTI_PENILAI',
            summary: `Mengganti penilai untuk ${target?.name || newAsg.target_employee_nip} pada ${asm?.name || ''} (${sch?.period_label || ''}): ${oldAssessor?.name || oldAsg.assessor_nip} -> ${newAssessor?.name || newAsg.assessor_nip}`,
            before_data: {
              assessor_nip: oldAsg.assessor_nip,
              assessor_name: oldAssessor?.name || oldAsg.assessor_nip,
            },
            after_data: {
              assessor_nip: newAsg.assessor_nip,
              assessor_name: newAssessor?.name || newAsg.assessor_nip,
            },
            target_ref: newAsg.id,
            store_id: target?.store_id || newAsg.target_store_id_snapshot,
            area_id: target?.area_id,
          });
        }

        const isSubmit =
          oldAsg.status !== 'completed' && newAsg.status === 'completed';
        return makeBaseEntry(actor, next, {
          module_name: isSubmit ? 'Tugas Penilaian' : 'Dashboard Penilaian',
          action_type: isSubmit ? 'SUBMIT' : 'UPDATE',
          summary: isSubmit
            ? `Mengirimkan hasil penilaian untuk ${target?.name || newAsg.target_employee_nip} (${asm?.name || ''} · ${sch?.period_label || ''})`
            : `Memperbarui jawaban / skor esai untuk ${target?.name || newAsg.target_employee_nip} (${asm?.name || ''})`,
          before_data: { status: oldAsg.status },
          after_data: { status: newAsg.status, answers_count: newAsg.answers.length },
          target_ref: newAsg.id,
          store_id: target?.store_id || newAsg.target_store_id_snapshot,
          area_id: target?.area_id,
        });
      },
      () => null
    )
  );

  // 12. Presence Entries
  logs.push(
    ...diffCollection(
      prev.store_presence_entries,
      next.store_presence_entries,
      (x) => x.id,
      (p) => {
        const emp = next.employees.find((e) => e.nip === p.target_employee_nip);
        return makeBaseEntry(actor, next, {
          module_name: 'Penilaian Terjadwal · Presensi',
          action_type: 'PRESENSI',
          summary: `Mengisi nilai presensi ${emp?.name || p.target_employee_nip} (NIP ${p.target_employee_nip}) dengan skor ${p.presence_score}`,
          after_data: {
            late_count: p.late_count,
            unexcused_absence: p.unexcused_absence,
            presence_score: p.presence_score,
          },
          target_ref: p.id,
          store_id: p.store_id || emp?.store_id,
          area_id: emp?.area_id,
        });
      },
      (oldP, newP) => {
        if (
          oldP.late_count === newP.late_count &&
          oldP.unexcused_absence === newP.unexcused_absence &&
          oldP.presence_score === newP.presence_score &&
          oldP.rubric_id === newP.rubric_id
        ) {
          return null;
        }
        const emp = next.employees.find((e) => e.nip === newP.target_employee_nip);
        return makeBaseEntry(actor, next, {
          module_name: 'Penilaian Terjadwal · Presensi',
          action_type: 'PRESENSI',
          summary: `Memperbarui nilai presensi ${emp?.name || newP.target_employee_nip} (NIP ${newP.target_employee_nip}) dari skor ${oldP.presence_score} menjadi ${newP.presence_score}`,
          before_data: {
            late_count: oldP.late_count,
            unexcused_absence: oldP.unexcused_absence,
            presence_score: oldP.presence_score,
          },
          after_data: {
            late_count: newP.late_count,
            unexcused_absence: newP.unexcused_absence,
            presence_score: newP.presence_score,
          },
          target_ref: newP.id,
          store_id: newP.store_id || emp?.store_id,
          area_id: emp?.area_id,
        });
      },
      () => null
    )
  );

  // 13. Share Logs
  logs.push(
    ...diffCollection(
      prev.assessment_share_logs,
      next.assessment_share_logs,
      (x) => x.id,
      (sh) =>
        makeBaseEntry(actor, next, {
          module_name: 'Dashboard Penilaian',
          action_type: 'BAGIKAN_HASIL',
          summary: `Membagikan hasil penilaian periode ${sh.period_label} kepada ${sh.target_employee_nips.length} karyawan`,
          after_data: {
            period_label: sh.period_label,
            target_employee_nips: sh.target_employee_nips,
          },
          target_ref: sh.id,
          store_id: sh.store_id,
        }),
      () => null,
      () => null
    )
  );

  // 14. Refresh Monitoring Logs
  logs.push(
    ...diffCollection(
      prev.employee_refresh_programs,
      next.employee_refresh_programs,
      (x) => x.id,
      (rp) => {
        const emp = next.employees.find((e) => e.nip === rp.employee_nip);
        return makeBaseEntry(actor, next, {
          module_name: 'Monitoring Refresh',
          action_type: 'CREATE',
          summary: `Membuat program pembinaan ${rp.sanction_level} untuk ${emp?.name || rp.employee_nip}`,
          after_data: { status: rp.status, sanction_level: rp.sanction_level },
          target_ref: rp.id,
          store_id: rp.store_id || emp?.store_id,
          area_id: emp?.area_id,
        });
      },
      (oldRp, newRp) => {
        const emp = next.employees.find((e) => e.nip === newRp.employee_nip);
        return makeBaseEntry(actor, next, {
          module_name: 'Monitoring Refresh',
          action_type: 'MONITORING',
          summary: `Memperbarui log monitoring bulanan ${emp?.name || newRp.employee_nip} (${newRp.logs.length}/${newRp.duration_months} bulan · Status: ${newRp.status})`,
          before_data: { status: oldRp.status, logs_count: oldRp.logs.length },
          after_data: { status: newRp.status, logs_count: newRp.logs.length },
          target_ref: newRp.id,
          store_id: newRp.store_id || emp?.store_id,
          area_id: emp?.area_id,
        });
      },
      () => null
    )
  );

  // 15. Newly Trashed Sub-Items (staged sub-item deletions inside builders)
  const prevTrashIds = new Set((prev.deleted_records || []).map((d) => d.id));
  for (const d of next.deleted_records || []) {
    if (!prevTrashIds.has(d.id) && d.record_scope === 'sub_item') {
      logs.push(
        makeBaseEntry(actor, next, {
          module_name: d.module_name,
          action_type: 'DELETE',
          summary: `Menghapus sub-item "${d.item_label}"${
            d.parent_label ? ` pada ${d.parent_label}` : ''
          } (dipindah ke Data Terhapus)`,
          before_data: d.payload,
          target_ref: d.entity_key,
          store_id: d.store_id,
          area_id: d.area_id,
        })
      );
    }
  }

  return logs;
}
