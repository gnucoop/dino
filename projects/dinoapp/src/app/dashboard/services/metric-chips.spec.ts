import {recordChips, recordMetricIds} from './metric-chips';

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
