import {ChangeDetectionStrategy, Component, ViewEncapsulation} from '@angular/core';
import {UserGroupManager} from '@dino/core/users';
import {Observable, of as obsOf} from 'rxjs';
import {environment} from 'src/environments/environment';

@Component({
  selector: 'dinoapp-forms-collect',
  templateUrl: './forms-collect.component.html',
  styleUrls: ['./forms-collect.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
})
export class FormsCollectComponent {
  readonly secondaryMetricFieldsDisplayed: {
    [metricName: string]: string | string [];
  } | null = environment.metricsConfig.secondaryMetricFieldsDisplayed;
  readonly noFormsMessage =
    'There are not any Forms currently available. Please add a Form to start collecting data.';

  readonly optionalMetrics: boolean = environment.metricsConfig.optionalFormMetrics;

  /**
   * True if the archived forms are listed: always for admins, for the other users only
   * when `formsConfig.archivedGroup` is not false.
   */
  readonly showArchivedGroup: Observable<boolean>;

  constructor(ugm: UserGroupManager) {
    this.showArchivedGroup =
      environment.formsConfig.archivedGroup !== false
        ? obsOf(true)
        : ugm.isActiveUserAdmin(environment.usersConfig.adminRoles ?? ['admin']);
  }
}
