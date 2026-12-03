import {isDraft, recordChips, recordLabel, recordMetricIds, recordState} from './continue-view';

const at = (iso: string) => Date.parse(iso);

describe('recordState', () => {
  const record = (data: any, updated_at: string) => ({data, updated_at, created_at: '2026-12-01'});

  it('reports a draft first, whatever the sync says', () => {
    expect(recordState(record({dinoinvalid: true}, '2026-12-01T10:00:00Z'), null, 'none')).toBe(
      'draft',
    );
    expect(recordState(record({$invalid: true}, '2026-12-01T10:00:00Z'), null, 'some')).toBe(
      'draft',
    );
  });

  it('reports nothing as unsent once a cycle completed after the last change', () => {
    const r = record({}, '2026-12-01T12:00:00Z');
    expect(recordState(r, at('2026-12-01T10:00:00Z'), 'none')).toBe('sent');
  });

  it('reports a record changed after the last cycle as not sent', () => {
    const r = record({}, '2026-12-01T12:00:00Z');
    expect(recordState(r, at('2026-12-01T10:00:00Z'), 'some')).toBe('unsent');
    expect(recordState(r, at('2026-12-01T13:00:00Z'), 'some')).toBe('sent');
  });

  it('never calls sent a record of a device that never synced', () => {
    expect(recordState(record({}, '2026-12-01T12:00:00Z'), null, 'unknown')).toBe('unsent');
  });
});

describe('isDraft', () => {
  it('knows both draft markers', () => {
    expect(isDraft({data: {dinoinvalid: true}})).toBe(true);
    expect(isDraft({data: {$invalid: true}})).toBe(true);
    expect(isDraft({data: {}})).toBe(false);
  });
});

describe('recordLabel', () => {
  const schema = (ids: string[][]) =>
    ({schema: {stringIdentifier: ids.map(value => ({label: 'x', value}))}} as any);

  it('joins the identifier fields of the form', () => {
    const data = {name: 'Mario', surname: 'Rossi', town: 'Kampala'};
    expect(recordLabel({data}, schema([['name', 'surname'], ['town']]))).toBe(
      'Mario Rossi · Kampala',
    );
  });

  it('skips empty and structured values, and gives up when nothing is left', () => {
    expect(recordLabel({data: {a: '', b: {x: 1}}}, schema([['a', 'b']]))).toBeNull();
    expect(recordLabel({data: {a: 'x'}}, undefined)).toBeNull();
  });
});

describe('record metrics', () => {
  const record = {project_ref_id: 'p1', location_ref_id: 'l1', area_ref_id: null};

  it('keeps only the links of active metrics, in display order', () => {
    expect(recordMetricIds(record, new Set(['location', 'project', 'area']))).toEqual([
      {metric: 'project', id: 'p1'},
      {metric: 'location', id: 'l1'},
    ]);
    expect(recordMetricIds(record, new Set(['location']))).toEqual([
      {metric: 'location', id: 'l1'},
    ]);
  });

  it('shows names, and leaves out the links it cannot name', () => {
    const refs = recordMetricIds(record, new Set(['project', 'location']));
    const names = new Map([
      ['project:p1', 'Water access'],
      ['location:l1', ''],
    ]);
    expect(recordChips(refs, names, new Map([['project', 'work']]))).toEqual([
      {metric: 'project', icon: 'work', name: 'Water access'},
    ]);
  });
});
