import {ChangeDetectionStrategy, Component, ViewEncapsulation} from '@angular/core';
import {appLangToLocale} from '@dino/material/main-nav';
import {combineLatest, Observable} from 'rxjs';
import {map} from 'rxjs/operators';
import {DashboardWidgetId} from 'src/environments/environment-interface';
import {environment} from 'src/environments/environment';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {FormDataSummaryService} from '../../services/form-data-summary.service';
import {MetricChipsService} from '../../services/metric-chips.service';
import {DashboardSlot, layoutWidgets} from './home-layout';

/**
 * The blocks shown when the environment does not choose them, in this order.
 */
export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetId[] = [
  'status',
  // A row of three thirds.
  'my-week',
  'pinned-reports',
  'saved-views',
  'uploads',
  'admin',
  'getting-started',
  'collect',
  'continue',
  'notifications',
];

/**
 * The blocks this version of the dashboard can draw. An id listed in the
 * environment but not here is skipped, so a newer configuration cannot break
 * an older build.
 */
const AVAILABLE_WIDGETS = new Set<DashboardWidgetId>([
  'status',
  'getting-started',
  'collect',
  'continue',
  'notifications',
  'pinned-reports',
  'admin',
  'uploads',
  'my-week',
  'saved-views',
]);

/**
 * The home dashboard: the page every user lands on, made of independent blocks
 * that each load, and fail, on their own.
 */
@Component({
  selector: 'dinoapp-dashboard-home',
  templateUrl: './dashboard-home.component.html',
  styleUrls: ['./dashboard-home.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  providers: [DashboardContextService, FormDataSummaryService, MetricChipsService],
  standalone: false,
})
export class DashboardHomeComponent {
  readonly layout: DashboardSlot[] = layoutWidgets(
    (environment.layoutConfig.dashboardWidgets ?? DEFAULT_DASHBOARD_WIDGETS).filter(id =>
      AVAILABLE_WIDGETS.has(id),
    ),
  );

  /**
   * "Leila · Wednesday 2 December": the first name, when known, and today's date.
   */
  readonly greeting: Observable<{name: string | null; date: string}>;

  constructor(ctx: DashboardContextService) {
    this.greeting = combineLatest([ctx.activeUser, ctx.lang]).pipe(
      map(([user, lang]) => {
        const name = user?.full_name?.trim().split(/\s+/)[0] || null;
        let date: string;
        try {
          date = new Intl.DateTimeFormat(appLangToLocale(lang), {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          }).format(new Date());
        } catch {
          date = new Date().toDateString();
        }
        return {name, date};
      }),
    );
  }
}
