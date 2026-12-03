import {DashboardPrefs} from '@dino/core/data';
import {UnsentState} from '@dino/material/main-nav';

/**
 * The three steps of the "Get started" checklist, and which one comes next.
 */
export interface ChecklistState {
  /** Fill your first form, sync your data, look at a report. */
  steps: [boolean, boolean, boolean];
  /** How many steps are done. */
  done: number;
  /** The index of the first step not done, or null when all are. */
  current: number | null;
}

/**
 * Works out the checklist from what the device already knows. Nothing but the
 * "report visited" flag is stored: a step is done when its effect is visible.
 *
 * Syncing counts only after the first record, and only once a replication
 * cycle completed with nothing left to send: a sync of an empty device proves
 * nothing to the user.
 * @param hasRecords True when the user has at least one record on the device
 * @param sync The sync state
 * @param prefs The user's dashboard preferences
 */
export function deriveChecklist(
  hasRecords: boolean,
  sync: {unsent: UnsentState; lastSyncAt: number | null},
  prefs: Pick<DashboardPrefs, 'reportVisited' | 'pinnedReports'>,
): ChecklistState {
  const steps: [boolean, boolean, boolean] = [
    hasRecords,
    hasRecords && sync.unsent === 'none' && sync.lastSyncAt != null,
    prefs.reportVisited || prefs.pinnedReports.length > 0,
  ];
  const firstOpen = steps.indexOf(false);
  return {
    steps,
    done: steps.filter(Boolean).length,
    current: firstOpen < 0 ? null : firstOpen,
  };
}
