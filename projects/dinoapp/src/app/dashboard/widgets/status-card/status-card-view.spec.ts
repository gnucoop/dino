import {SyncStatus} from '@dino/material/main-nav';

import {describeSyncStatus, describeUnsent} from './status-card-view';

const base: SyncStatus = {
  online: true,
  syncing: false,
  lastSyncAt: 1,
  unsent: 'none',
  problem: null,
  backendless: false,
};

const status = (over: Partial<SyncStatus>): SyncStatus => ({...base, ...over});

describe('describeSyncStatus', () => {
  it('says the data is safe only after a cycle completed past the last change', () => {
    expect(describeSyncStatus(status({unsent: 'none'})).headline).toBe('Your data is safe');
    expect(describeSyncStatus(status({unsent: 'some'})).headline).not.toBe('Your data is safe');
    expect(describeSyncStatus(status({unsent: 'unknown'})).headline).not.toBe('Your data is safe');
  });

  it('keeps the data on the device, and the button off, while offline', () => {
    const view = describeSyncStatus(status({online: false, unsent: 'some'}));
    expect(view.tone).toBe('offline');
    expect(view.headline).toBe('Your data is on this device');
    expect(view.actionEnabled).toBe(false);
  });

  it('asks for a new login on an expired session, never for a logout', () => {
    const view = describeSyncStatus(status({problem: 'auth', unsent: 'some'}));
    expect(view.tone).toBe('problem');
    expect(view.action).toBe('Sign in again');
    expect(view.subtitle).toContain('Nothing has been lost');
    expect(`${view.headline} ${view.subtitle} ${view.action}`.toLowerCase()).not.toMatch(
      /log ?out|delete/,
    );
  });

  it('lets a problem win over a stale "safe"', () => {
    for (const problem of ['auth', 'refused', 'collections'] as const) {
      const view = describeSyncStatus(status({problem, unsent: 'none'}));
      expect(view.tone).toBe('problem');
      expect(view.headline).not.toBe('Your data is safe');
    }
  });

  it('never claims anything is lost, whatever the state', () => {
    const states: SyncStatus[] = [];
    for (const online of [true, false]) {
      for (const syncing of [true, false]) {
        for (const unsent of ['unknown', 'some', 'none'] as const) {
          for (const problem of [null, 'auth', 'refused', 'collections'] as const) {
            for (const backendless of [true, false]) {
              states.push({online, syncing, lastSyncAt: null, unsent, problem, backendless});
            }
          }
        }
      }
    }
    for (const s of states) {
      const view = describeSyncStatus(s);
      expect(view.headline.toLowerCase()).not.toMatch(/lost|deleted/);
      // No sync can start without a connection.
      if (!s.online) {
        expect(view.actionEnabled).toBe(false);
      }
    }
  });

  it('disables the sync button while syncing and when there is no backend', () => {
    expect(describeSyncStatus(status({syncing: true})).actionEnabled).toBe(false);
    expect(describeSyncStatus(status({backendless: true})).actionEnabled).toBe(false);
  });
});

describe('describeUnsent', () => {
  it('maps each state to its own label', () => {
    expect(describeUnsent(status({unsent: 'none'})).label).toBe('Nothing');
    expect(describeUnsent(status({unsent: 'some'})).label).toBe('Some changes');
    expect(describeUnsent(status({unsent: 'unknown'})).label).toBe('Not checked yet');
  });
});
