import {ChangeDetectionStrategy, Component} from '@angular/core';
import {pinReport, unpinReport} from '@dino/core/data';
import {ReportData, ReportDataManager, ReportSchema, ReportSchemaManager} from '@dino/core/reports';
import {appLangToLocale} from '@dino/material/main-nav';
import {combineLatest, Observable, of as obsOf} from 'rxjs';
import {catchError, distinctUntilChanged, map, startWith, switchMap, take} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {RecordChip} from '../../services/metric-chips';
import {MetricChipsService, StatusChip} from '../../services/metric-chips.service';
import {formatPeriod, orderPinned, suggestReports} from './pinned-reports-view';

/**
 * How many recent reports the empty block suggests pinning.
 */
export const SUGGESTED_REPORTS = 3;

export interface ReportCard {
  id: string;
  schemaId: string;
  title: string;
  schemaLabel: string;
  /** The period the report covers, or null when it has none. */
  period: {start: string; end: string | null} | null;
  /** The metrics the report is about: project, location, ... */
  chips: RecordChip[];
  /** The report's workflow status, when it has one. */
  status: StatusChip | null;
}

interface PinnedModel {
  /** The pinned reports, in pin order; pins whose report is gone are left out. */
  pinned: ReportCard[];
  /** Recent reports not pinned yet, offered for pinning. */
  suggested: ReportCard[];
}

/**
 * The reports the user pinned, replacing the single favourite of the 'report'
 * dashboard. Each card opens its report; nothing is computed on the dashboard.
 */
@Component({
  selector: 'dinoapp-pinned-reports-widget',
  templateUrl: './pinned-reports-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class PinnedReportsWidgetComponent {
  /**
   * The cards; undefined while loading.
   */
  readonly model: Observable<PinnedModel | undefined>;

  constructor(
    private _ctx: DashboardContextService,
    private _chips: MetricChipsService,
    rdm: ReportDataManager,
    rsm: ReportSchemaManager,
  ) {
    // Read again after a sync: on a first one the reports are not there yet when
    // the page opens.
    const refreshes = this._ctx.refreshes(rdm.collectionChanged);
    const schemas: Observable<Map<string, ReportSchema>> = refreshes.pipe(
      switchMap(() => rsm.list().pipe(take(1))),
      map(list => new Map(list.map(s => [s.id, s]))),
      catchError(() => obsOf(new Map<string, ReportSchema>())),
    );
    const pins = this._ctx.prefs.pipe(
      map(p => p.pinnedReports),
      distinctUntilChanged((a, b) => a.join() === b.join()),
    );
    const reports: Observable<{pinned: ReportData[]; suggested: ReportData[]}> = combineLatest([
      pins,
      refreshes,
    ]).pipe(
      switchMap(([ids]) => {
        const pinned: Observable<ReportData[]> =
          ids.length > 0
            ? rdm
                .query({selector: {id: {$in: ids}, is_deleted: {$ne: true}}})
                .pipe(map(found => orderPinned(ids, found)))
            : obsOf([]);
        // Asks for as many more as there are pins, so that the pinned ones,
        // left out of the suggestions, never leave the list short.
        const recent: Observable<ReportData[]> = rdm
          .query({
            selector: {is_deleted: {$ne: true}},
            sort: [{updated_at: 'desc'}],
            limit: SUGGESTED_REPORTS + ids.length,
          })
          .pipe(map(found => suggestReports(ids, found, SUGGESTED_REPORTS)));
        return combineLatest([pinned, recent]).pipe(
          switchMap(([p, suggested]) =>
            this._chips.load([...p, ...suggested]).pipe(map(() => ({pinned: p, suggested}))),
          ),
        );
      }),
      catchError(() => obsOf({pinned: [], suggested: []})),
    );

    this.model = combineLatest([reports, schemas, this._ctx.lang]).pipe(
      map(([{pinned, suggested}, schemaById, lang]) => {
        const card = (r: ReportData): ReportCard => {
          const schema = schemaById.get(r.report_schema_ref_id);
          const schemaLabel = schema?.label ?? schema?.name ?? '';
          return {
            id: r.id,
            schemaId: r.report_schema_ref_id,
            title: r.name || schemaLabel,
            schemaLabel,
            period: formatPeriod(r.date_start, r.date_end, appLangToLocale(lang)),
            chips: this._chips.chips(r),
            status: this._chips.status(r),
          };
        };
        return {pinned: pinned.map(card), suggested: suggested.map(card)};
      }),
      startWith(undefined),
    );
  }

  pin(id: string): void {
    this._withUser(userId => pinReport(this._ctx.instanceName, userId, id));
  }

  unpin(id: string): void {
    this._withUser(userId => unpinReport(this._ctx.instanceName, userId, id));
  }

  private _withUser(fn: (userId: string | undefined) => void): void {
    this._ctx.activeUser.pipe(take(1)).subscribe(user => fn(user?.id));
  }
}
