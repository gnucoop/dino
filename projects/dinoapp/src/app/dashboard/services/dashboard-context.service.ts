import {Injectable} from '@angular/core';
import {UserData, UserDataManager} from '@dino/core/users';
import {TranslocoService} from '@jsverse/transloco';
import {Observable, of as obsOf} from 'rxjs';
import {catchError, shareReplay, startWith} from 'rxjs/operators';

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

  constructor(udm: UserDataManager, trs: TranslocoService) {
    this.activeUser = udm.getActiveUserData().pipe(
      catchError(() => obsOf(null)),
      shareReplay({bufferSize: 1, refCount: false}),
    );
    this.lang = trs.langChanges$.pipe(startWith(trs.getActiveLang()));
  }
}
