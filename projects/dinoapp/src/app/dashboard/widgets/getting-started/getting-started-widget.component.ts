import {ChangeDetectionStrategy, Component} from '@angular/core';
import {Router} from '@angular/router';
import {SyncStatus, SyncStatusService} from '@dino/material/main-nav';
import {combineLatest, Observable, of as obsOf} from 'rxjs';
import {distinctUntilChanged, map, startWith, switchMap} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';
import {FormDataSummaryService, summaryOf} from '../../services/form-data-summary.service';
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
    summary: FormDataSummaryService,
  ) {
    const hasRecords = summaryOf(summary.state).pipe(
      map(s => s.ownCount > 0),
      distinctUntilChanged(),
    );
    // A closed checklist goes away at once, without waiting for the records.
    this.model = this._ctx.prefs.pipe(
      switchMap(prefs =>
        prefs.gettingStartedDismissed
          ? obsOf(null)
          : combineLatest([hasRecords, this._syncStatus.status]).pipe(
              map(([records, status]) => ({
                checklist: deriveChecklist(records, status, prefs),
                status,
              })),
            ),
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
