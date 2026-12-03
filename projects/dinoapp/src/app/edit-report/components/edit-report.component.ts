import {ChangeDetectionStrategy, Component, ViewEncapsulation} from '@angular/core';
import {updateDashboardPrefs} from '@dino/core/data';
import {UserDataManager} from '@dino/core/users';
import {ThemeService} from '@dino/material/core';
import {Observable} from 'rxjs';
import {take} from 'rxjs/operators';
import {environment} from 'src/environments/environment';
import * as conf from '../conf';
import {loadingSpinner, themedImagePath} from '../../themed-images';

@Component({
  selector: 'dinoapp-edit-report',
  templateUrl: './edit-report.component.html',
  styleUrls: ['./edit-report.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
})
export class EditReportComponent {
  readonly lightSpinnerPath: string = loadingSpinner.light;
  readonly spinnerImagePath: Observable<string>;
  readonly allowMetricCreationFor: string[] | undefined =
    environment.metricsConfig.allowMetricCreationFor;
  readonly optionalMetrics: boolean = environment.metricsConfig.optionalReportMetrics;
  readonly secondaryMetricFieldsDisplayed: {
    [metricName: string]: string | string [];
  } | null = conf.secondaryMetricFieldsDisplayed;
  readonly baseDataChatAPIurl = environment.pandinoConfig.pandinoUrl;

  constructor(ts: ThemeService, udm: UserDataManager) {
    this.spinnerImagePath = themedImagePath(ts, loadingSpinner);
    // Ticks the "Look at a report" step of the home dashboard's checklist.
    udm
      .getActiveUserData()
      .pipe(take(1))
      .subscribe(ud =>
        updateDashboardPrefs(environment.dataConfig.instanceName, ud?.id, {reportVisited: true}),
      );
  }
}
