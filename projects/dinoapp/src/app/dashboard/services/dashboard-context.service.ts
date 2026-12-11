import {Injectable} from '@angular/core';
import {NetworkStatusService} from '@dino/core/auth';
import {
  CollectionChangedEvent,
  DashboardPrefs,
  dashboardPrefsChanges,
  DataService,
  readDashboardPrefs,
  updateDashboardPrefs,
} from '@dino/core/data';
import {UserData, UserDataManager} from '@dino/core/users';
import {TranslocoService} from '@jsverse/transloco';
import {combineLatest, merge, Observable, of as obsOf} from 'rxjs';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  exhaustMap,
  filter,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
  takeWhile,
} from 'rxjs/operators';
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
   *
   * On a first sync the document may arrive after `getActiveUserData` has given
   * up, so a null is read again after each replication cycle, until found.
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

  /**
   * Emits once when no replication is running, or at once offline.
   */
  private readonly _idle: Observable<unknown>;

  constructor(
    udm: UserDataManager,
    trs: TranslocoService,
    private _dataService: DataService,
    network: NetworkStatusService,
  ) {
    this._idle = combineLatest([_dataService.isSyncing, network.isOnline$]).pipe(
      filter(([syncing, online]) => !syncing || !online),
      take(1),
    );
    this.activeUser = merge(obsOf(null), _dataService.replicationCycleComplete).pipe(
      exhaustMap(() => udm.getActiveUserData().pipe(catchError(() => obsOf(null)))),
      takeWhile(user => user == null, true),
      distinctUntilChanged((a, b) => a?.id === b?.id),
      shareReplay({bufferSize: 1, refCount: true}),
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
   * When a widget should read its collection again: at once, after a change made
   * on this device, and when a replication cycle completes. Not on each batch a
   * pull writes: on a device with thousands of records a widget's read takes
   * longer than the gap between two batches, so it never finished, and the reads
   * piled up holding the replication's writes back on the same store.
   *
   * Each emission waits until no replication is running, for the same reason.
   * @param changes The collection's change events, from its model manager
   */
  refreshes(changes: Observable<CollectionChangedEvent>): Observable<void> {
    const madeHere = changes.pipe(
      filter(
        cc => cc.action !== 'changed data pulled' && cc.action !== 'replication cycle complete',
      ),
    );
    return merge(
      obsOf(null),
      merge(madeHere, this._dataService.replicationCycleComplete).pipe(debounceTime(500)),
    ).pipe(
      switchMap(() => this._idle),
      map(() => undefined),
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
