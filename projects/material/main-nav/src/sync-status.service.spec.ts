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

import {EventEmitter} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {NetworkStatusService} from '@dino/core/auth';
import {CollectionChangedEvent, DataService} from '@dino/core/data';
import {BehaviorSubject, firstValueFrom, Subject} from 'rxjs';

import {formatRelativeTime} from './relative-time';
import {SyncStatus, SyncStatusService} from './sync-status.service';

describe('SyncStatusService', () => {
  let collectionChanged: Subject<CollectionChangedEvent>;
  let replicationCycleComplete: EventEmitter<void>;
  let problemSyncing: BehaviorSubject<string[]>;
  let abandoned: string[];
  let online: BehaviorSubject<boolean>;
  let runSync: ReturnType<typeof vi.fn>;
  let service: SyncStatusService;

  const current = (): Promise<SyncStatus> => firstValueFrom(service.status);

  beforeEach(() => {
    collectionChanged = new Subject<CollectionChangedEvent>();
    replicationCycleComplete = new EventEmitter<void>();
    problemSyncing = new BehaviorSubject<string[]>([]);
    abandoned = [];
    online = new BehaviorSubject<boolean>(true);
    runSync = vi.fn();
    const dataService = {
      collectionChanged,
      replicationCycleComplete,
      problemSyncing,
      get abandonedCollections() {
        return abandoned;
      },
      isSyncing: new BehaviorSubject<boolean>(false),
      lastSyncAt: new BehaviorSubject<number | null>(null),
      config: {syncOptions: {}},
      runSync,
    };
    TestBed.configureTestingModule({
      providers: [
        SyncStatusService,
        {provide: DataService, useValue: dataService},
        {provide: NetworkStatusService, useValue: {isOnline$: online}},
      ],
    });
    service = TestBed.inject(SyncStatusService);
  });

  it('does not know whether anything is unsent before the first cycle', async () => {
    expect((await current()).unsent).toBe('unknown');
  });

  it('marks changes as unsent until a cycle completes', async () => {
    collectionChanged.next({timestamp: 1, collection: 'form_data', action: 'insert'});
    expect((await current()).unsent).toBe('some');
    replicationCycleComplete.emit();
    expect((await current()).unsent).toBe('none');
    collectionChanged.next({timestamp: 2, collection: 'form_data', action: 'update'});
    expect((await current()).unsent).toBe('some');
  });

  it('ignores the event that announces the end of a cycle', async () => {
    replicationCycleComplete.emit();
    collectionChanged.next({
      timestamp: 1,
      collection: 'form_data',
      action: 'replication cycle complete',
    });
    expect((await current()).unsent).toBe('none');
  });

  it('tells an expired session from a refused or a failing collection', async () => {
    problemSyncing.next(['form_data', 'authentication']);
    expect((await current()).problem).toBe('auth');
    abandoned = ['form_data'];
    problemSyncing.next(['form_data']);
    expect((await current()).problem).toBe('refused');
    abandoned = [];
    problemSyncing.next(['form_data']);
    expect((await current()).problem).toBe('collections');
    problemSyncing.next([]);
    expect((await current()).problem).toBeNull();
  });

  it('follows the connection', async () => {
    online.next(false);
    expect((await current()).online).toBe(false);
  });

  it('hands a sync request to the navigation when it listens', () => {
    const heard = vi.fn();
    const sub = service.syncRequests.subscribe(heard);
    service.requestSync();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(runSync).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('runs the replications itself when nothing listens', () => {
    service.requestSync();
    expect(runSync).toHaveBeenCalledTimes(1);
  });
});

describe('formatRelativeTime', () => {
  it('rounds under a minute to the current one, and falls back to English', () => {
    const now = 1_000_000_000;
    expect(formatRelativeTime(now - 10_000, 'ENG', now)).toBe('this minute');
    expect(formatRelativeTime(now - 3 * 60_000, 'ENG', now)).toBe('3 minutes ago');
    expect(formatRelativeTime(now - 3 * 60_000, 'XYZ', now)).toBe('3 minutes ago');
    expect(formatRelativeTime(now - 2 * 3600_000, 'ITA', now)).toBe('2 ore fa');
  });
});
