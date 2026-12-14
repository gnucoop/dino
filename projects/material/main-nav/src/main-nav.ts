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

import {animate, keyframes, state, style, transition, trigger} from '@angular/animations';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  HostBinding,
  Input,
  isDevMode,
  OnDestroy,
  ViewChild,
  ViewEncapsulation,
} from '@angular/core';
import {MatDialog, MatDialogConfig} from '@angular/material/dialog';
import {MatSidenav} from '@angular/material/sidenav';
import {MatSnackBar} from '@angular/material/snack-bar';
import {NavigationEnd, NavigationStart, Router} from '@angular/router';
import {AuthService, NetworkStatusService} from '@dino/core/auth';
import {DataService, InsertModel, MetricsService, PermissionContextService} from '@dino/core/data';
import {Notification, NotificationManager} from '@dino/core/notifications';
import {UserDataManager, UserGroupManager} from '@dino/core/users';
import {BreakpointObserverService} from '@dino/material/breakpoint-observer';
import {buildInitials, ShellContextService, ThemeService} from '@dino/material/core';
import {LangService} from '@dino/material/lang-selector';
import {groupNotifications, NotificationEntry, NotificationGroup} from './notification-groups';
import {TranslocoService} from '@jsverse/transloco';
import {RxError, RxTypeError} from 'rxdb';
import {
  BehaviorSubject,
  combineLatest,
  forkJoin,
  interval,
  merge,
  Observable,
  of as obsOf,
  Subscription,
  timer,
} from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  mapTo,
  shareReplay,
  skipWhile,
  startWith,
  switchMap,
  take,
  tap,
  throttleTime,
  withLatestFrom,
} from 'rxjs/operators';

import {Section} from './section-interface';
import {
  SessionDeleteBlock,
  SessionDialog,
  SessionDialogData,
  SessionDialogKind,
  SessionDialogResult,
} from './session-dialog';
import {TokensService} from '@dino/material/stripe-payment';
import {UserAreaPanelType} from '@dino/material/user-area';
import {UITourService} from '@dino/material/ui-tour-service';

/**
 * Maps the Dino language codes to the BCP 47 locales understood by Intl, used to
 * localize the relative "last synchronized" time.
 */
const APP_LANG_TO_LOCALE: {[appLang: string]: string} = {
  AR: 'ar',
  ENG: 'en',
  ESP: 'es',
  FRA: 'fr',
  ITA: 'it',
  PRT: 'pt',
  UKR: 'uk',
};

const DEFAULT_RELATIVE_TIME_LOCALE = 'en';

/**
 * The units used to render a relative time, from the coarsest to the finest.
 */
const RELATIVE_TIME_UNITS: {unit: Intl.RelativeTimeFormatUnit; secondsInUnit: number}[] = [
  {unit: 'day', secondsInUnit: 86400},
  {unit: 'hour', secondsInUnit: 3600},
  {unit: 'minute', secondsInUnit: 60},
];

/**
 * Dino Main component, containing the toolbar and the sidebar navigation.
 */
@Component({
  selector: 'dino-main-nav',
  templateUrl: 'main-nav.html',
  styleUrls: ['main-nav.scss'],
  animations: [
    trigger('loadComponent', [
      state(
        'ready',
        style({
          opacity: 1,
        }),
      ),
      state(
        'loading',
        style({
          opacity: 0,
        }),
      ),
      transition('ready => loading', [animate('0.3s')]),
      transition('loading => ready', [animate('2s')]),
      transition(':enter', [style({opacity: 0}), animate('2000ms', style({opacity: 1}))]),
      transition(':leave', [animate('300ms', style({opacity: 0}))]),
    ]),
    trigger('notificationRing', [
      transition('a <=> b', [
        animate(
          '4s',
          keyframes([
            style({transform: 'rotate(0)', offset: 0}),
            style({transform: 'rotate(20deg)', offset: 0.01}),
            style({transform: 'rotate(-19deg)', offset: 0.03}),
            style({transform: 'rotate(18deg)', offset: 0.05}),
            style({transform: 'rotate(-17deg)', offset: 0.07}),
            style({transform: 'rotate(16deg)', offset: 0.09}),
            style({transform: 'rotate(-15deg)', offset: 0.11}),
            style({transform: 'rotate(14deg)', offset: 0.13}),
            style({transform: 'rotate(-13deg)', offset: 0.15}),
            style({transform: 'rotate(12deg)', offset: 0.17}),
            style({transform: 'rotate(-11deg)', offset: 0.19}),
            style({transform: 'rotate(10deg)', offset: 0.21}),
            style({transform: 'rotate(-9deg)', offset: 0.23}),
            style({transform: 'rotate(8deg)', offset: 0.25}),
            style({transform: 'rotate(-7deg)', offset: 0.27}),
            style({transform: 'rotate(6deg)', offset: 0.29}),
            style({transform: 'rotate(-5deg)', offset: 0.31}),
            style({transform: 'rotate(4deg)', offset: 0.33}),
            style({transform: 'rotate(-3deg)', offset: 0.35}),
            style({transform: 'rotate(2deg)', offset: 0.37}),
            style({transform: 'rotate(-1deg)', offset: 0.39}),
            style({transform: 'rotate(1deg)', offset: 0.41}),
            style({transform: 'rotate(0deg)', offset: 0.43}),
            style({transform: 'rotate(0deg)', offset: 1}),
          ]),
        ),
      ]),
    ]),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
})
export class MainNav implements AfterViewInit, OnDestroy {
  @HostBinding('class.mat-typography') readonly matTypographyClass = true;

  /**
   * True when the viewport is too narrow for the full-height sidebar, so the shell
   * falls back to a slim top bar plus an overlay drawer.
   *
   * This is the single source of truth for the responsive behaviour of the shell:
   * the stylesheet keys all of its responsive rules off the 'dino-shell-compact'
   * host class rather than declaring its own media queries, which used to disagree
   * with the breakpoints applied in the template.
   */
  @HostBinding('class.dino-shell-compact') compact: boolean = false;

  /**
   * True when the sidebar shows its labels: expanded on wide viewports, always in the
   * compact drawer.
   *
   * Exposed as a host class so the stylesheet can size both the sidebar and the page
   * content from it. Letting MatSidenavContainer measure the drawer instead (its
   * 'autosize' option) does not work here: it recomputes the content margin from a
   * MutationObserver and reads clientWidth while the width transition is still running,
   * which left the content overlapped until an unrelated DOM change forced a re-measure.
   */
  @HostBinding('class.dino-shell-extended') get shellExtended(): boolean {
    return this.compact || this.extendedSidenav.value;
  }

  @ViewChild('sidenav') sidenav!: MatSidenav;

  /**
   * Sets the loading state, and shows the Loading animation.
   * Gets triggered by the output 'isLoading' event of the component rendered in the
   * router outlet.
   * @param elementRef A reference to the rendered component
   */
  onRouterOutletLoading(elementRef: any) {
    this._onRouterOutletLoadingSub.unsubscribe();
    if (elementRef.isLoading) {
      this._onRouterOutletLoadingSub = elementRef.isLoading.subscribe({
        next: (res: boolean) => {
          this.isLoading.next(res);
        },
      });
    }
  }

  /**
   * When toggled, the notification bell animation is triggered
   */
  notificationRingState: boolean = false;

  /**
   * The last stored number of unread notifications
   */
  lastUnreadNotifications: BehaviorSubject<number> = new BehaviorSubject<number>(0);

  /**
   * If not null, there's a new version of Dinoapp ready to be installed.
   * A special icon will be displayed in the main nav bar to let the user know.
   */
  newVersionReady: BehaviorSubject<string | null> = new BehaviorSubject<string | null>(null);

  /**
   * If true, the app is backendless
   */
  isBackendless?: boolean;

  /**
   * The Amount of Pandino Tokens available to the user.
   * Displayed only if a valid API Key is found in localstorage.
   */
  availableTokens: Observable<number | null>;
  tokensCounterActive: BehaviorSubject<'add' | 'remove' | null> = new BehaviorSubject<
    'add' | 'remove' | null
  >(null);

  /**
   * The Custom loading spinner image path
   */
  @Input() spinnerImagePath: string | undefined;

  /**
   * The Custom User Section icon svg name
   */
  @Input() userSectionIcon: string | undefined;

  /**
   * The Custom Sync icon svg name
   */
  @Input() syncIcon: string | undefined;

  /**
   * Determines the initial expanded state of the sidenav
   */
  @Input() set initialExtendedSidenav(state: boolean) {
    if (state == null) {
      return;
    }
    this.extendedSidenav.next(state);
  }
  /**
   * Determines the amount of time after which the Initialization screen
   * should disappear, even if the data synchronization is not fully complete.
   */
  @Input() initializationScreenMaxDuration?: number;

  /**
   * Custom languages to be shown in the Language Selector
   */
  @Input() customLanguages: string[] | undefined;

  /**
   * If true, the logout button is not displayed.
   */
  readonly logoutDisabled: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  @Input()
  set setLogoutDisabled(state: boolean) {
    if (state == null) {
      return;
    }
    this.logoutDisabled.next(state);
  }

  /**
   * If true, the sync spinner is not displayed.
   */
  readonly syncSpinnerDisabled: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  @Input()
  set setSyncSpinnerDisabled(state: boolean) {
    if (state == null) {
      return;
    }
    this.syncSpinnerDisabled.next(state);
  }

  /**
   * If true, the menu button and the side menu are not displayed.
   */
  readonly sideMenuDisabled: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  @Input()
  set setSideMenuDisabled(state: boolean) {
    if (state == null) {
      return;
    }
    this.sideMenuDisabled.next(state);
  }

  /**
   * Why the logout dialog cannot offer to delete the local data right now. The
   * logout icon itself is never switched off: a pull failing over and over keeps
   * the sync "running" for good, and an icon tied to it left the user with no way
   * out of the session. Keeping the data is always safe, so only deleting it waits.
   */
  private readonly _deleteBlocked: Observable<SessionDeleteBlock>;

  /**
   * Additional action icons that can redirect to the specified urls
   */
  readonly linkIcons: BehaviorSubject<{icon: string; url?: string; tooltip?: string}[]> =
    new BehaviorSubject<{icon: string; url?: string}[]>([]);
  @Input()
  set setLinkIcons(icons: {icon: string; url?: string; tooltip?: string}[]) {
    if (icons == null) {
      return;
    }
    this.linkIcons.next(icons);
  }

  /**
   * The loading state of the component rendered in the router outlet
   */
  isLoading: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);

  /**
   * If true, rxDb is currently syncing data with the backend.
   */
  isSyncing: Observable<boolean> = this.dataService.isSyncing;

  /**
   * True when the Syncing process has encountered a problem even after
   * all the resyncAttempts
   */
  problemSyncing: Observable<boolean> = this.dataService.problemSyncing
    .asObservable()
    .pipe(map(collections => collections.length > 0));

  /**
   * True when the sync is stuck because the session cannot be renewed.
   *
   * Its own signal because the remedy is its own: no amount of syncing fixes it,
   * only a new login does, and the badge alone does not say that. The data
   * collected in the meantime stays on the device - a session the app gives up on
   * no longer destroys it - so there is no hurry, just something the user has to
   * be told.
   */
  sessionNeedsLogin: Observable<boolean> = this.dataService.problemSyncing
    .asObservable()
    .pipe(map(collections => collections.indexOf('authentication') >= 0));

  /**
   * The same, read synchronously, for the click handler that has to decide what
   * the sync icon does.
   */
  private get sessionNeedsLoginNow(): boolean {
    return this.dataService.problemSyncing.value.indexOf('authentication') >= 0;
  }

  /**
   * Determines the extended state of the sidenav on large screens
   */
  extendedSidenav: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);

  /**
   * True if the active user is an Admin
   */
  isAdmin: Observable<boolean>;

  /**
   * Sets the roles that can grant permission to access the Admin sections
   */
  @Input()
  set setAdminRoles(roles: string[]) {
    if (roles != null) {
      this._adminRoles.next(roles);
    }
  }

  /**
   * The Active user full name, displayed in the user card at the bottom of the sidenav.
   */
  userDisplayName: Observable<string | null>;

  /**
   * The Active user initials, displayed in the avatar of the user card.
   * Derived from the full name, since no avatar image is stored for a user.
   */
  userInitials: Observable<string | null>;

  /**
   * The label of the Active user main role, displayed in the user card.
   * 'Administrator' when the user holds one of the admin roles, otherwise the
   * name of the first role granted to the user.
   */
  userRoleLabel: Observable<string | null>;

  /**
   * The currently active language code (eg. 'ITA'), displayed in the user card.
   */
  activeLang: Observable<string>;

  /**
   * A human readable, localized description of how long ago the last replication
   * cycle completed (eg. '2 minutes ago'), displayed under the sync button.
   * Null when no sync has ever completed on this device.
   */
  lastSyncLabel: Observable<string | null>;

  /**
   * The last n notifications received by the active user
   */
  lastNotifications: Observable<(Notification & {read: boolean})[]>;

  /**
   * The last notifications, laid out the way the panel draws them: grouped by day, with
   * runs of the same text collapsed into a single row.
   */
  notificationGroups: Observable<NotificationGroup[]>;

  /**
   * The unread notifications
   */
  unreadNotificationsNumber: Observable<number>;

  /**
   * When true, the "Unsynced data" badge is displayed on the sync icon
   */
  isThereUnsyncedData: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(true);

  /**
   * Subscribes to any collection change event and sync event, to determine if there
   * is any unsynced data and show/hide the "unsynced" badge on the sync icon.
   */
  private _isThereUnsyncedDataSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the Available Tokens
   */
  private _availableTokensSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the shell breakpoint, keeping the 'compact' flag up to date.
   */
  private _compactSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to an interval to check if a 'dino_new_version_ready' entry is in the localStorage.
   */
  private _newVersionCheckSub: Subscription = Subscription.EMPTY;

  /**
   * The current Section
   */
  readonly currentSection: BehaviorSubject<Section | null> = new BehaviorSubject<Section | null>(
    null,
  );

  /**
   * If true, the navigation bar and sidenav are displayed.
   * Should be false in the login page.
   */
  readonly showNav: Observable<boolean>;

  /**
   * A list of all public sections in the Dino app.
   */
  readonly sections$: BehaviorSubject<Section[]> = new BehaviorSubject<Section[]>([]);

  /**
   * The roles granting Admin permissions. 'admin' is the default.
   */
  private _adminRoles: BehaviorSubject<string[]> = new BehaviorSubject<string[]>(['admin']);
  /**
   * Event emitted when the sidenav menu is toggled
   */
  private _menuToggleEvt: EventEmitter<void> = new EventEmitter<void>();

  /**
   * Event emitted when a sidenav menu section is clicked
   */
  private _menuClickEvt: EventEmitter<void> = new EventEmitter<void>();

  /**
   * Subscribes to the the menu toggle event and performs the appropriate
   * action on the sidenav.
   */
  private _menuToggleSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the the menu click event and performs the appropriate
   * action on the sidenav.
   */
  private _menuClickSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the the menu click event and performs the appropriate
   * action on the sidenav.
   */
  private _currentSectionSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the loading state of the component loaded by the router outlet.
   */
  private _onRouterOutletLoadingSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the dataservice syncing until the first sync is completed
   */
  private _syncLoadingSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the loading state to collapse the sidebar for its duration.
   */
  private _syncCollapseSub: Subscription = Subscription.EMPTY;

  /**
   * The sidebar state to restore when the initialization screen goes away, or null when
   * the sidebar was not collapsed for it. See MainNav.ngAfterViewInit.
   */
  private _extendedBeforeSync: boolean | null = null;

  /**
   * Subscribes to the DataService 'replicationCycleComplete' event
   */
  private _replicationCycleCompleteSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the DataService 'syncErrorEvt' event
   */
  private _retrySyncSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the DataService 'couldNotSyncEvt' event
   */
  private _couldNotSyncSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the DataService 'pushRefusedEvt' event
   */
  private _pushRefusedSub: Subscription = Subscription.EMPTY;

  /**
   * Rows the server did not write since the last end-of-cycle message, by collection.
   */
  private _refusedChanges = new Map<string, number>();
  private readonly _maxSyncErrorNotificationLength: number = 500;

  @Input()
  set sections(sec: Section[]) {
    if (sec == null) {
      return;
    }
    this.sections$.next(sec);
  }

  /**
   * A list of all Admin only sections in the Dino app.
   */
  readonly adminSections$: BehaviorSubject<Section[]> = new BehaviorSubject<Section[]>([]);

  @Input()
  set adminSections(sec: Section[]) {
    if (sec == null) {
      return;
    }
    this.adminSections$.next(sec);
  }

  /**
   * The label of the group heading the public sections in the sidenav.
   */
  @Input() userSectionsLabel: string = 'User';

  /**
   * The label of the group heading the Admin only sections in the sidenav.
   */
  @Input() adminSectionsLabel: string = 'Administration';

  /**
   * The application version, displayed in the user card at the bottom of the sidenav.
   */
  @Input() appVersion: string | undefined;

  /**
   * The Toolbar logo image path/url.
   */
  private _logoImagePath: string = '';
  get logoImagePath(): string {
    return this._logoImagePath;
  }
  @Input()
  set logoImagePath(url: string) {
    this._logoImagePath = url;
  }

  /**
   * The logo to show while the sidebar is collapsed to the rail, where the full lockup
   * would shrink to an illegible strip. Falls back to 'logoImagePath' when not given, so
   * a deployment with a single logo keeps the behaviour it had.
   */
  @Input() logoMarkPath: string | undefined;

  constructor(
    readonly networkStatusService: NetworkStatusService,
    readonly breakpointObserver: BreakpointObserverService,
    readonly metricsService: MetricsService,
    readonly authService: AuthService,
    readonly dataService: DataService,
    readonly userGroupManager: UserGroupManager,
    readonly userDataManager: UserDataManager,
    readonly notificationManager: NotificationManager,
    readonly snackbar: MatSnackBar,
    readonly dialog: MatDialog,
    readonly pcs: PermissionContextService,
    private _router: Router,
    private _cdr: ChangeDetectorRef,
    private _tokensService: TokensService,
    readonly ts: ThemeService,
    readonly trs: TranslocoService,
    readonly tourService: UITourService,
    private _shellContext: ShellContextService,
    private _langService: LangService,
  ) {
    this._compactSub = this.breakpointObserver.wide.subscribe(wide => {
      this.compact = !wide;
      this._cdr.markForCheck();
    });

    this.newVersionReady.next(localStorage.getItem('dino_new_version_ready'));
    this.isBackendless = this.dataService.config.syncOptions.backendless;
    this._newVersionCheckSub = interval(1000 * 60 * 10).subscribe(() => {
      this.newVersionReady.next(localStorage.getItem('dino_new_version_ready'));
      this._cdr.detectChanges();
    });

    this._isThereUnsyncedDataSub = this.dataService.collectionChanged
      .pipe(filter(cc => cc.action !== 'replication cycle complete'))
      .subscribe(() => this.isThereUnsyncedData.next(true));

    this._currentSectionSub = combineLatest([
      this._router.events.pipe(
        filter(evt => evt instanceof NavigationEnd || evt instanceof NavigationStart),
      ),
      this.sections$,
      this.adminSections$,
    ]).subscribe(([evt, sections, adminSections]) => {
      const navEvt = evt as NavigationEnd | NavigationStart;
      const allSections = [...sections, ...adminSections];
      // Match the first path segment, not a substring of the whole url: '/user-area/ai'
      // contains 'ai', and used to light up the AI section from a page that is not it.
      const firstSegment = navEvt.url
        .split(/[?#]/)[0]
        .split('/')
        .filter(seg => seg !== '')[0];
      const selSection: Section | undefined = allSections.find(
        section => section.url === firstSegment,
      );
      this.currentSection.next(selSection ?? null);

      // Publish the group of the active section so the page header can render it
      // as its overline on pages whose route has a single breadcrumb.
      if (selSection == null) {
        this._shellContext.setContext(null);
      } else {
        const isAdminSection = adminSections.indexOf(selSection) !== -1;
        this._shellContext.setContext({
          groupLabel: isAdminSection ? this.adminSectionsLabel : this.userSectionsLabel,
          isAdminSection,
        });
      }
    });

    this._replicationCycleCompleteSub = this.dataService.replicationCycleComplete
      .pipe(withLatestFrom(this.dataService.problemSyncing), throttleTime(2000))
      .subscribe(([_, collectionsWithProblems]) => {
        this.isThereUnsyncedData.next(false);
        const formattedCollectionsWithProblems = collectionsWithProblems
          .map(coll => coll.replace('_', ' '))
          .join(', ');

        // Told here rather than in a snackbar of its own, which this one would replace, and
        // kept in a notification, which outlives the snackbar.
        const refusedChanges = [...this._refusedChanges]
          .map(([coll, count]) => `${coll.replace('_', ' ')} (${count})`)
          .join(', ');
        this._refusedChanges.clear();

        const messages: string[] = [];
        if (collectionsWithProblems.length) {
          messages.push(
            this.trs.translate(
              'Synchronization complete with errors. Could not synchronize: {{formattedCollectionsWithProblems}}. Please check your notifications.',
              {formattedCollectionsWithProblems},
            ),
          );
        }
        if (refusedChanges) {
          messages.push(
            this.trs.translate(
              'Some changes were not saved on the server: {{refusedChanges}}. Please check your notifications.',
              {refusedChanges},
            ),
          );
          this._notifyRefusedChanges(refusedChanges);
        }
        const snackbarMessage = messages.length
          ? messages.join(' ')
          : this.trs.translate('Synchronization complete');

        const snackbarTitle = messages.length ? 'SYNC COMPLETE WITH ERRORS' : 'SYNC COMPLETE';

        this.snackbar.open(snackbarMessage, snackbarTitle, {
          duration: 10000,
        });
      });

    this._pushRefusedSub = this.dataService.pushRefusedEvt.subscribe(({collection, count}) => {
      this._refusedChanges.set(collection, (this._refusedChanges.get(collection) ?? 0) + count);
    });

    this._retrySyncSub = this.dataService.syncErrorEvt.subscribe(evt => {
      let {collection, retrySyncAttempts} = evt;
      collection = collection.replace('_', ' ');
      this.snackbar.open(
        this.trs.translate(`Resyncing {{collection}} attempt {{retrySyncAttempts}}`, {
          collection,
          retrySyncAttempts,
        }),
        'SYNC ERROR',
        {
          duration: 10000,
        },
      );
    });

    this._couldNotSyncSub = this.dataService.couldNotSyncEvt
      .pipe(
        withLatestFrom(this.userDataManager.getActiveUserData()),
        switchMap(([evt, userData]) => {
          if (!userData) return obsOf(null);
          const {collection, error} = evt;
          const msg = this._sanitizeAndTruncateNotificationText(
            this._formatSyncError(error),
            this._maxSyncErrorNotificationLength,
          );
          const notification: InsertModel<Notification> = {
            readers: [],
            type: 'warning',
            icon: 'sync_problem',
            recipients: [userData.id],
            created_at: new Date().toISOString(),
            text: `Collection: ${collection} \n. Error: ${msg}`,
          };

          return this.notificationManager.create(notification).pipe(take(1));
        }),
      )
      .subscribe();

    this.userDisplayName = this.authService.authenticated.pipe(
      switchMap(authEvt => {
        if (authEvt.auth) {
          return this.userDataManager
            .getActiveUserData()
            .pipe(map(userData => userData?.full_name ?? null));
        }
        return obsOf(null);
      }),
      shareReplay(1),
    );

    this.userInitials = this.userDisplayName.pipe(
      map(fullName => (fullName ? buildInitials(fullName) : null)),
    );

    this.userRoleLabel = combineLatest([this.pcs.fullContext, this._adminRoles]).pipe(
      map(([context, adminRoles]) => {
        const permissions = context?.user_permissions;
        if (permissions == null) {
          return null;
        }
        const roles = Object.keys(permissions);
        if (roles.length === 0) {
          return null;
        }
        if (roles.some(role => adminRoles.includes(role))) {
          return 'Administrator';
        }
        return roles[0];
      }),
      distinctUntilChanged(),
    );

    this.activeLang = this.trs.langChanges$.pipe(startWith(this._langService.currentLang));

    this.lastSyncLabel = combineLatest([
      this.dataService.lastSyncAt,
      // Re-render periodically so the relative time does not go stale while the
      // page sits idle between replication cycles.
      interval(30000).pipe(startWith(0)),
      this.activeLang,
    ]).pipe(
      map(([lastSyncAt, _tick, lang]) =>
        lastSyncAt == null ? null : this._formatRelativeTime(lastSyncAt, lang),
      ),
      distinctUntilChanged(),
    );

    this.availableTokens = this._tokensService.availableTokens;

    this._availableTokensSub = this.availableTokens.pipe(distinctUntilChanged()).subscribe(() => {
      this.tokensCounterActive.next('add');
      setTimeout(() => {
        this.tokensCounterActive.next(null);
      }, 3000);
    });

    this.unreadNotificationsNumber = merge(
      this.dataService.firstReplicationComplete,
      this.authService.authenticated.pipe(filter(authEvt => authEvt.evt === 'init')),
    ).pipe(
      switchMap(() =>
        this.notificationManager.collectionChanged.pipe(
          filter(ccevt => {
            const repCompleteMsg = 'replication cycle complete';
            const docUpdMsg = 'Document updated';
            return this.dataService.config.syncOptions.live
              ? ccevt.action === repCompleteMsg
              : ccevt.action === repCompleteMsg || ccevt.action === docUpdMsg;
          }),
        ),
      ),
      switchMap(() => {
        return this.userDataManager.getActiveUserData().pipe(
          switchMap(userData => {
            if (userData) {
              return this.notificationManager.getUnreadNotificationsNumber(userData.id).pipe(
                tap(num => {
                  if (num > this.lastUnreadNotifications.value && num > 0) {
                    this.triggerNotificationBellRing();
                  }
                  this.lastUnreadNotifications.next(num);
                }),
              );
            }
            return obsOf(0);
          }),
        );
      }),
    );

    this.lastNotifications = merge(
      this.dataService.firstReplicationComplete,
      this.authService.authenticated.pipe(filter(authEvt => authEvt.evt === 'init')),
    ).pipe(
      switchMap(() =>
        this.notificationManager.collectionChanged.pipe(
          filter(ccevt => {
            const repCompleteMsg = 'replication cycle complete';
            const docUpdMsg = 'Document updated';
            return this.dataService.config.syncOptions.live
              ? ccevt.action === repCompleteMsg
              : ccevt.action === repCompleteMsg || ccevt.action === docUpdMsg;
          }),
        ),
      ),
      switchMap(() => {
        return this.userDataManager.getActiveUserData().pipe(
          switchMap(userData => {
            if (userData) {
              return this.notificationManager.getLastNotifications(userData.id);
            }
            return obsOf([]);
          }),
        );
      }),
    );

    // Grouped once per emission and shared, so opening the menu does not regroup the list
    // - and so every row in one panel measures its age against the same instant.
    this.notificationGroups = this.lastNotifications.pipe(
      map(notifications => groupNotifications(notifications)),
      shareReplay(1),
    );

    this.isAdmin = this._adminRoles.pipe(
      switchMap(roles => this.userGroupManager.isActiveUserAdmin(roles)),
    );
    this._deleteBlocked = combineLatest([this.isSyncing, this.networkStatusService.isOnline$]).pipe(
      map(
        ([syncing, online]): SessionDeleteBlock =>
          !online ? 'offline' : syncing ? 'syncing' : null,
      ),
      distinctUntilChanged(),
    );

    const hideChromeFor = (url: string): boolean => {
      const path = url.split('?')[0];
      return !(path.includes('login') || path.includes('reset-password') || path.startsWith('/f/'));
    };
    this.showNav = this._router.events.pipe(
      filter(evt => evt instanceof NavigationEnd),
      map(evt => hideChromeFor((evt as NavigationEnd).url)),
      // Seed a synchronous value from the current browser URL so a cold/direct
      // load of /f/... is recognised as "no chrome" on first paint. Without this
      // the async pipe yields null until NavigationEnd fires (after the lazy form
      // module loads, ~1s), and the template treats null as "show old toolbar",
      // causing the old header to flash. Use window.location.pathname (not
      // this._router.url) because MainNav is constructed before the initial
      // navigation resolves, when this._router.url is still '/'.
      startWith(hideChromeFor(window.location.pathname)),
      shareReplay(1),
    );
  }

  ngAfterViewInit() {
    this._menuToggleSub = this._menuToggleEvt
      .pipe(
        withLatestFrom(this.breakpointObserver.wide),
        tap(([_, wide]) => {
          if (wide) {
            // Opening or closing the sidebar by hand settles the question: drop the
            // state the initialization screen was going to restore.
            this._extendedBeforeSync = null;
            const currentState = this.extendedSidenav.getValue();
            this.extendedSidenav.next(!currentState);
          } else {
            this.sidenav.toggle();
          }
        }),
      )
      .subscribe();

    this._menuClickSub = this._menuClickEvt
      .pipe(
        withLatestFrom(this.breakpointObserver.wide),
        tap(([_, wide]) => {
          if (!wide) {
            this._menuToggleEvt.emit();
          }
        }),
      )
      .subscribe();

    if (!this.initializationScreenMaxDuration) {
      this._syncLoadingSub = this.dataService.firstReplicationComplete.subscribe(repComplete => {
        this.isLoading.next(!repComplete);
      });
    } else {
      const timeout = this.initializationScreenMaxDuration;

      this._syncLoadingSub = merge(
        this.authService.authenticated.pipe(
          filter(auth => auth.auth == true),
          switchMap(() => timer(timeout).pipe(mapTo(true))),
        ),
        this.dataService.firstReplicationComplete,
      ).subscribe(repComplete => {
        this.isLoading.next(!repComplete);
      });
    }

    // There is nothing to navigate to while the initialization screen is up, so the
    // sidebar spends it collapsed to the rail and comes back to the state it had once
    // the data is there. Only on wide viewports: in the compact layout the drawer is
    // already closed, and opening it unasked would cover the page the user just got.
    this._syncCollapseSub = this.isLoading
      .pipe(
        distinctUntilChanged(),
        // Confine this to the initialization screen at start-up. Routed pages push their
        // own loading state into the same subject later on, and the sidebar should not
        // fold away every time one of them takes a moment.
        skipWhile(loading => !loading),
        take(2),
      )
      .subscribe(loading => this._collapseForSync(loading));

    this._cdr.detectChanges();
  }

  /**
   * Collapses the sidebar while the first replication runs, then restores it.
   */
  private _collapseForSync(loading: boolean): void {
    if (this.compact) {
      return;
    }
    if (loading) {
      if (this._extendedBeforeSync === null) {
        this._extendedBeforeSync = this.extendedSidenav.value;
        this.extendedSidenav.next(false);
        this._cdr.markForCheck();
      }
      return;
    }
    if (this._extendedBeforeSync !== null) {
      this.extendedSidenav.next(this._extendedBeforeSync);
      this._extendedBeforeSync = null;
      this._cdr.markForCheck();
    }
  }

  menuToggle(): void {
    this._menuToggleEvt.emit();
  }

  menuClick(): void {
    this._menuClickEvt.emit();
  }

  setDarkTheme(evt: boolean) {
    this.ts.setDarkMode(evt);
  }

  /**
   * Applies a language, from the language submenu of the user card.
   * @param lang The Dino language code, eg. 'ITA'
   */
  setLang(lang: string): void {
    this._langService.setLang(lang);
  }

  /**
   * Triggers the notification bell animation by toggling the notification ring state
   */
  triggerNotificationBellRing(): void {
    this.notificationRingState = !this.notificationRingState;
  }

  /**
   * Marks a notification as 'read' by the user and updates the notification readers attribute
   * @param $event The js event
   * @param notification The notification to update
   */
  markNotificationAsRead($event: Event, notification: Notification & {read: boolean}): void {
    $event.stopPropagation();
    $event.preventDefault();
    if (notification == null || notification.read) {
      return;
    }
    this.userDataManager
      .getActiveUserData()
      .pipe(
        switchMap(ud => {
          if (ud == null || ud.id == null) {
            return obsOf(null);
          }
          return this.notificationManager.markNotificationAsRead(notification, ud.id);
        }),
        take(1),
      )
      .subscribe();
  }

  /**
   * Marks every notification a panel row stands for as read.
   *
   * A row can stand for a run of repeats, so this walks the whole run rather than the one
   * notification the row is drawn from.
   *
   * @param $event The js event
   * @param entry The panel row
   */
  markEntryAsRead($event: Event, entry: NotificationEntry): void {
    $event.stopPropagation();
    $event.preventDefault();
    const unread = entry.all.filter(notification => !notification.read);
    if (unread.length === 0) {
      return;
    }
    this.userDataManager
      .getActiveUserData()
      .pipe(
        switchMap(ud => {
          if (ud == null || ud.id == null) {
            return obsOf(null);
          }
          return forkJoin(
            unread.map(notification =>
              this.notificationManager.markNotificationAsRead(notification, ud.id),
            ),
          );
        }),
        take(1),
      )
      .subscribe();
  }

  /**
   * Opens a panel row: marks it read and, when its notification carries one, follows the
   * url it points at.
   *
   * @param $event The js event
   * @param entry The panel row
   * @returns True when the row navigated, which is when the panel should close
   */
  openNotificationEntry($event: Event, entry: NotificationEntry): boolean {
    this.markEntryAsRead($event, entry);
    const url = entry.notification.redirect_url;
    if (url == null || url === '') {
      return false;
    }
    this._router.navigateByUrl(url);
    return true;
  }

  /**
   * Marks all the notification as read by the active user
   * @param $event The js event
   */
  markAllAsRead($event: Event): void {
    $event.stopPropagation();
    $event.preventDefault();
    combineLatest([this.notificationManager.list(), this.userDataManager.getActiveUserData()])
      .pipe(
        switchMap(([notifications, ud]) => {
          if (ud == null || notifications == null) {
            return obsOf(null);
          }
          // Only the ones this user has not read: patching a notification they are
          // already a reader of would append their id to `readers` a second time.
          const unread = notifications.filter(
            notification => !notification.readers.includes(ud.id),
          );
          if (unread.length === 0) {
            return obsOf(null);
          }
          const patches = unread.map(notification => {
            const updNotification: Partial<Notification> & {id: string} = {
              readers: [...notification.readers, ud.id],
              id: notification.id,
            };
            return this.notificationManager.patch(updNotification);
          });
          return forkJoin(patches);
        }),
        take(1),
      )
      .subscribe();
  }

  /**
   * Redirects to an url attached to the notification
   * @param $event The js event
   * @param notification The notification to update, providing the redirection url
   */
  goToNotificationUrl($event: Event, notification: Notification & {read: boolean}): void {
    if (notification == null || notification.redirect_url == null) {
      return;
    }
    this.markNotificationAsRead($event, notification);
    this._router.navigateByUrl(notification.redirect_url);
  }

  /**
   * Navigates to the notifications list
   */
  goToNotifications(): void {
    this._router.navigateByUrl('notifications');
  }

  /**
   * Navigates to the User Area page
   * @param tab The tab to open. Opens the default tab when omitted.
   */
  goToUserArea(tab?: UserAreaPanelType): void {
    this._router.navigateByUrl(tab != null ? `/user-area/${tab}` : '/user-area');
    this.menuClick();
  }

  /**
   * Checks if a section is selected in the menu.
   *
   * @param section The section to be checked
   * @returns True if the section is currently selected
   */
  isSectionSelected(section: Section): boolean {
    if (section != null && section == this.currentSection.value) {
      return true;
    }
    return false;
  }

  /**
   * User logout method. Asks first, because the answer decides the fate of the
   * data collected on this device: a logout takes the local database with it, and
   * on a device that works offline for days that is the one action that can lose
   * it. The user can also end the session and keep the data - the login page is
   * then reachable and the data waits there for the next login.
   *
   * @param redirect If true, redirects to the specified url after logging out
   * @param refresh If true, the page is refreshed just after logging out
   * @param clearStorage If true, entries in localStorage for columns presets and new version will be deleted
   * before loggin out.
   */
  logout(
    redirect: boolean = !this.logoutDisabled.value,
    refresh: boolean = false,
    clearStorage: boolean = false,
  ): void {
    this._askAboutSession('logout').subscribe(choice => {
      if (choice === 'logout') {
        this._logoutAndDeleteData(redirect, refresh, clearStorage);
      } else if (choice === 'end-session') {
        this._endSessionAndGoToLogin();
      }
    });
  }

  /**
   * Ends the session and deletes the local database, the destructive half of
   * {@link logout}.
   *
   * @param redirect If true, redirects to the specified url after logging out
   * @param refresh If true, the page is refreshed just after logging out
   * @param clearStorage If true, entries in localStorage for columns presets and new version will be deleted
   */
  private _logoutAndDeleteData(redirect: boolean, refresh: boolean, clearStorage: boolean): void {
    this.authService
      .logout()
      .pipe(take(1))
      .subscribe(res => {
        if (res) {
          this.snackbar.open('Successfully logged out', 'LOGOUT', {duration: 5000});
          if (redirect) {
            this._router.navigate([this.authService.authConfig.failedAuthRedirect]);
          }
          if (clearStorage) {
            this._clearStorage();
          }
          if (refresh) {
            window.location.reload();
          }
        } else {
          this.snackbar.open('Offline logout unavailable', 'LOGOUT OFFLINE', {duration: 5000});
        }
      });
  }

  /**
   * Just refreshes the page after deleting the 'new version ready' entry from local storage.
   */
  refreshVersion(): void {
    localStorage.removeItem('dino_new_version_ready');
    window.location.reload();
  }

  /**
   * Clears entries in localStorage for columns presets, filters presets and new version alert.
   */
  private _clearStorage(): void {
    for (let key of Object.keys(localStorage)) {
      if (
        key.includes('columns_') ||
        // The filters of every section, and the presets of the User
        key.startsWith('filters_') ||
        key === 'dino_new_version_ready' ||
        key === 'pandas_dino_api_key' ||
        key === 'pandas_dino_api_key_accept_terms'
      ) {
        localStorage.removeItem(key);
      }
    }
  }

  /**
   * Builds a concise, human-readable message from a sync error.
   * @param error The sync error, if any
   * @returns A single-line message such as `[RC_PUSH] constraint-violation: <message>`
   */
  /**
   * Leaves the user a notification about the changes the server did not write.
   * @param refusedChanges The collections and how many rows each, already formatted
   */
  private _notifyRefusedChanges(refusedChanges: string): void {
    const text = this.trs.translate(
      'Some changes were not saved on the server, because the same records were changed more recently or you are not allowed to change them: {{refusedChanges}}.',
      {refusedChanges},
    );
    this.userDataManager
      .getActiveUserData()
      .pipe(
        take(1),
        switchMap(userData => {
          if (!userData) return obsOf(null);
          const notification: InsertModel<Notification> = {
            readers: [],
            type: 'warning',
            icon: 'sync_problem',
            recipients: [userData.id],
            created_at: new Date().toISOString(),
            text,
          };
          return this.notificationManager.create(notification).pipe(take(1));
        }),
      )
      .subscribe();
  }

  private _formatSyncError(error?: RxError | RxTypeError): string {
    if (error == null) {
      return 'Unknown sync error';
    }
    const gqlErrors = (
      (error.parameters?.errors ?? []) as {
        message?: string;
        extensions?: {code?: string};
      }[]
    )
      .map(gqlError => [gqlError.extensions?.code, gqlError.message].filter(Boolean).join(': '))
      .filter(Boolean);
    const details = gqlErrors.length
      ? gqlErrors.join(' | ')
      : error.message || 'Unknown sync error';
    return error.code ? `[${error.code}] ${details}` : details;
  }

  private _sanitizeAndTruncateNotificationText(value: string, maxLength: number): string {
    const sanitizedChars = Array.from(value).filter(char => {
      const codePoint = char.codePointAt(0);
      if (codePoint == null) {
        return false;
      }
      // Drop invalid surrogate code points and hidden control chars, keep new lines and tabs.
      if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
        return false;
      }
      return codePoint >= 0x20 || char === '\n' || char === '\t';
    });

    if (sanitizedChars.length <= maxLength) {
      return sanitizedChars.join('');
    }
    return `${sanitizedChars.slice(0, maxLength).join('')}...`;
  }

  /**
   * Forces the start of a graphql replication run cycle, or explains why no cycle
   * can succeed.
   *
   * Syncing cannot be the answer to a token that will not renew, and the tooltip
   * says so - but the only route to a login page a user knows is the logout
   * button, which destroys the data collected on this device. So this is the
   * route: ending the session first is what makes the login page reachable, since
   * `LoginGuard` closes it while the app still reports itself authenticated, and
   * ending it keeps the data. The dialog is what asks: this tap used to end the
   * session with no warning at all.
   *
   * A collection the server refuses comes first, even when the session is healthy:
   * that badge is the one no sync will ever clear, and the tap is the only place
   * where the reason can be said out loud.
   */
  runSync(): void {
    const refused = this.dataService.abandonedCollections;
    if (refused.length > 0) {
      if (isDevMode()) {
        console.log(`SYNC GAVE UP ON: ${refused.join(', ')}`);
      }
      // Informative only: a login fixes nothing here, and a logout would destroy
      // the very data the user still has to export.
      this._askAboutSession('data-refused').subscribe();
      return;
    }
    if (this.sessionNeedsLoginNow) {
      // Try before asking. A tap on the sync icon is what a user does when the
      // connection is back, and when only the auth server had been unreachable
      // nothing else asks for a token: the replications are stopped, no timer is
      // armed, and the app would sit there offering a login page it does not need.
      this.authService
        .refreshToken()
        .pipe(take(1))
        .subscribe(refreshed => {
          if (refreshed && this.authService.hasValidAuthToken?.() !== false) {
            // The badge is cleared by `tokenRefreshedEvt`, and the replications
            // are back up: this is a normal cycle again.
            this.dataService.runSync();
            return;
          }
          this._askAboutSession('session-expired').subscribe(choice => {
            if (choice === 'end-session') {
              this._endSessionAndGoToLogin();
            }
          });
        });
      return;
    }
    this.dataService.runSync();
  }

  /**
   * Asks the user what to do about the session.
   *
   * @param kind What the dialog is about
   * @returns The user's decision, once.
   */
  private _askAboutSession(kind: SessionDialogKind): Observable<SessionDialogResult> {
    const dialogConfig = new MatDialogConfig<SessionDialogData>();
    dialogConfig.data = kind === 'logout' ? {kind, deleteBlocked: this._deleteBlocked} : {kind};
    dialogConfig.panelClass = 'session-dialog';
    // Narrow on a desktop, and still inside the viewport on a phone: a question
    // this short does not need the 80vw the dialog defaults to.
    dialogConfig.maxWidth = 'min(700px, 90vw)';
    return this.dialog
      .open<SessionDialog, SessionDialogData, SessionDialogResult>(SessionDialog, dialogConfig)
      .afterClosed()
      .pipe(take(1));
  }

  /**
   * Ends the session, keeping the data on this device, and goes to the login page.
   *
   * Shared by the logout icon and by the sync icon: both need the session gone
   * before the login page will open, since `LoginGuard` closes it while the app
   * still reports itself authenticated.
   */
  private _endSessionAndGoToLogin(): void {
    this.authService.endSession();
    this._router.navigate([this.authService.authConfig.failedAuthRedirect]);
  }

  /**
   * Formats a timestamp as a localized "time ago" string, eg. '2 minutes ago'.
   * @param timestamp The timestamp, in epoch milliseconds
   * @param lang The active Dino language code, eg. 'ITA'
   */
  private _formatRelativeTime(timestamp: number, lang: string): string {
    const locale = APP_LANG_TO_LOCALE[lang] ?? DEFAULT_RELATIVE_TIME_LOCALE;
    const elapsedSeconds = Math.round((timestamp - new Date().getTime()) / 1000);
    const unit = RELATIVE_TIME_UNITS.find(
      ({secondsInUnit}) => Math.abs(elapsedSeconds) >= secondsInUnit,
    );
    try {
      const formatter = new Intl.RelativeTimeFormat(locale, {numeric: 'auto'});
      if (unit == null) {
        // Less than a minute: 'now' rather than 'in 0 seconds'.
        return formatter.format(0, 'minute');
      }
      return formatter.format(Math.round(elapsedSeconds / unit.secondsInUnit), unit.unit);
    } catch {
      // Intl.RelativeTimeFormat rejects unknown locales; fall back to the default one.
      const formatter = new Intl.RelativeTimeFormat(DEFAULT_RELATIVE_TIME_LOCALE, {
        numeric: 'auto',
      });
      return unit == null
        ? formatter.format(0, 'minute')
        : formatter.format(Math.round(elapsedSeconds / unit.secondsInUnit), unit.unit);
    }
  }

  ngOnDestroy() {
    this._menuClickSub.unsubscribe();
    this._menuToggleSub.unsubscribe();
    this._currentSectionSub.unsubscribe();
    this._onRouterOutletLoadingSub.unsubscribe();
    this._syncLoadingSub.unsubscribe();
    this._syncCollapseSub.unsubscribe();
    this._replicationCycleCompleteSub.unsubscribe();
    this._retrySyncSub.unsubscribe();
    this._couldNotSyncSub.unsubscribe();
    this._pushRefusedSub.unsubscribe();
    this._isThereUnsyncedDataSub.unsubscribe();
    this._newVersionCheckSub.unsubscribe();
    this._availableTokensSub.unsubscribe();
    this._compactSub.unsubscribe();
  }
}
