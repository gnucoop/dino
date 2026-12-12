import {
  dashboardPrefsKey,
  legacyFavoriteReportKey,
  pinReport,
  readDashboardPrefs,
  unpinReport,
  updateDashboardPrefs,
} from './dashboard-prefs';

describe('dashboard prefs', () => {
  const instance = 'test-instance';

  beforeEach(() => localStorage.clear());
  afterAll(() => localStorage.clear());

  it('starts empty for a user without stored prefs nor legacy favourite', () => {
    expect(readDashboardPrefs(instance, 'user-a')).toEqual({
      pinnedReports: [],
      reportVisited: false,
      gettingStartedDismissed: false,
    });
  });

  it('migrates the legacy favourite into the pins, and keeps the legacy key', () => {
    localStorage.setItem(legacyFavoriteReportKey(instance), 'report-1');
    expect(readDashboardPrefs(instance, 'user-a').pinnedReports).toEqual(['report-1']);
    expect(localStorage.getItem(legacyFavoriteReportKey(instance))).toBe('report-1');
    expect(localStorage.getItem(dashboardPrefsKey(instance, 'user-a'))).not.toBeNull();
  });

  it('does not migrate again once the user has prefs', () => {
    localStorage.setItem(legacyFavoriteReportKey(instance), 'report-1');
    unpinReport(instance, 'user-a', 'report-1');
    expect(readDashboardPrefs(instance, 'user-a').pinnedReports).toEqual([]);
  });

  it('keeps each user on the device apart', () => {
    pinReport(instance, 'user-a', 'report-1');
    updateDashboardPrefs(instance, 'user-a', {gettingStartedDismissed: true});
    expect(readDashboardPrefs(instance, 'user-b')).toEqual({
      pinnedReports: [],
      reportVisited: false,
      gettingStartedDismissed: false,
    });
    expect(readDashboardPrefs(instance, 'user-a').pinnedReports).toEqual(['report-1']);
  });

  it('keeps one pin per report, in pin order', () => {
    pinReport(instance, 'user-a', 'report-1');
    pinReport(instance, 'user-a', 'report-2');
    pinReport(instance, 'user-a', 'report-2');
    expect(readDashboardPrefs(instance, 'user-a').pinnedReports).toEqual(['report-1', 'report-2']);
    unpinReport(instance, 'user-a', 'report-1');
    expect(readDashboardPrefs(instance, 'user-a').pinnedReports).toEqual(['report-2']);
  });

  it('survives corrupted stored prefs', () => {
    localStorage.setItem(dashboardPrefsKey(instance, 'user-a'), '{not json');
    expect(readDashboardPrefs(instance, 'user-a').pinnedReports).toEqual([]);
    localStorage.setItem(
      dashboardPrefsKey(instance, 'user-a'),
      JSON.stringify({pinnedReports: ['a', 3, '', 'a'], reportVisited: 'yes'}),
    );
    expect(readDashboardPrefs(instance, 'user-a')).toEqual({
      pinnedReports: ['a'],
      reportVisited: false,
      gettingStartedDismissed: false,
    });
  });

  it('writes nothing without a user', () => {
    pinReport(instance, null, 'report-1');
    pinReport(instance, undefined, 'report-1');
    expect(localStorage.length).toBe(0);
  });

  it('keeps the prefs of the backendless mock user, whose id is empty', () => {
    pinReport(instance, '', 'report-1');
    updateDashboardPrefs(instance, '', {gettingStartedDismissed: true});
    const prefs = readDashboardPrefs(instance, '');
    expect(prefs.pinnedReports).toEqual(['report-1']);
    expect(prefs.gettingStartedDismissed).toBe(true);
  });
});
