import {ChangeDetectionStrategy, Component} from '@angular/core';
import {FormDataManager, FormSchema, FormSchemaManager} from '@dino/core/forms';
import {formatRelativeTime, SyncStatusService} from '@dino/material/main-nav';
import {combineLatest, interval, merge, Observable, of as obsOf} from 'rxjs';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  startWith,
  switchMap,
} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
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
}

/**
 * "Continue where you left off": the user's latest records, drafts included,
 * with where each one stands.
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

  constructor(
    fdm: FormDataManager,
    fsm: FormSchemaManager,
    syncStatus: SyncStatusService,
    ctx: DashboardContextService,
  ) {
    const schemaCache = new Map<string, FormSchema>();
    const records = ctx.activeUser.pipe(
      switchMap(user => {
        if (user == null) {
          return obsOf([]);
        }
        return merge(obsOf(null), fdm.collectionChanged.pipe(debounceTime(500))).pipe(
          switchMap(() =>
            fdm.query({
              selector: {user_data_ref_id: user.id, is_deleted: {$ne: true}},
              sort: [{updated_at: 'desc'}],
              limit: CONTINUE_LIMIT,
            }),
          ),
          switchMap(found => {
            const missing = [...new Set(found.map(r => r.form_schema_ref_id))].filter(
              id => !schemaCache.has(id),
            );
            if (missing.length === 0) {
              return obsOf(found);
            }
            return fsm.query({selector: {id: {$in: missing}}}).pipe(
              map(schemas => {
                schemas.forEach(s => schemaCache.set(s.id, s));
                return found;
              }),
            );
          }),
        );
      }),
      catchError(() => obsOf([])),
    );

    const sync = syncStatus.status.pipe(
      map(s => ({lastSyncAt: s.lastSyncAt, unsent: s.unsent})),
      distinctUntilChanged((a, b) => a.lastSyncAt === b.lastSyncAt && a.unsent === b.unsent),
    );

    this.rows = combineLatest([records, sync, ctx.lang, interval(60000).pipe(startWith(0))]).pipe(
      map(([found, {lastSyncAt, unsent}, lang]) =>
        found.map(record => {
          const schema = schemaCache.get(record.form_schema_ref_id);
          const changed = Date.parse(record.updated_at ?? record.created_at ?? '');
          return {
            id: record.id,
            schemaId: record.form_schema_ref_id,
            formLabel: schema?.label ?? schema?.name ?? '',
            label: recordLabel(record, schema),
            when: isNaN(changed) ? '' : formatRelativeTime(changed, lang),
            state: recordState(record, lastSyncAt, unsent),
          };
        }),
      ),
      startWith(undefined),
    );
  }
}
