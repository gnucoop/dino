import {ChangeDetectionStrategy, Component} from '@angular/core';
import {FormSchema, FormSchemaManager} from '@dino/core/forms';
import {UserGroupManager} from '@dino/core/users';
import {combineLatest, Observable, of as obsOf} from 'rxjs';
import {catchError, distinctUntilChanged, map, startWith, switchMap, take} from 'rxjs/operators';
import {environment} from 'src/environments/environment';

import {adminItems, adminRoles} from '../../conf';
import {FormDataSummaryService} from '../../services/form-data-summary.service';
import {absoluteUrl, FormBar, formBars} from './admin-view';

export interface AdminShortcut {
  label: string;
  icon: string;
  svgIcon?: string;
  url: string;
}

interface AdminModel {
  thisWeek: number;
  thisMonth: number;
  /** How many forms have no record on the device, out of `forms`. */
  emptyForms: number;
  forms: number;
  bars: FormBar[];
  /** True while the records are read again: the figures shown may be stale. */
  updating: boolean;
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
 * Every number is counted on the device, from the dashboard's shared summary of
 * the records. A record still on a field worker's device is not counted until it
 * syncs, and the block says so.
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

  constructor(ugm: UserGroupManager, fsm: FormSchemaManager, summary: FormDataSummaryService) {
    const schemas: Observable<FormSchema[]> = fsm.list().pipe(
      take(1),
      catchError(() => obsOf([] as FormSchema[])),
    );
    this.model = ugm.isActiveUserAdmin(adminRoles).pipe(
      distinctUntilChanged(),
      switchMap(isAdmin => {
        if (!isAdmin) {
          return obsOf(null);
        }
        return combineLatest([summary.state, schemas]).pipe(
          map(([{summary: s, updating}, forms]): AdminModel | undefined => {
            if (s == null) {
              return undefined;
            }
            const perForm = forms.map(f => ({
              id: f.id,
              label: f.label ?? f.name ?? '',
              records: s.byForm[f.id] ?? 0,
            }));
            return {
              thisWeek: s.thisWeek,
              thisMonth: s.thisMonth,
              emptyForms: perForm.filter(f => f.records === 0).length,
              forms: perForm.length,
              bars: formBars(perForm),
              updating,
            };
          }),
          startWith(undefined),
        );
      }),
      catchError(() => obsOf(null)),
    );
  }
}
