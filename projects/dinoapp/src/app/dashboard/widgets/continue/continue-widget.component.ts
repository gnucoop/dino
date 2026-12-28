import {ChangeDetectionStrategy, Component} from '@angular/core';
import {FormData, FormDataManager, FormSchema, FormSchemaManager} from '@dino/core/forms';
import {formatRelativeTime, SyncStatusService} from '@dino/material/main-nav';
import {combineLatest, forkJoin, interval, Observable, of as obsOf} from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  map,
  startWith,
  switchMap,
  take,
} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {FormDataSummaryService, summaryOf} from '../../services/form-data-summary.service';
import {RecordChip} from '../../services/metric-chips';
import {MetricChipsService, StatusChip} from '../../services/metric-chips.service';
import {recordLabel, recordState, RecordState} from './continue-view';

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
  status: StatusChip | null;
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

  constructor(
    fdm: FormDataManager,
    private _fsm: FormSchemaManager,
    private _chips: MetricChipsService,
    syncStatus: SyncStatusService,
    ctx: DashboardContextService,
    summary: FormDataSummaryService,
  ) {
    // The ids come from the dashboard's shared summary; only these few records are
    // read, by primary key, again whenever the summary changes.
    const records: Observable<FormData[]> = summaryOf(summary.state).pipe(
      map(s => s.recent.slice(0, CONTINUE_LIMIT).map(r => r.id)),
      switchMap(ids =>
        ids.length === 0
          ? obsOf([] as FormData[])
          : fdm.query({selector: {id: {$in: ids}}}).pipe(
              take(1),
              map(found => {
                const byId = new Map(found.map(r => [r.id, r as FormData]));
                return ids.map(id => byId.get(id)).filter((r): r is FormData => r != null);
              }),
            ),
      ),
      switchMap(found =>
        forkJoin([this._loadSchemas(found), this._chips.load(found)]).pipe(map(() => found)),
      ),
      catchError(() => obsOf([] as FormData[])),
    );

    const sync = syncStatus.status.pipe(
      map(s => ({lastSyncAt: s.lastSyncAt, unsent: s.unsent})),
      distinctUntilChanged((a, b) => a.lastSyncAt === b.lastSyncAt && a.unsent === b.unsent),
    );

    this.rows = combineLatest([records, sync, ctx.lang, interval(60000).pipe(startWith(0))]).pipe(
      map(([found, {lastSyncAt, unsent}, lang]) => {
        return found.map(record => {
          const schema = this._schemaCache.get(record.form_schema_ref_id);
          const changed = Date.parse(record.updated_at ?? record.created_at ?? '');
          return {
            id: record.id,
            schemaId: record.form_schema_ref_id,
            formLabel: schema?.label ?? schema?.name ?? '',
            label: recordLabel(record, schema),
            when: isNaN(changed) ? '' : formatRelativeTime(changed, lang),
            state: recordState(record, lastSyncAt, unsent),
            chips: this._chips.chips(record),
            status: this._chips.status(record),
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
}
