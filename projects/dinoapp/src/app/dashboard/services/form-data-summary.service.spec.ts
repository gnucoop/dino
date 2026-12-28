import {of as obsOf, Subject, Subscription} from 'rxjs';

import {MIN_SCAN_INTERVAL_MS} from './form-data-summary';
import {FormDataSummaryService, FormDataSummaryState} from './form-data-summary.service';

describe('FormDataSummaryService', () => {
  const FULL = Number.MAX_SAFE_INTEGER;
  let cycles: Subject<void>;
  let changes: Subject<unknown>;
  let written: boolean;
  let records: {id: string; form_schema_ref_id: string; user_data_ref_id: string}[];
  let changedSince: ReturnType<typeof vi.fn>;
  let states: FormDataSummaryState[];
  let sub: Subscription;

  const scans = () => changedSince.mock.calls.filter(c => c[2] === FULL).length;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    cycles = new Subject<void>();
    changes = new Subject<unknown>();
    written = false;
    records = [{id: 'a', form_schema_ref_id: 'f1', user_data_ref_id: 'me'}];
    changedSince = vi.fn((_name: string, _checkpoint: unknown, limit: number) =>
      obsOf(
        limit === FULL
          ? {documents: [...records], checkpoint: {id: 'a', lwt: records.length}}
          : {documents: written ? [{}] : [], checkpoint: {id: 'a', lwt: 1}},
      ),
    );
    const ctx = {activeUser: obsOf({id: 'me'}), instanceName: 'test', idle: obsOf(true)};
    const dataService = {replicationCycleComplete: cycles, changedSince};
    const fdm = {collectionChanged: changes};
    const service = new FormDataSummaryService(ctx as any, dataService as any, fdm as any);
    states = [];
    sub = service.state.subscribe(s => states.push(s));
  });

  afterEach(() => {
    sub.unsubscribe();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('reads the records once on the first visit, then shows the figures', async () => {
    await vi.advanceTimersByTimeAsync(0);
    expect(scans()).toBe(1);
    expect(states[0].summary).toBeNull();
    expect(states[states.length - 1].summary?.byForm).toEqual({f1: 1});
    expect(states[states.length - 1].updating).toBe(false);
  });

  it('does not read the records again after a sync cycle that changed nothing', async () => {
    await vi.advanceTimersByTimeAsync(0);
    cycles.next();
    await vi.advanceTimersByTimeAsync(MIN_SCAN_INTERVAL_MS * 2);
    expect(scans()).toBe(1);
  });

  it('reads them again after a write, but not within a minute of the last read', async () => {
    await vi.advanceTimersByTimeAsync(0);
    written = true;
    records.push({id: 'b', form_schema_ref_id: 'f2', user_data_ref_id: 'me'});
    changes.next({});
    await vi.advanceTimersByTimeAsync(10000);
    expect(scans()).toBe(1);
    await vi.advanceTimersByTimeAsync(MIN_SCAN_INTERVAL_MS);
    expect(scans()).toBe(2);
    expect(states[states.length - 1].summary?.byForm).toEqual({f1: 1, f2: 1});
  });

  it('shows the figures saved on the last visit at once', async () => {
    await vi.advanceTimersByTimeAsync(0);
    sub.unsubscribe();
    const service = new FormDataSummaryService(
      {activeUser: obsOf({id: 'me'}), instanceName: 'test', idle: obsOf(true)} as any,
      {replicationCycleComplete: cycles, changedSince} as any,
      {collectionChanged: changes} as any,
    );
    const next: FormDataSummaryState[] = [];
    sub = service.state.subscribe(s => next.push(s));
    expect(next[0].summary?.byForm).toEqual({f1: 1});
    await vi.advanceTimersByTimeAsync(0);
    // Nothing written since: no second read.
    expect(scans()).toBe(1);
  });
});
