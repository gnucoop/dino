import {ChangeDetectionStrategy, Component} from '@angular/core';
import {Router} from '@angular/router';
import {Notification, NotificationManager} from '@dino/core/notifications';
import {formatRelativeTime} from '@dino/material/main-nav';
import {combineLatest, merge, Observable, of as obsOf} from 'rxjs';
import {catchError, debounceTime, map, startWith, switchMap, take} from 'rxjs/operators';

import {DashboardContextService} from '../../services/dashboard-context.service';

/**
 * How many notifications the block lists.
 */
export const NOTIFICATIONS_LIMIT = 3;

export interface NotificationRow {
  notification: Notification & {read: boolean};
  when: string;
}

/**
 * The user's latest notifications, with a link to the full list.
 */
@Component({
  selector: 'dinoapp-notifications-widget',
  templateUrl: './notifications-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class NotificationsWidgetComponent {
  /**
   * The rows; undefined while loading.
   */
  readonly rows: Observable<NotificationRow[] | undefined>;

  constructor(
    private _nm: NotificationManager,
    private _ctx: DashboardContextService,
    private _router: Router,
  ) {
    const notifications = this._ctx.activeUser.pipe(
      switchMap(user =>
        merge(obsOf(null), this._nm.collectionChanged.pipe(debounceTime(500))).pipe(
          switchMap(() => this._nm.getLastNotifications(user?.id ?? null, NOTIFICATIONS_LIMIT)),
        ),
      ),
      catchError(() => obsOf([])),
    );
    this.rows = combineLatest([notifications, this._ctx.lang]).pipe(
      map(([list, lang]) =>
        list.map(notification => {
          const at = Date.parse(notification.updated_at ?? notification.created_at ?? '');
          return {notification, when: isNaN(at) ? '' : formatRelativeTime(at, lang)};
        }),
      ),
      startWith(undefined),
    );
  }

  /**
   * Marks a notification read and follows its link, when it has one.
   * @param notification The notification
   */
  open(notification: Notification & {read: boolean}): void {
    if (!notification.read) {
      this._ctx.activeUser
        .pipe(
          take(1),
          switchMap(user =>
            user == null ? obsOf(null) : this._nm.markNotificationAsRead(notification, user.id),
          ),
          catchError(() => obsOf(null)),
        )
        .subscribe();
    }
    if (notification.redirect_url) {
      this._router.navigateByUrl(notification.redirect_url);
    }
  }
}
