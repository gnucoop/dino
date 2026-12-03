import {Injectable} from '@angular/core';
import {
  DashboardPrefs,
  dashboardPrefsChanges,
  readDashboardPrefs,
  updateDashboardPrefs,
} from '@dino/core/data';
import {UserData, UserDataManager} from '@dino/core/users';
import {TranslocoService} from '@jsverse/transloco';
import {Observable, of as obsOf} from 'rxjs';
import {catchError, map, shareReplay, startWith, switchMap, take} from 'rxjs/operators';
import {environment} from 'src/environments/environment';

/**
 * What every widget of the home dashboard needs to know, read once per page.
 *
 * Provided by the home dashboard component, so it lives as long as the page.
 */
@Injectable()
export class DashboardContextService {
  /**
   * The active user's user_data document, or null when it cannot be read.
   * Records point to it through `user_data_ref_id`.
   */
  readonly activeUser: Observable<UserData | null>;

  /**
   * The active Dino language code, eg. 'ITA'.
   */
  readonly lang: Observable<string>;

  /**
   * The active user's dashboard preferences on this device, following every change.
   */
  readonly prefs: Observable<DashboardPrefs>;

  readonly instanceName: string = environment.dataConfig.instanceName;

  constructor(udm: UserDataManager, trs: TranslocoService) {
    this.activeUser = udm.getActiveUserData().pipe(
      catchError(() => obsOf(null)),
      shareReplay({bufferSize: 1, refCount: false}),
    );
    this.lang = trs.langChanges$.pipe(startWith(trs.getActiveLang()));
    this.prefs = this.activeUser.pipe(
      switchMap(user =>
        dashboardPrefsChanges.pipe(
          startWith(null),
          map(() => readDashboardPrefs(this.instanceName, user?.id)),
        ),
      ),
      shareReplay({bufferSize: 1, refCount: true}),
    );
  }

  /**
   * Changes the active user's dashboard preferences.
   * @param change The fields to change, or a function of the current preferences
   */
  updatePrefs(
    change: Partial<DashboardPrefs> | ((prefs: DashboardPrefs) => Partial<DashboardPrefs>),
  ): void {
    this.activeUser
      .pipe(take(1))
      .subscribe(user => updateDashboardPrefs(this.instanceName, user?.id, change));
  }
}
