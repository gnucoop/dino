import {
  FormDataSummary,
  MIN_SCAN_INTERVAL_MS,
  readSummaryCache,
  scanDelay,
  summarize,
  summaryCacheKey,
  SUMMARY_RECENT,
  SummarizedRecord,
  summaryIsCurrent,
  writeSummaryCache,
} from './form-data-summary';

describe('form data summary', () => {
  // Wednesday 10 December 2025: the week starts on Monday the 8th.
  const now = new Date(2025, 11, 10, 12);
  const checkpoint = {id: 'z', lwt: 42};
  const record = (over: Partial<SummarizedRecord>): SummarizedRecord => ({
    id: Math.random().toString(36),
    form_schema_ref_id: 'f1',
    user_data_ref_id: 'me',
    created_at: '2025-01-01',
    updated_at: '2025-01-01T00:00:00Z',
    ...over,
  });

  it('leaves out deleted records, however they were deleted', () => {
    const s = summarize(
      [record({}), record({_deleted: true}), record({is_deleted: true})],
      'me',
      now,
      checkpoint,
    );
    expect(s.byForm).toEqual({f1: 1});
    expect(s.ownCount).toBe(1);
  });

  it('counts records per form, for every user', () => {
    const s = summarize(
      [record({}), record({form_schema_ref_id: 'f2'}), record({user_data_ref_id: 'other'})],
      'me',
      now,
      checkpoint,
    );
    expect(s.byForm).toEqual({f1: 2, f2: 1});
    expect(s.ownCount).toBe(2);
  });

  it('counts the week from Monday and the month from the first, inclusive', () => {
    const s = summarize(
      [
        record({created_at: '2025-12-08'}),
        record({created_at: '2025-12-07'}),
        record({created_at: '2025-12-01'}),
        record({created_at: '2025-11-30'}),
      ],
      'me',
      now,
      checkpoint,
    );
    expect(s.thisWeek).toBe(1);
    expect(s.thisMonth).toBe(3);
  });

  it("counts the user's drafts, old and new style, and nobody else's", () => {
    const s = summarize(
      [
        record({data: {dinoinvalid: true}}),
        record({data: {$invalid: true}}),
        record({data: {dinoinvalid: false}}),
        record({user_data_ref_id: 'other', data: {dinoinvalid: true}}),
      ],
      'me',
      now,
      checkpoint,
    );
    expect(s.ownDrafts).toBe(2);
  });

  it("keeps the user's latest records, newest first", () => {
    const s = summarize(
      [
        record({id: 'a', updated_at: '2025-12-01T10:00:00Z'}),
        record({id: 'b', updated_at: '2025-12-03T10:00:00Z', form_schema_ref_id: 'f2'}),
        record({id: 'c', updated_at: null, created_at: '2025-12-02'}),
        record({id: 'x', user_data_ref_id: 'other', updated_at: '2025-12-09T10:00:00Z'}),
      ],
      'me',
      now,
      checkpoint,
    );
    expect(s.recent).toEqual([
      {id: 'b', form: 'f2'},
      {id: 'c', form: 'f1'},
      {id: 'a', form: 'f1'},
    ]);
  });

  it(`keeps at most ${SUMMARY_RECENT} recent records`, () => {
    const many = Array.from({length: SUMMARY_RECENT + 5}, (_, i) =>
      record({id: `r${i}`, updated_at: `2025-12-01T00:00:${`${i}`.padStart(2, '0')}Z`}),
    );
    expect(summarize(many, 'me', now, checkpoint).recent.length).toBe(SUMMARY_RECENT);
  });

  it("counts the user's records of each of the last seven days, oldest first", () => {
    const s = summarize(
      [
        record({created_at: '2025-12-10'}),
        record({created_at: '2025-12-10T09:00:00Z'}),
        record({created_at: '2025-12-04'}),
        record({created_at: '2025-12-03'}),
        record({created_at: '2025-12-10', user_data_ref_id: 'other'}),
      ],
      'me',
      now,
      checkpoint,
    );
    expect(s.ownByDay.map(d => d.day)).toEqual([
      '2025-12-04',
      '2025-12-05',
      '2025-12-06',
      '2025-12-07',
      '2025-12-08',
      '2025-12-09',
      '2025-12-10',
    ]);
    expect(s.ownByDay.map(d => d.records)).toEqual([1, 0, 0, 0, 0, 0, 2]);
  });

  it("lists the user's records still waiting for their files, newest first", () => {
    const s = summarize(
      [
        record({id: 'old', updated_at: '2025-12-01T00:00:00Z', data: {dino_filestoupload: true}}),
        record({id: 'new', updated_at: '2025-12-09T00:00:00Z', data: {dino_filestoupload: true}}),
        record({id: 'done', data: {}}),
        record({id: 'x', user_data_ref_id: 'other', data: {dino_filestoupload: true}}),
        record({id: 'gone', is_deleted: true, data: {dino_filestoupload: true}}),
      ],
      'me',
      now,
      checkpoint,
    );
    expect(s.pendingUploadCount).toBe(2);
    expect(s.pendingUploads.map(r => r.id)).toEqual(['new', 'old']);
  });

  it('has no own figures for an unknown user', () => {
    const s = summarize([record({})], null, now, checkpoint);
    expect(s.ownCount).toBe(0);
    expect(s.recent).toEqual([]);
    expect(s.byForm).toEqual({f1: 1});
  });

  describe('when to read again', () => {
    const summary = summarize([], 'me', now, checkpoint);

    it('holds while nothing was written and the day is the same', () => {
      expect(summaryIsCurrent(summary, now, false)).toBe(true);
    });

    it('is stale after a write, on another day, or when there is none', () => {
      expect(summaryIsCurrent(summary, now, true)).toBe(false);
      expect(summaryIsCurrent(summary, new Date(2025, 11, 11, 1), false)).toBe(false);
      expect(summaryIsCurrent(null, now, false)).toBe(false);
    });

    it('keeps two scans a minute apart', () => {
      expect(scanDelay(null, 1000)).toBe(0);
      expect(scanDelay(1000, 1000 + 20000)).toBe(MIN_SCAN_INTERVAL_MS - 20000);
      expect(scanDelay(1000, 1000 + MIN_SCAN_INTERVAL_MS + 1)).toBe(0);
    });
  });

  describe('cache', () => {
    const instance = 'test-instance';
    const summary: FormDataSummary = summarize([record({})], 'me', now, checkpoint);

    beforeEach(() => localStorage.clear());
    afterAll(() => localStorage.clear());

    it('gives back what was saved', () => {
      writeSummaryCache(instance, 'me', summary);
      expect(readSummaryCache(instance, 'me')).toEqual(summary);
    });

    it('keeps each user apart', () => {
      writeSummaryCache(instance, 'me', summary);
      expect(readSummaryCache(instance, 'other')).toBeNull();
    });

    it('ignores a summary saved by an older version, without the newer figures', () => {
      const {ownByDay, pendingUploads, pendingUploadCount, ...older} = summary;
      localStorage.setItem(summaryCacheKey(instance, 'me'), JSON.stringify(older));
      expect(readSummaryCache(instance, 'me')).toBeNull();
    });

    it('ignores corrupted or foreign content', () => {
      localStorage.setItem(summaryCacheKey(instance, 'me'), '{not json');
      expect(readSummaryCache(instance, 'me')).toBeNull();
      localStorage.setItem(summaryCacheKey(instance, 'me'), JSON.stringify({day: 1}));
      expect(readSummaryCache(instance, 'me')).toBeNull();
    });

    it('saves nothing for an unknown user', () => {
      writeSummaryCache(instance, null, summary);
      expect(localStorage.length).toBe(0);
    });
  });
});
