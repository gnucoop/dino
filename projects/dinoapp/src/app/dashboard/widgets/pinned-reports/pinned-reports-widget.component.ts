import {ChangeDetectionStrategy, Component} from '@angular/core';
import {ReportData, ReportDataManager, ReportSchema, ReportSchemaManager} from '@dino/core/reports';
import {appLangToLocale} from '@dino/material/main-nav';
import {combineLatest, Observable, of as obsOf} from 'rxjs';
import {catchError, distinctUntilChanged, map, startWith, switchMap, take} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {RecordChip} from '../../services/metric-chips';
import {MetricChipsService, StatusChip} from '../../services/metric-chips.service';
import {formatPeriod, orderPinned} from './pinned-reports-view';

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

/**
 * The user's favourite reports, marked with the star of the reports list, which
 * allows several on the home dashboard where the 'report' one showed a single
 * one. The block only shows them: favourites are added and removed from the list.
 * Each card opens its report; nothing is computed on the dashboard.
 */
@Component({
  selector: 'dinoapp-pinned-reports-widget',
  templateUrl: './pinned-reports-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class PinnedReportsWidgetComponent {
  /**
   * The cards, in the order they were marked; undefined while loading.
   */
  readonly cards: Observable<ReportCard[] | undefined>;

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
    // Favourites whose report is gone (deleted, or out of the user's scope) are left out.
    const reports: Observable<ReportData[]> = combineLatest([pins, refreshes]).pipe(
      switchMap(([ids]) =>
        ids.length === 0
          ? obsOf([] as ReportData[])
          : rdm.query({selector: {id: {$in: ids}, is_deleted: {$ne: true}}}).pipe(
              map(found => orderPinned(ids, found)),
              switchMap(found => this._chips.load(found).pipe(map(() => found))),
            ),
      ),
      catchError(() => obsOf([] as ReportData[])),
    );

    this.cards = combineLatest([reports, schemas, this._ctx.lang]).pipe(
      map(([found, schemaById, lang]) => {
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
        return found.map(card);
      }),
      startWith(undefined),
    );
  }
}
