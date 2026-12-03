import {ChangeDetectionStrategy, Component} from '@angular/core';
import {PermissionContextService} from '@dino/core/data';
import {FormDataManager, FormSchema, FormSchemaManager} from '@dino/core/forms';
import {combineLatest, forkJoin, Observable, of as obsOf} from 'rxjs';
import {catchError, distinctUntilChanged, map, startWith, switchMap, take} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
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
    fdm: FormDataManager,
    ctx: DashboardContextService,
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
    // The forms of the user's latest records, to put the ones in use first.
    const recentIds: Observable<string[]> = ctx.activeUser.pipe(
      switchMap(user =>
        user == null
          ? obsOf([])
          : fdm.query({
              selector: {user_data_ref_id: user.id, is_deleted: {$ne: true}},
              sort: [{updated_at: 'desc'}],
              limit: 50,
            }),
      ),
      map(records => records.map(r => r.form_schema_ref_id)),
      catchError(() => obsOf([])),
    );

    this.model = combineLatest([schemas, recentIds]).pipe(
      switchMap(([all, recent]) => {
        if (all.length === 0) {
          return obsOf(null);
        }
        const shown = orderCollectForms(all, recent);
        const counts = shown.map(s =>
          fdm.count({form_schema_ref_id: s.id} as any).pipe(catchError(() => obsOf(null))),
        );
        return forkJoin(counts).pipe(
          map(records => ({
            more: all.length > shown.length,
            tiles: shown.map((s, i) => ({
              id: s.id,
              label: s.label ?? s.name,
              icon: s.icon && !s.icon.includes('icon-') ? s.icon : 'assignment',
              svgIcon: s.icon?.includes('icon-') ? s.icon : null,
              tone: tileTone(s.id),
              records: records[i],
            })),
          })),
        );
      }),
      catchError(() => obsOf(null)),
      startWith(undefined),
    );
  }
}
