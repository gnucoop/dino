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

import {Observable, Subject} from 'rxjs';

/**
 * What the home dashboard remembers for one user on one device.
 *
 * It lives in the browser, keyed by instance and user, so two people sharing a
 * device each keep their own; it does not follow a user to another device.
 */
export interface DashboardPrefs {
  /** The report_data ids pinned to the dashboard, in the order they were pinned. */
  pinnedReports: string[];
  /** True once the user has opened any report. */
  reportVisited: boolean;
  /** True once the user has closed the "Get started" checklist. */
  gettingStartedDismissed: boolean;
}

export const DEFAULT_DASHBOARD_PREFS: DashboardPrefs = {
  pinnedReports: [],
  reportVisited: false,
  gettingStartedDismissed: false,
};

/**
 * The key of the single favourite report the 'report' dashboard shows. It is
 * per device, not per user; every user who opens the home dashboard on the
 * device without prefs of their own inherits it as a pin.
 * @param instanceName The Dino instance name
 */
export function legacyFavoriteReportKey(instanceName: string): string {
  return `dino_favorite_report_${instanceName}`;
}

/**
 * The localStorage key of a user's dashboard preferences.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id
 */
export function dashboardPrefsKey(instanceName: string, userDataId: string): string {
  return `dino_dashboard_${instanceName}_${userDataId}`;
}

const changes = new Subject<{instanceName: string; userDataId: string}>();

/**
 * Emits after every write, so an open dashboard can follow a pin made elsewhere.
 */
export const dashboardPrefsChanges: Observable<{instanceName: string; userDataId: string}> =
  changes.asObservable();

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Storage can be blocked (private mode, site data disabled): the dashboard
    // then forgets between visits, and nothing else breaks.
    return null;
  }
}

function sanitize(raw: unknown): DashboardPrefs {
  const value = (raw != null && typeof raw === 'object' ? raw : {}) as Partial<DashboardPrefs>;
  return {
    pinnedReports: Array.isArray(value.pinnedReports)
      ? [...new Set(value.pinnedReports.filter(id => typeof id === 'string' && id !== ''))]
      : [],
    reportVisited: value.reportVisited === true,
    gettingStartedDismissed: value.gettingStartedDismissed === true,
  };
}

/**
 * Reads a user's dashboard preferences.
 *
 * The first read for a user starts from the device's legacy favourite report,
 * if there is one, so nobody loses the report they had on the old dashboard.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id; defaults when unknown. An empty id
 *   is a known user: the backendless build's single mock user has one, and
 *   treating it as unknown silently dropped every pin and dismissal there.
 */
export function readDashboardPrefs(
  instanceName: string | null | undefined,
  userDataId: string | null | undefined,
): DashboardPrefs {
  const store = storage();
  if (store == null || !instanceName || userDataId == null) {
    return {...DEFAULT_DASHBOARD_PREFS, pinnedReports: []};
  }
  try {
    const raw = store.getItem(dashboardPrefsKey(instanceName, userDataId));
    if (raw != null) {
      return sanitize(JSON.parse(raw));
    }
    const legacy = store.getItem(legacyFavoriteReportKey(instanceName));
    const prefs = sanitize({pinnedReports: legacy ? [legacy] : []});
    store.setItem(dashboardPrefsKey(instanceName, userDataId), JSON.stringify(prefs));
    return prefs;
  } catch {
    return {...DEFAULT_DASHBOARD_PREFS, pinnedReports: []};
  }
}

/**
 * Changes a user's dashboard preferences and announces it.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id; nothing is written when unknown
 * @param change The fields to change, or a function of the current preferences
 * @returns The preferences after the change
 */
export function updateDashboardPrefs(
  instanceName: string | null | undefined,
  userDataId: string | null | undefined,
  change: Partial<DashboardPrefs> | ((prefs: DashboardPrefs) => Partial<DashboardPrefs>),
): DashboardPrefs {
  const current = readDashboardPrefs(instanceName, userDataId);
  const next = sanitize({
    ...current,
    ...(typeof change === 'function' ? change(current) : change),
  });
  const store = storage();
  if (store == null || !instanceName || userDataId == null) {
    return next;
  }
  try {
    store.setItem(dashboardPrefsKey(instanceName, userDataId), JSON.stringify(next));
    changes.next({instanceName, userDataId});
  } catch {
    // Quota or blocked storage: the change is lost, the page keeps working.
  }
  return next;
}

/**
 * Pins a report to a user's dashboard. Pinning one already pinned does nothing.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id
 * @param reportDataId The report_data id
 */
export function pinReport(
  instanceName: string | null | undefined,
  userDataId: string | null | undefined,
  reportDataId: string,
): DashboardPrefs {
  return updateDashboardPrefs(instanceName, userDataId, prefs => ({
    pinnedReports: [...prefs.pinnedReports.filter(id => id !== reportDataId), reportDataId],
  }));
}

/**
 * Removes a report from a user's dashboard.
 * @param instanceName The Dino instance name
 * @param userDataId The user's user_data id
 * @param reportDataId The report_data id
 */
export function unpinReport(
  instanceName: string | null | undefined,
  userDataId: string | null | undefined,
  reportDataId: string,
): DashboardPrefs {
  return updateDashboardPrefs(instanceName, userDataId, prefs => ({
    pinnedReports: prefs.pinnedReports.filter(id => id !== reportDataId),
  }));
}
