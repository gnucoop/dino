import {ChangeDetectionStrategy, Component} from '@angular/core';
import {appLangToLocale} from '@dino/material/main-nav';
import {combineLatest, Observable} from 'rxjs';
import {map, startWith} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {FormDataSummaryService, summaryOf} from '../../services/form-data-summary.service';
import {WeekBar, weekBars} from './my-week-view';

interface MyWeekModel {
  bars: WeekBar[];
  total: number;
}

/**
 * "My week": how many records the user created on each of the last seven days,
 * from the dashboard's shared summary.
 */
@Component({
  selector: 'dinoapp-my-week-widget',
  templateUrl: './my-week-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class MyWeekWidgetComponent {
  /**
   * The chart; undefined while loading.
   */
  readonly model: Observable<MyWeekModel | undefined>;

  constructor(ctx: DashboardContextService, summary: FormDataSummaryService) {
    this.model = combineLatest([summaryOf(summary.state), ctx.lang]).pipe(
      map(([s, lang]) => ({
        bars: weekBars(s.ownByDay, appLangToLocale(lang)),
        total: s.ownByDay.reduce((sum, d) => sum + d.records, 0),
      })),
      startWith(undefined),
    );
  }
}
