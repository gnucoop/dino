import {SyncStatus} from '@dino/material/main-nav';

/**
 * The look of the status card, which sets its icon and colours.
 */
export type StatusCardTone = 'ok' | 'pending' | 'offline' | 'problem' | 'checking' | 'local';

/**
 * What the status card says about the data on this device.
 * The strings are translation keys.
 */
export interface StatusCardView {
  tone: StatusCardTone;
  icon: string;
  headline: string;
  subtitle: string;
  /** The label of the sync button. */
  action: string;
  /** False when a sync cannot start, or would do nothing. */
  actionEnabled: boolean;
}

/**
 * Describes the sync state the way the status card shows it.
 *
 * The card must never say the data has reached the server unless a replication
 * cycle completed after the last local change, and it must never suggest that
 * data was lost: every problem it can show leaves the data on the device.
 * The checks go from the most to the least urgent: a problem hides the rest.
 * @param s The sync state
 */
export function describeSyncStatus(s: SyncStatus): StatusCardView {
  const canSync = s.online && !s.syncing;
  if (s.backendless) {
    return {
      tone: 'local',
      icon: 'smartphone',
      headline: 'Your data is on this device',
      subtitle: 'This installation keeps all its data on this device.',
      action: 'Sync now',
      actionEnabled: false,
    };
  }
  if (s.problem === 'auth') {
    return {
      tone: 'problem',
      icon: 'lock_clock',
      headline: 'Sign in again to send your data',
      subtitle: 'Your session has expired. Nothing has been lost: your data stays on this device.',
      action: 'Sign in again',
      actionEnabled: s.online,
    };
  }
  if (s.problem === 'refused') {
    return {
      tone: 'problem',
      icon: 'report',
      headline: 'Some data was not accepted by the server',
      subtitle: 'It is still on this device. Tap Sync now to see what to do.',
      action: 'Sync now',
      actionEnabled: s.online,
    };
  }
  if (s.problem === 'collections') {
    return {
      tone: 'problem',
      icon: 'sync_problem',
      headline: 'Some data could not be sent',
      subtitle: 'It is safe on this device. Dino will try again.',
      action: 'Sync now',
      actionEnabled: canSync,
    };
  }
  if (s.syncing) {
    return {
      tone: 'checking',
      icon: 'sync',
      headline: 'Sending your data',
      subtitle: 'Keep Dino open until the sync finishes.',
      action: 'Sync now',
      actionEnabled: false,
    };
  }
  if (s.unsent === 'none') {
    return {
      tone: 'ok',
      icon: 'verified_user',
      headline: 'Your data is safe',
      subtitle: 'Everything you collected on this device has reached the server.',
      action: 'Sync now',
      actionEnabled: canSync,
    };
  }
  if (!s.online) {
    return {
      tone: 'offline',
      icon: 'cloud_off',
      headline: 'Your data is on this device',
      subtitle: 'You are offline. Your data is kept here and is sent when you reconnect.',
      action: 'Sync now',
      actionEnabled: false,
    };
  }
  if (s.unsent === 'some') {
    return {
      tone: 'pending',
      icon: 'cloud_upload',
      headline: 'Your data is on this device',
      subtitle: 'Some changes have not been sent yet. Sync to send them.',
      action: 'Sync now',
      actionEnabled: canSync,
    };
  }
  return {
    tone: 'checking',
    icon: 'cloud_sync',
    headline: 'Checking your data',
    subtitle: 'Dino will confirm when everything has reached the server.',
    action: 'Sync now',
    actionEnabled: canSync,
  };
}

/**
 * The "To send" figure of the status card: a label and a detail line.
 * @param s The sync state
 */
export function describeUnsent(s: SyncStatus): {label: string; detail: string} {
  switch (s.unsent) {
    case 'none':
      return {label: 'Nothing', detail: 'All changes sent'};
    case 'some':
      return {label: 'Some changes', detail: 'Waiting to be sent'};
    default:
      return {label: 'Not checked yet', detail: 'Sync to check'};
  }
}
