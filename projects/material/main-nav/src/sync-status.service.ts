/**
 * @license
 * Copyright (C) Gnucoop soc. coop.
 *
 * This file is part of the Dino (dino).
 *
 * Dino (dino) is free software: you can redistribute it and/or
 * modify it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the License,
 * or (at your option) any later version.
 *
 * Dino (dino) is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero
 * General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Dino (dino).
 * If not, see http://www.gnu.org/licenses/.
 *
 */

import {Injectable, OnDestroy} from '@angular/core';
import {NetworkStatusService} from '@dino/core/auth';
import {DataService} from '@dino/core/data';
import {BehaviorSubject, combineLatest, Observable, Subject, Subscription} from 'rxjs';
import {distinctUntilChanged, filter, map, shareReplay, startWith} from 'rxjs/operators';

/**
 * Whether this device holds changes the server has not received yet.
 *
 * - `unknown`: no replication cycle has completed since the app started, and
 *   nothing was changed meanwhile, so there is no way to tell yet.
 * - `some`: something changed after the last completed cycle.
 * - `none`: a cycle completed after the last change.
 */
export type UnsentState = 'unknown' | 'some' | 'none';

/**
 * Why the sync is not going through, when it is not.
 *
 * - `auth`: the session could not be renewed; only a new login fixes it.
 * - `refused`: the server refused a collection, and the sync gave up on it.
 * - `collections`: some collections failed and will be retried.
 */
export type SyncProblem = 'auth' | 'refused' | 'collections';

/**
 * The state of the sync as the user should see it.
 */
export interface SyncStatus {
  /** True when the device has a network connection. */
  online: boolean;
  /** True while a replication is running. */
  syncing: boolean;
  /** When the last replication cycle completed, in epoch ms; null if never. */
  lastSyncAt: number | null;
  /** Whether changes are waiting to be sent. */
  unsent: UnsentState;
  /** Why the sync is not going through, or null when it is. */
  problem: SyncProblem | null;
  /** True when the app runs without a backend, so there is nothing to sync with. */
  backendless: boolean;
}

/**
 * One place for the sync state shown to the user, so the sidebar and the
 * dashboard can never disagree about it.
 *
 * It only reads what `DataService` already publishes: it does not start, stop or
 * change any replication. Asking for a sync goes through `requestSync`, which
 * the main navigation answers with its own sync action, so that an expired
 * session or a refused collection are explained the same way wherever the
 * request comes from.
 */
@Injectable({providedIn: 'root'})
export class SyncStatusService implements OnDestroy {
  private readonly _unsent = new BehaviorSubject<UnsentState>('unknown');

  /**
   * Whether changes are waiting to be sent, as last known.
   *
   * Set to `some` by any local change, and back to `none` when a replication
   * cycle completes. It is the flag the sidebar has always used, and it is a
   * flag, not a count: RxDB does not expose how many documents are still to push.
   */
  readonly unsent: Observable<UnsentState> = this._unsent.pipe(distinctUntilChanged());

  /**
   * The full sync state, replayed to late subscribers.
   */
  readonly status: Observable<SyncStatus>;

  private readonly _syncRequests = new Subject<void>();

  /**
   * Emits each time someone asks for a sync through `requestSync`.
   * The main navigation listens to it and runs its own sync action.
   */
  readonly syncRequests: Observable<void> = this._syncRequests.asObservable();

  private readonly _subs = new Subscription();

  constructor(private _dataService: DataService, networkStatus: NetworkStatusService) {
    this._subs.add(
      this._dataService.collectionChanged
        .pipe(filter(cc => cc.action !== 'replication cycle complete'))
        .subscribe(() => this._unsent.next('some')),
    );
    this._subs.add(
      this._dataService.replicationCycleComplete.subscribe(() => this._unsent.next('none')),
    );

    const problem: Observable<SyncProblem | null> = this._dataService.problemSyncing.pipe(
      map(collections => {
        if (collections.indexOf('authentication') >= 0) {
          return 'auth';
        }
        if (this._dataService.abandonedCollections.length > 0) {
          return 'refused';
        }
        return collections.length > 0 ? 'collections' : null;
      }),
    );

    const backendless = this._dataService.config?.syncOptions?.backendless === true;

    this.status = combineLatest([
      networkStatus.isOnline$,
      this._dataService.isSyncing.pipe(startWith(false)),
      this._dataService.lastSyncAt,
      this.unsent,
      problem,
    ]).pipe(
      map(([online, syncing, lastSyncAt, unsent, problem]) => ({
        online,
        syncing,
        lastSyncAt,
        unsent,
        problem,
        backendless,
      })),
      shareReplay({bufferSize: 1, refCount: true}),
    );
  }

  /**
   * Asks for a sync.
   *
   * The main navigation answers it with the same action as its sync icon. When
   * nothing is listening (a page without the navigation), the replications are
   * simply run again.
   */
  requestSync(): void {
    if (this._syncRequests.observed) {
      this._syncRequests.next();
    } else {
      this._dataService.runSync();
    }
  }

  ngOnDestroy(): void {
    this._subs.unsubscribe();
  }
}
