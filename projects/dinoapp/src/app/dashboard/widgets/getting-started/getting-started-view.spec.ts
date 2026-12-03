import {deriveChecklist} from './getting-started-view';

describe('deriveChecklist', () => {
  const noPrefs = {reportVisited: false, pinnedReports: []};
  const synced = {unsent: 'none' as const, lastSyncAt: 1000};

  it('starts at the first step for a new user', () => {
    const state = deriveChecklist(false, {unsent: 'unknown', lastSyncAt: null}, noPrefs);
    expect(state).toEqual({steps: [false, false, false], done: 0, current: 0});
  });

  it('does not count a sync of an empty device', () => {
    expect(deriveChecklist(false, synced, noPrefs).steps[1]).toBe(false);
  });

  it('counts the sync only once nothing is left to send', () => {
    expect(deriveChecklist(true, {unsent: 'some', lastSyncAt: 1000}, noPrefs).current).toBe(1);
    expect(deriveChecklist(true, {unsent: 'none', lastSyncAt: null}, noPrefs).current).toBe(1);
    expect(deriveChecklist(true, synced, noPrefs).current).toBe(2);
  });

  it('counts a report visited or pinned', () => {
    expect(deriveChecklist(true, synced, {reportVisited: true, pinnedReports: []}).current).toBe(
      null,
    );
    const pinned = deriveChecklist(false, synced, {reportVisited: false, pinnedReports: ['r']});
    expect(pinned.steps).toEqual([false, false, true]);
    expect(pinned.done).toBe(1);
    expect(pinned.current).toBe(0);
  });
});
