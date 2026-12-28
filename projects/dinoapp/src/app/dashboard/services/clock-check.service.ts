import {Injectable} from '@angular/core';
import {NetworkStatusService} from '@dino/core/auth';
import {DataService} from '@dino/core/data';
import {EMPTY, from, Observable, of as obsOf, timer} from 'rxjs';
import {distinctUntilChanged, filter, shareReplay, startWith, switchMap} from 'rxjs/operators';
import {environment} from 'src/environments/environment';

import {clockOffset, healthUrl} from './clock-check';

/**
 * How often the clock is measured again while online.
 */
export const CLOCK_CHECK_EVERY_MS = 15 * 60 * 1000;

/**
 * Compares the device clock with the Dino server's.
 *
 * A wrong device clock upsets what the sync compares with the server: token
 * expiry, the dates stamped on records, the "sent" hints. This only measures
 * and reports; it changes no clock, blocks nothing and leads to no logout.
 *
 * It reads the `Date` header of the backend's health probe, which the browser
 * lets the app read only when the backend lists `Date` in
 * Access-Control-Expose-Headers. Until then the offset stays unknown and
 * nothing is shown.
 */
@Injectable({providedIn: 'root'})
export class ClockCheckService {
  /**
   * The device clock minus the server's, in ms; null until known. Offline, or
   * after a failed measure, the last known value stays.
   */
  readonly offset: Observable<number | null>;

  constructor(network: NetworkStatusService, dataService: DataService) {
    const url =
      dataService.config?.syncOptions?.backendless === true
        ? null
        : healthUrl(environment.dataConfig.syncGraphQLUrl);
    this.offset =
      url == null
        ? obsOf(null)
        : network.isOnline$.pipe(
            distinctUntilChanged(),
            switchMap(online =>
              online
                ? timer(0, CLOCK_CHECK_EVERY_MS).pipe(switchMap(() => from(measure(url))))
                : EMPTY,
            ),
            filter((offset): offset is number => offset != null),
            startWith(null),
            distinctUntilChanged(),
            shareReplay({bufferSize: 1, refCount: false}),
          );
  }
}

async function measure(url: string): Promise<number | null> {
  try {
    const sentAt = Date.now();
    const response = await fetch(url, {cache: 'no-store', credentials: 'omit'});
    const receivedAt = Date.now();
    return clockOffset(sentAt, receivedAt, response.headers.get('date'));
  } catch {
    return null;
  }
}
