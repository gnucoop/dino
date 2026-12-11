import {ChangeDetectionStrategy, Component} from '@angular/core';
import {Router} from '@angular/router';
import {FormDataManager} from '@dino/core/forms';
import {SyncStatus, SyncStatusService} from '@dino/material/main-nav';
import {combineLatest, Observable, of as obsOf} from 'rxjs';
import {catchError, map, startWith, switchMap} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {ChecklistState, deriveChecklist} from './getting-started-view';

interface GettingStartedModel {
  checklist: ChecklistState;
  status: SyncStatus;
}

/**
 * "Get started with Dino": three steps for a new user, derived from what they
 * have already done, until they close it.
 */
@Component({
  selector: 'dinoapp-getting-started-widget',
  templateUrl: './getting-started-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GettingStartedWidgetComponent {
  /**
   * The checklist; null when closed, undefined while loading.
   */
  readonly model: Observable<GettingStartedModel | null | undefined>;

  constructor(
    private _ctx: DashboardContextService,
    private _syncStatus: SyncStatusService,
    private _router: Router,
    fdm: FormDataManager,
  ) {
    const hasRecords = this._ctx.activeUser.pipe(
      switchMap(user =>
        user == null
          ? obsOf(false)
          : this._ctx.refreshes(fdm.collectionChanged).pipe(
              // One record is enough to know: with no sort the query walks the primary
              // index and stops at the first match, where a count reads them all.
              switchMap(() =>
                fdm.query({
                  selector: {user_data_ref_id: user.id, is_deleted: {$ne: true}} as any,
                  limit: 1,
                }),
              ),
              map(found => found.length > 0),
            ),
      ),
      catchError(() => obsOf(false)),
    );
    this.model = combineLatest([hasRecords, this._syncStatus.status, this._ctx.prefs]).pipe(
      map(([records, status, prefs]) =>
        prefs.gettingStartedDismissed
          ? null
          : {checklist: deriveChecklist(records, status, prefs), status},
      ),
      startWith(undefined),
    );
  }

  /**
   * First step: brings the "Start collecting" block into view, or opens the
   * list of forms when the dashboard does not show it.
   */
  start(): void {
    const target = document.getElementById('dino-home-collect-title');
    if (target != null) {
      target.scrollIntoView({behavior: 'smooth', block: 'start'});
    } else {
      this._router.navigate(['/forms']);
    }
  }

  sync(): void {
    this._syncStatus.requestSync();
  }

  openReports(): void {
    this._router.navigate(['/reports']);
  }

  dismiss(): void {
    this._ctx.updatePrefs({gettingStartedDismissed: true});
  }
}
