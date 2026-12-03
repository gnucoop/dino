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

import {Injectable, isDevMode} from '@angular/core';
import {AuthService, DinoUserInfo, User} from '@dino/core/auth';
import {BehaviorSubject, combineLatest, Observable, of as obsOf} from 'rxjs';
import {catchError, distinctUntilKeyChanged, filter, map} from 'rxjs/operators';
import {boundedRetry} from './bounded-retry';
import {legacyFavoriteReportKey, readDashboardPrefs} from './dashboard-prefs';
import {PermissionContext, PermissionContextDataUpdate} from './data-permission-interface';
import {MetricsService} from './metrics.service';

/**
 * Service that provides a Context for the DataModelManager and is augmented by the
 * concrete Managers inheriting from DataModelManager
 */
@Injectable({providedIn: 'root'})
export class PermissionContextService {
  readonly permissionContext: Observable<PermissionContext>;

  readonly fullContext: BehaviorSubject<PermissionContext | null>;
  private _basePermissionContext: Observable<PermissionContext>;
  private _permissionContextDataUpdate: BehaviorSubject<PermissionContextDataUpdate> =
    new BehaviorSubject<PermissionContextDataUpdate>({});

  private _currentUser: User<DinoUserInfo> | null = null;
  private _emptyContext: PermissionContext = {
    user: null,
    user_data: null,
    user_form_schemas: null,
    user_report_schemas: null,
    user_form_statuses: null,
    user_metrics: null,
    user_permissions: null,
  };

  constructor(private _authService: AuthService, private _ms: MetricsService) {
    this.fullContext = new BehaviorSubject<PermissionContext | null>(null);

    this._authService.authenticated
      .pipe(
        distinctUntilKeyChanged('evt'),
        filter(authEvt => {
          return authEvt.auth === false;
        }),
      )
      .subscribe(() => this.resetContext());

    this._basePermissionContext = this._authService.authenticated.pipe(
      map(authEvt => {
        if (authEvt.auth) {
          this._currentUser = this._authService.getUserInfo();
          const baseContext: PermissionContext = {
            user: this._authService.getUserInfo(),
            user_data: null,
            user_form_schemas: null,
            user_report_schemas: null,
            user_form_statuses: null,
            user_metrics: null,
            user_permissions: null,
          };
          return baseContext;
        } else {
          return this._emptyContext;
        }
      }),
    );

    this.permissionContext = combineLatest([
      this._basePermissionContext,
      this._permissionContextDataUpdate,
    ]).pipe(map(([baseContext, updatedContext]) => ({...baseContext, ...updatedContext})));
  }

  /**
   * Adds additional data to the Context, which will be globally available
   */
  addToContext(param: PermissionContextDataUpdate): void {
    const currentVal = this._permissionContextDataUpdate.value;
    const fullContextKeys = Object.keys(currentVal);
    if (!fullContextKeys.some(cckey => Object.keys(param).includes(cckey))) {
      this._permissionContextDataUpdate.next({...currentVal, ...param});
      const fullContext = {
        ...this._emptyContext,
        user: this._currentUser,
        ...this._permissionContextDataUpdate.value,
      };
      if (!Object.values(fullContext).some(val => val == null)) {
        this.fullContext.next(fullContext as PermissionContext);
        if (isDevMode()) {
          console.log('FULL CONTEXT', fullContext);
        }
      }
    }
  }

  /**
   * Resets the current Context to its inital state
   */
  resetContext(): void {
    this._permissionContextDataUpdate.next({});
    this.fullContext.next(null);
    if (isDevMode()) {
      console.log('Context RESET');
    }
  }

  /**
   * Checks the User permissions for a specific action on a specific element
   *
   * @param docId The id of the Document to be checked
   * @param collectionName The name of the Collection to be checked
   * @param action The action the user wishes to perform
   * @param context? The permissions context
   * @param isData? True if the actions refer to list data
   * @returns True if the permission is granted
   */
  checkPermission(
    docId: string,
    collectionName: string,
    action: string,
    context?: PermissionContext,
    isData?: boolean,
  ): boolean {
    if (docId == null || collectionName == null || context == null || action == null) {
      return false;
    }
    const permissions = context['user_permissions'];
    if (permissions == null || !Object.keys(permissions).length) {
      return true;
    }
    for (let group in permissions) {
      let allowedDocs: string[] = permissions[group][collectionName];
      let actionsCollectionName = collectionName;
      if (isData) {
        actionsCollectionName = collectionName.replace('_schema', '_data');
      }
      let allowedActions: string[] = permissions[group].actions[actionsCollectionName];
      if (allowedDocs == null || allowedActions == null) {
        return true;
      }
      if (
        allowedDocs.some(doc => doc === docId || doc === 'all') &&
        allowedActions.some(act => act === action || act === 'all')
      ) {
        return true;
      }
    }

    return false;
  }

  /**
   * Retrieves the actions allowed to the Active User for the specified document/model.
   *
   * @param collectionName The name of the Collection to be checked
   * @param docId? The id of the Document to be checked
   * @param isData? True if the actions refer to list data
   * @param instanceName? The name identifier of the Dino instance
   * @param rowId? The id of the item displayed in the currently highlighted row
   * @param favorites? If true, "favorites" actions are added
   * @returns The actions allowed to the user
   */
  getAllowedActions(
    collectionName: string,
    docId?: string,
    isData?: boolean,
    instanceName?: string,
    rowId?: string | null,
    favorites?: boolean,
  ): Observable<string[]> {
    if (collectionName == null) {
      return obsOf([]);
    }
    return this.permissionContext.pipe(
      map(context => {
        const permissions = context['user_permissions'];
        if (permissions == null) {
          throw new Error('User Permissions not found');
        }
        return permissions;
      }),
      // Permissions land asynchronously, so retry - but a bounded number of
      // times, instead of looping forever. The attempt count is the only bound:
      // this waits on local state, and giving up early on a momentarily expired
      // token would report "no action allowed" exactly while the token is being
      // renewed.
      boundedRetry({label: 'getAllowedActions'}),
      map(permissions => {
        if (permissions == null) {
          return [];
        }
        const actions: string[] = [];
        for (let group in permissions) {
          let allowedDocs: string[] = permissions[group][collectionName];
          let actionsCollectionName = collectionName;
          if (isData) {
            actionsCollectionName = collectionName.replace('_schema', '_data');
          }
          // `allowedDocs` is tested for null because a role that names no document of
          // this kind used to reach here only with `docId == null`, which short-circuits
          // before the list is read. Now that callers name a document to have the list
          // honoured - `'all'` included, which is how the right to create is asked for -
          // a missing list would throw instead of denying.
          if (
            docId == null ||
            (allowedDocs != null &&
              (allowedDocs.indexOf(docId) >= 0 || allowedDocs.some(dc => dc === 'all')))
          ) {
            actions.push(...(permissions[group].actions[actionsCollectionName] ?? []));
          }
        }
        let uniqueActions = actions.filter(function (elem, index, self) {
          return index === self.indexOf(elem);
        });
        if (uniqueActions.some(act => act === 'all')) {
          uniqueActions = [
            'create',
            'edit',
            'delete',
            'view',
            'export',
            'print',
            'docx',
            'status edit',
            'duplicate',
            'viewlog',
            'print badge',
          ];
        }
        if (collectionName === 'report_schema' && isData === true && favorites) {
          // A report counts as a favourite when it is the device's legacy one, shown
          // by the 'report' dashboard, or when the user pinned it to the home one.
          const userDataId = this.fullContext.value?.user_data?.id ?? null;
          const isFavorite =
            rowId != null &&
            (localStorage.getItem(legacyFavoriteReportKey(instanceName ?? '')) == rowId ||
              readDashboardPrefs(instanceName, userDataId).pinnedReports.includes(rowId));
          uniqueActions.push(isFavorite ? 'removeFavorite' : 'addFavorite');
        }
        return uniqueActions;
      }),
      // Giving up means "no action allowed", never a broken stream.
      catchError(() => obsOf([] as string[])),
    );
  }

  /**
   * If true, the metric passed as an argument matches with one in the current
   * permission context
   * @param doc The metric to check
   * @param context The current permission context
   * @returns True if it matches
   */
  getMatchingMetric<T>(doc: T, context?: PermissionContext): boolean {
    const contextMetrics: {[metricType: string]: string[]} | null =
      context && context.user_metrics ? context.user_metrics : null;
    if (contextMetrics == null || doc == null) {
      return true;
    }
    const activeMetrics = this._ms.activeMetrics.value;
    let ret = true;
    for (let mt of activeMetrics) {
      const docMetric = doc[`${mt.metricName}_ref_id` as keyof T] as unknown as string;
      if (
        docMetric != null &&
        !Array.isArray(docMetric) &&
        !contextMetrics[mt.metricName].includes(docMetric) &&
        !contextMetrics[mt.metricName].includes('all')
      ) {
        ret = false;
        break;
      }
    }
    return ret;
  }

  /**
   * Returns the Form Schema ids on which the active user has
   * creation permissions.
   * @returns The ids of the Form Schemas on which the user has creation permission
   */
  getWhichFormCanBeCreated(): Observable<string[]> {
    return this.fullContext.pipe(
      map(ctx => {
        if (ctx == null || ctx.user_permissions == null) {
          return [];
        }
        const schemaIds: string[] = [];
        const userPermissionRoleKeys: string[] = Object.keys(ctx.user_permissions);
        for (let roleKey of userPermissionRoleKeys) {
          const formDataActions: string[] | null =
            ctx.user_permissions[roleKey].actions['form_data'];
          const formSchemas: string[] = ctx.user_permissions[roleKey].form_schema;
          const canCreate =
            formDataActions != null &&
            (formDataActions.includes('all') || formDataActions.includes('create'));
          if (canCreate) {
            schemaIds.push(...formSchemas);
          }
        }
        if (schemaIds.includes('all')) {
          return ['all'];
        }
        return [...new Set(schemaIds)];
      }),
    );
  }

  /**
   * Checks if the active user is a Guest Only user
   * @param permissions The current user permissions
   * @returns True if the user is Guest only
   */
  isActiveUserGuestOnly(permissions: {[key: string]: any}): boolean {
    if (permissions == null) {
      return true;
    }
    return !Object.keys(permissions).some(key => key.toLowerCase() !== 'guest');
  }
}
