import {ChangeDetectionStrategy, Component} from '@angular/core';
import {PermissionContextService} from '@dino/core/data';
import {FormSchema, FormSchemaManager} from '@dino/core/forms';
import {combineLatest, Observable, of as obsOf} from 'rxjs';
import {catchError, distinctUntilChanged, map, startWith, switchMap, take} from 'rxjs/operators';

import {FormDataSummaryService, summaryOf} from '../../services/form-data-summary.service';
import {orderCollectForms, tileTone} from './collect-view';

export interface CollectTile {
  id: string;
  label: string;
  icon: string;
  svgIcon: string | null;
  tone: number;
  /** The records of this form on the device, or null while unknown. */
  records: number | null;
}

interface CollectModel {
  tiles: CollectTile[];
  more: boolean;
}

/**
 * "Start collecting": one tile per form the user can fill in, each opening a
 * new record. Hidden when the user can create none.
 */
@Component({
  selector: 'dinoapp-collect-widget',
  templateUrl: './collect-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class CollectWidgetComponent {
  /**
   * The tiles; undefined while loading, null when the user can create no form.
   */
  readonly model: Observable<CollectModel | null | undefined>;

  constructor(
    pcs: PermissionContextService,
    fsm: FormSchemaManager,
    summary: FormDataSummaryService,
  ) {
    // Followed, not read once: right after a page load the permissions are not
    // there yet and the first answer is an empty list.
    const schemas: Observable<FormSchema[]> = pcs.getWhichFormCanBeCreated().pipe(
      distinctUntilChanged((a, b) => a.join() === b.join()),
      switchMap(ids => {
        if (!ids.length) {
          return obsOf([]);
        }
        return (ids.includes('all') ? fsm.list() : fsm.query({selector: {id: {$in: ids}}})).pipe(
          take(1),
        );
      }),
    );
    // The tiles wait for the shared summary, for the order (the forms of the user's
    // latest records first) and the record counts, so they do not jump once in place.
    this.model = combineLatest([schemas, summaryOf(summary.state)]).pipe(
      map(([all, s]) => {
        if (all.length === 0) {
          return null;
        }
        const shown = orderCollectForms(
          all,
          s.recent.map(r => r.form),
        );
        return {
          more: all.length > shown.length,
          tiles: shown.map(f => ({
            id: f.id,
            label: f.label ?? f.name,
            icon: f.icon && !f.icon.includes('icon-') ? f.icon : 'assignment',
            svgIcon: f.icon?.includes('icon-') ? f.icon : null,
            tone: tileTone(f.id),
            records: s.byForm[f.id] ?? 0,
          })),
        };
      }),
      catchError(() => obsOf(null)),
      startWith(undefined),
    );
  }
}
