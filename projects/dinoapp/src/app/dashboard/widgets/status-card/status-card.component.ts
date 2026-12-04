import {ChangeDetectionStrategy, Component} from '@angular/core';
import {Router} from '@angular/router';
import {FormDataManager} from '@dino/core/forms';
import {
  appLangToLocale,
  formatRelativeTime,
  SyncStatus,
  SyncStatusService,
} from '@dino/material/main-nav';
import {combineLatest, interval, merge, Observable, of as obsOf} from 'rxjs';
import {catchError, debounceTime, map, startWith, switchMap, take} from 'rxjs/operators';

import {ClockDrift, describeClockDrift} from '../../services/clock-check';
import {ClockCheckService} from '../../services/clock-check.service';
import {DashboardContextService} from '../../services/dashboard-context.service';
import {describeSyncStatus, describeUnsent, StatusCardView} from './status-card-view';

/**
 * The selector of the active user's drafts. `$invalid` is the name drafts had
 * before `dinoinvalid`, still found on records saved by older versions.
 * @param userDataId The active user's user_data id
 */
export function draftsSelector(userDataId: string) {
  return {
    user_data_ref_id: userDataId,
    $or: [{'data.dinoinvalid': true}, {'data.$invalid': true}],
  };
}

interface StatusCardModel {
  status: SyncStatus;
  view: StatusCardView;
  unsent: {label: string; detail: string};
  lastSync: string | null;
}

/**
 * "Your data on this device": whether what was collected here has reached the
 * server, with the connection, the changes to send, the drafts, and a sync button.
 *
 * It only reads the sync state and asks for a sync: it offers no logout and no
 * deletion, whatever the state.
 */
@Component({
  selector: 'dinoapp-status-card',
  templateUrl: './status-card.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class StatusCardComponent {
  readonly model: Observable<StatusCardModel>;

  /**
   * The active user's drafts, recounted when a record changes. Null while unknown.
   */
  readonly drafts: Observable<number | null>;

  /**
   * The device clock's drift from the server, worded; null when within
   * tolerance or not known.
   */
  readonly clock: Observable<{direction: ClockDrift['direction']; amount: string} | null>;

  constructor(
    private _syncStatus: SyncStatusService,
    private _fdm: FormDataManager,
    private _ctx: DashboardContextService,
    private _router: Router,
    clockCheck: ClockCheckService,
  ) {
    this.clock = combineLatest([clockCheck.offset, this._ctx.lang]).pipe(
      map(([offset, lang]) => {
        const drift = describeClockDrift(offset);
        return drift == null
          ? null
          : {direction: drift.direction, amount: formatDrift(drift, appLangToLocale(lang))};
      }),
    );

    this.model = combineLatest([
      this._syncStatus.status,
      this._ctx.lang,
      // Re-render periodically so "3 minutes ago" does not go stale.
      interval(30000).pipe(startWith(0)),
    ]).pipe(
      map(([status, lang]) => ({
        status,
        view: describeSyncStatus(status),
        unsent: describeUnsent(status),
        lastSync: status.lastSyncAt == null ? null : formatRelativeTime(status.lastSyncAt, lang),
      })),
    );

    this.drafts = this._ctx.activeUser.pipe(
      switchMap(user => {
        if (user == null) {
          return obsOf(null);
        }
        return merge(obsOf(null), this._fdm.collectionChanged.pipe(debounceTime(500))).pipe(
          switchMap(() => this._fdm.count(draftsSelector(user.id) as any)),
          catchError(() => obsOf(null)),
        );
      }),
    );
  }

  sync(): void {
    this._syncStatus.requestSync();
  }

  /**
   * Opens the drafts: the list of their form when they all belong to one form,
   * the list of forms otherwise.
   */
  finishDrafts(): void {
    this._ctx.activeUser
      .pipe(
        take(1),
        switchMap(user =>
          user == null
            ? obsOf([])
            : this._fdm.query({selector: draftsSelector(user.id) as any, limit: 200}),
        ),
        catchError(() => obsOf([])),
      )
      .subscribe(drafts => {
        const forms = [...new Set(drafts.map(d => d.form_schema_ref_id))];
        this._router.navigate(forms.length === 1 ? ['/forms', forms[0]] : ['/forms']);
      });
  }
}

/**
 * "3 hours", "2 days", in the user's language.
 * @param drift The drift
 * @param locale The locale
 */
function formatDrift(drift: ClockDrift, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: drift.unit,
      unitDisplay: 'long',
    }).format(drift.amount);
  } catch {
    return `${drift.amount} ${drift.unit}${drift.amount === 1 ? '' : 's'}`;
  }
}
