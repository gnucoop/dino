import {ChangeDetectionStrategy, Component} from '@angular/core';
import {FormDataManager, FormSchema, FormSchemaManager} from '@dino/core/forms';
import {UserGroupManager} from '@dino/core/users';
import {forkJoin, Observable, of as obsOf} from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  map,
  startWith,
  switchMap,
  take,
} from 'rxjs/operators';
import {environment} from 'src/environments/environment';

import {adminItems, adminRoles} from '../../conf';
import {DashboardContextService} from '../../services/dashboard-context.service';
import {absoluteUrl, FormBar, formBars, periodStarts} from './admin-view';

export interface AdminShortcut {
  label: string;
  icon: string;
  svgIcon?: string;
  url: string;
}

interface AdminModel {
  thisWeek: number | null;
  thisMonth: number | null;
  /** How many forms have no record on the device, out of `forms`. */
  emptyForms: number;
  forms: number;
  bars: FormBar[];
}

/**
 * The admin entries of the menu, plus Languages, which the sidebar shows as
 * "Translations" but the menu config does not list.
 */
const ADMIN_SHORTCUTS: AdminShortcut[] = [
  ...adminItems.map(item => ({
    label: item.label,
    icon: item.icon,
    svgIcon: item.svgIcon,
    url: absoluteUrl(item.url),
  })),
  {
    label: 'Translations',
    icon: 'translate',
    svgIcon: environment.customSvgIcons?.translations,
    url: '/languages',
  },
];

/**
 * The administration block, for admins only: how collection is going on the
 * data this device holds, and the way to the admin pages.
 *
 * Every number is counted on the device, without loading the records where an
 * index allows it. A record still on a field worker's device is not counted
 * until it syncs, and the block says so.
 */
@Component({
  selector: 'dinoapp-admin-widget',
  templateUrl: './admin-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class AdminWidgetComponent {
  readonly shortcuts = ADMIN_SHORTCUTS;

  /**
   * The figures; null for a user who is not an admin, undefined while loading.
   */
  readonly model: Observable<AdminModel | null | undefined>;

  constructor(
    ugm: UserGroupManager,
    fdm: FormDataManager,
    fsm: FormSchemaManager,
    ctx: DashboardContextService,
  ) {
    this.model = ugm.isActiveUserAdmin(adminRoles).pipe(
      distinctUntilChanged(),
      switchMap(isAdmin => {
        if (!isAdmin) {
          return obsOf(null);
        }
        return ctx.refreshes(fdm.collectionChanged).pipe(
          switchMap(() => this._figures(fdm, fsm)),
          startWith(undefined),
        );
      }),
      catchError(() => obsOf(null)),
    );
  }

  private _figures(fdm: FormDataManager, fsm: FormSchemaManager): Observable<AdminModel> {
    const {week, month} = periodStarts(new Date());
    // created_at holds the day only, so a string comparison on it is a date one.
    const since = (day: string) =>
      fdm
        .count({created_at: {$gte: day}} as any)
        .pipe(catchError(() => obsOf<number | null>(null)));
    // One read for all the forms: form_schema_ref_id has no index, so a count per
    // form would read every record once per form, and on a device with thousands of
    // records those reads held the other blocks and the sync back for minutes.
    const perForm: Observable<{id: string; label: string; records: number}[]> = fsm.list().pipe(
      take(1),
      switchMap((schemas: FormSchema[]) =>
        schemas.length === 0
          ? obsOf([])
          : fdm.countBy('form_schema_ref_id').pipe(
              catchError(() => obsOf(new Map<string, number>())),
              map(byForm =>
                schemas.map(s => ({
                  id: s.id,
                  label: s.label ?? s.name ?? '',
                  records: byForm.get(s.id) ?? 0,
                })),
              ),
            ),
      ),
      catchError(() => obsOf([])),
    );
    return forkJoin([since(week), since(month), perForm]).pipe(
      map(([thisWeek, thisMonth, forms]) => ({
        thisWeek,
        thisMonth,
        emptyForms: forms.filter(f => f.records === 0).length,
        forms: forms.length,
        bars: formBars(forms),
      })),
    );
  }
}
