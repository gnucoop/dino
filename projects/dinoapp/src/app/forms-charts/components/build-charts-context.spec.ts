import {AjfFieldType, AjfNodeType} from '@ajf/core/forms';
import {automaticReport, createReportInstance} from '@ajf/core/reports';
import {FormData} from '@dino/core/forms';

import {buildChartsContext} from './build-charts-context';

function record(id: string, data: {[key: string]: any}): FormData {
  return {
    id,
    created_at: '2026-01-01',
    updated_at: '2026-01-01',
    form_schema_ref_id: 'fs1',
    data,
  } as unknown as FormData;
}

const schema = {
  nodes: [
    {
      id: 1,
      parent: 0,
      parentNode: 0,
      name: 'slide1',
      label: 'Slide 1',
      nodeType: AjfNodeType.AjfSlide,
      nodes: [
        {
          id: 1001,
          parent: 1,
          parentNode: 0,
          name: 'age',
          label: 'Age',
          nodeType: AjfNodeType.AjfField,
          fieldType: AjfFieldType.Number,
        },
      ],
    },
  ],
  choicesOrigins: [],
};

/** Collects the html of every text widget of a report instance, depth first. */
/** The texts of a widget instance and its children, chart subtitles included. */
function texts(widget: any): string[] {
  const own = [widget.htmlText, widget.subtitle].filter(t => t != null);
  return own.concat(...(widget.content ?? []).map(texts));
}

describe('buildChartsContext', () => {
  it('flattens the answers of each record under forms[schemaId]', () => {
    const ctx = buildChartsContext('fs1', schema, [record('r1', {age: 3})]);

    expect(ctx['forms']['fs1']).toEqual([
      {
        dino_id: 'r1',
        dino_created_at: '2026-01-01',
        dino_updated_at: '2026-01-01',
        age: 3,
        form_schema_ref_id: 'fs1',
      },
    ]);
    expect(ctx['schemas']['fs1']).toBe(schema);
  });

  it('feeds the automatic report only the records it is given', () => {
    const report = automaticReport({schema: schema as any, id: 'fs1'});
    const ts = {translate: (s: string) => s} as any;
    const all = [record('r1', {age: 3}), record('r2', {age: 5}), record('r3', {age: null})];

    const full = createReportInstance(report, buildChartsContext('fs1', schema, all), ts);
    const filtered = createReportInstance(
      report,
      buildChartsContext('fs1', schema, all.slice(0, 1)),
      ts,
    );

    // The chart's subtitle carries the count of answers.
    expect(texts(full.content).join()).toContain('2 answers');
    expect(texts(filtered.content).join()).toContain('1 answer');
    expect(texts(filtered.content).join()).not.toContain('2 answers');
  });
});
