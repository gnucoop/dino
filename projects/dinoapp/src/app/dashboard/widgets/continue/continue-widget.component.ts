import {ChangeDetectionStrategy, Component} from '@angular/core';
import {DataService, Metric, MetricsService} from '@dino/core/data';
import {
  FormData,
  FormDataManager,
  FormSchema,
  FormSchemaManager,
  FormStatus,
  FormStatusManager,
} from '@dino/core/forms';
import {formatRelativeTime, SyncStatusService} from '@dino/material/main-nav';
import {combineLatest, forkJoin, interval, merge, Observable, of as obsOf} from 'rxjs';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  startWith,
  switchMap,
  take,
} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {
  RecordChip,
  recordChips,
  recordLabel,
  RecordMetric,
  recordMetricIds,
  recordState,
  RecordState,
} from './continue-view';

/**
 * How many of the user's latest records the block lists.
 */
export const CONTINUE_LIMIT = 8;

export interface ContinueRow {
  id: string;
  schemaId: string;
  formLabel: string;
  label: string | null;
  when: string;
  state: RecordState;
  /** The metrics the record is linked to: project, location, ... */
  chips: RecordChip[];
  /** The record's workflow status, when its form uses statuses. */
  status: {label: string; color: string | null} | null;
}

interface LoadedRecords {
  found: FormData[];
  /** The icon of each active metric, keyed by metric name. */
  icons: Map<string, string>;
}

/**
 * "Continue where you left off": the user's latest records, drafts included,
 * with where each one stands and what it is about (project, location, status).
 */
@Component({
  selector: 'dinoapp-continue-widget',
  templateUrl: './continue-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class ContinueWidgetComponent {
  /**
   * The rows; undefined while loading.
   */
  readonly rows: Observable<ContinueRow[] | undefined>;

  private readonly _schemaCache = new Map<string, FormSchema>();
  /** Metric names keyed by `${metric}:${id}`; an empty string marks one not readable. */
  private readonly _metricNames = new Map<string, string>();
  private readonly _statusCache = new Map<string, FormStatus | null>();

  constructor(
    fdm: FormDataManager,
    private _fsm: FormSchemaManager,
    private _fstm: FormStatusManager,
    private _dataService: DataService,
    syncStatus: SyncStatusService,
    ctx: DashboardContextService,
    metrics: MetricsService,
  ) {
    const empty: LoadedRecords = {found: [], icons: new Map()};
    const records: Observable<LoadedRecords> = combineLatest([
      ctx.activeUser,
      metrics.activeMetrics.pipe(take(1)),
    ]).pipe(
      switchMap(([user, active]) => {
        if (user == null) {
          return obsOf(empty);
        }
        const icons = new Map(active.map(m => [m.metricName, m.icon]));
        const activeNames = new Set(icons.keys());
        return merge(obsOf(null), fdm.collectionChanged.pipe(debounceTime(500))).pipe(
          switchMap(() =>
            fdm.query({
              selector: {user_data_ref_id: user.id, is_deleted: {$ne: true}},
              sort: [{updated_at: 'desc'}],
              limit: CONTINUE_LIMIT,
            }),
          ),
          switchMap(found =>
            forkJoin([
              this._loadSchemas(found),
              this._loadMetricNames(found, activeNames),
              this._loadStatuses(found),
            ]).pipe(map(() => ({found: found as FormData[], icons}))),
          ),
        );
      }),
      catchError(() => obsOf(empty)),
    );

    const sync = syncStatus.status.pipe(
      map(s => ({lastSyncAt: s.lastSyncAt, unsent: s.unsent})),
      distinctUntilChanged((a, b) => a.lastSyncAt === b.lastSyncAt && a.unsent === b.unsent),
    );

    this.rows = combineLatest([records, sync, ctx.lang, interval(60000).pipe(startWith(0))]).pipe(
      map(([{found, icons}, {lastSyncAt, unsent}, lang]) => {
        const activeNames = new Set(icons.keys());
        return found.map(record => {
          const schema = this._schemaCache.get(record.form_schema_ref_id);
          const changed = Date.parse(record.updated_at ?? record.created_at ?? '');
          const status = record.form_status_ref_id
            ? this._statusCache.get(record.form_status_ref_id)
            : null;
          return {
            id: record.id,
            schemaId: record.form_schema_ref_id,
            formLabel: schema?.label ?? schema?.name ?? '',
            label: recordLabel(record, schema),
            when: isNaN(changed) ? '' : formatRelativeTime(changed, lang),
            state: recordState(record, lastSyncAt, unsent),
            chips: recordChips(recordMetricIds(record, activeNames), this._metricNames, icons),
            status:
              status != null
                ? {label: status.label || status.name, color: status.color || null}
                : null,
          };
        });
      }),
      startWith(undefined),
    );
  }

  /**
   * Loads the form schemas of the records not cached yet.
   */
  private _loadSchemas(found: FormData[]): Observable<unknown> {
    const missing = [...new Set(found.map(r => r.form_schema_ref_id))].filter(
      id => !this._schemaCache.has(id),
    );
    if (missing.length === 0) {
      return obsOf(null);
    }
    return this._fsm.query({selector: {id: {$in: missing}}}).pipe(
      take(1),
      map(schemas => schemas.forEach(s => this._schemaCache.set(s.id, s))),
      catchError(() => obsOf(null)),
    );
  }

  /**
   * Loads the names of the metrics the records link to, one query per metric.
   * A metric the device cannot read is remembered as unreadable, so it is not
   * asked for again on every change.
   */
  private _loadMetricNames(found: FormData[], active: ReadonlySet<string>): Observable<unknown> {
    const missing = new Map<RecordMetric, Set<string>>();
    for (const record of found) {
      for (const {metric, id} of recordMetricIds(record, active)) {
        if (!this._metricNames.has(`${metric}:${id}`)) {
          missing.set(metric, (missing.get(metric) ?? new Set<string>()).add(id));
        }
      }
    }
    if (missing.size === 0) {
      return obsOf(null);
    }
    return forkJoin(
      [...missing.entries()].map(([metric, ids]) =>
        this._dataService
          .find<Metric>({collectionName: metric, query: {selector: {id: {$in: [...ids]}}}})
          .pipe(
            take(1),
            map(docs => {
              const names = new Map(docs.map(d => [d.id, d.name ?? '']));
              ids.forEach(id => this._metricNames.set(`${metric}:${id}`, names.get(id) ?? ''));
            }),
            catchError(() => obsOf(null)),
          ),
      ),
    );
  }

  /**
   * Loads the workflow statuses of the records not cached yet.
   */
  private _loadStatuses(found: FormData[]): Observable<unknown> {
    const missing = [
      ...new Set(found.map(r => r.form_status_ref_id).filter((id): id is string => !!id)),
    ].filter(id => !this._statusCache.has(id));
    if (missing.length === 0) {
      return obsOf(null);
    }
    return this._fstm.query({selector: {id: {$in: missing}}}).pipe(
      take(1),
      map(statuses => {
        const byId = new Map(statuses.map(s => [s.id, s]));
        missing.forEach(id => this._statusCache.set(id, byId.get(id) ?? null));
      }),
      catchError(() => obsOf(null)),
    );
  }
}
