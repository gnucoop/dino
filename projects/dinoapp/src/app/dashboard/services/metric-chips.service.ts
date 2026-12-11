import {Injectable} from '@angular/core';
import {DataService, Metric, MetricsService} from '@dino/core/data';
import {FormStatus, FormStatusManager} from '@dino/core/forms';
import {forkJoin, Observable, of as obsOf} from 'rxjs';
import {catchError, map, take} from 'rxjs/operators';

import {
  RecordChip,
  recordChips,
  RecordMetric,
  RecordMetricRefs,
  recordMetricIds,
} from './metric-chips';

/**
 * A workflow status as the dashboard shows it.
 */
export interface StatusChip {
  label: string;
  color: string | null;
}

/**
 * Names the metrics (project, location, ...) and the workflow status that
 * records and reports link to, for the dashboard blocks. One instance per dashboard, so a name is read once
 * however many blocks show it.
 */
@Injectable()
export class MetricChipsService {
  /** Metric names keyed by `${metric}:${id}`, for the ones found. */
  private readonly _names = new Map<string, string>();
  private readonly _icons: Map<string, string>;
  private readonly _active: Set<string>;
  /** Statuses by id, for the ones found. */
  private readonly _statuses = new Map<string, FormStatus>();

  constructor(
    private _dataService: DataService,
    private _fstm: FormStatusManager,
    metrics: MetricsService,
  ) {
    // The metric modules register themselves when the app starts, well before
    // the dashboard opens.
    this._icons = new Map(metrics.activeMetrics.value.map(m => [m.metricName, m.icon]));
    this._active = new Set(this._icons.keys());
  }

  /**
   * Reads the names and statuses not known yet, one query per metric. One not
   * found is asked for again on the next load: on a first sync the metrics and
   * statuses may arrive after the records that point to them.
   * Never fails: a name that cannot be read only leaves its chip out.
   * @param docs The records or reports about to be shown
   */
  load(docs: Labelled[]): Observable<unknown> {
    return forkJoin([this._loadMetrics(docs), this._loadStatuses(docs)]);
  }

  private _loadMetrics(docs: Labelled[]): Observable<unknown> {
    const missing = new Map<RecordMetric, Set<string>>();
    for (const doc of docs) {
      for (const {metric, id} of recordMetricIds(doc, this._active)) {
        if (!this._names.has(`${metric}:${id}`)) {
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
            map(found => {
              found.forEach(d => this._names.set(`${metric}:${d.id}`, d.name ?? ''));
            }),
            catchError(() => obsOf(null)),
          ),
      ),
    );
  }

  /**
   * The chips of a record or report, from the names already loaded.
   * @param doc The record or report
   */
  chips(doc: Labelled): RecordChip[] {
    return recordChips(recordMetricIds(doc, this._active), this._names, this._icons);
  }

  /**
   * The workflow status of a record or report, from the statuses already
   * loaded; null when it has none, or it cannot be read.
   * @param doc The record or report
   */
  status(doc: Labelled): StatusChip | null {
    const status = doc.form_status_ref_id ? this._statuses.get(doc.form_status_ref_id) : null;
    return status != null
      ? {label: status.label || status.name, color: status.color || null}
      : null;
  }

  private _loadStatuses(docs: Labelled[]): Observable<unknown> {
    const missing = [
      ...new Set(docs.map(d => d.form_status_ref_id).filter((id): id is string => !!id)),
    ].filter(id => !this._statuses.has(id));
    if (missing.length === 0) {
      return obsOf(null);
    }
    return this._fstm.query({selector: {id: {$in: missing}}}).pipe(
      take(1),
      map(found => {
        found.forEach(s => this._statuses.set(s.id, s));
      }),
      catchError(() => obsOf(null)),
    );
  }
}

/**
 * What a record or a report carries that the dashboard labels.
 */
type Labelled = RecordMetricRefs & {form_status_ref_id?: string | null};
