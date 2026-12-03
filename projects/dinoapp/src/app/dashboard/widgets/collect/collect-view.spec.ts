import {MAX_COLLECT_TILES, orderCollectForms, tileTone} from './collect-view';

describe('orderCollectForms', () => {
  const forms = ['Zeta', 'alpha', 'Beta', 'Gamma'].map(label => ({id: label, label, name: label}));

  it('puts the forms used last first, then the rest by label', () => {
    const ordered = orderCollectForms(forms, ['Gamma', 'Zeta', 'Gamma']);
    expect(ordered.map(f => f.id)).toEqual(['Gamma', 'Zeta', 'alpha', 'Beta']);
  });

  it('keeps at most the given number of forms', () => {
    const many = Array.from({length: 20}, (_, i) => ({id: `f${i}`, label: `F${i}`, name: ''}));
    expect(orderCollectForms(many, []).length).toBe(MAX_COLLECT_TILES);
  });
});

describe('tileTone', () => {
  it('gives a form the same colour every time, within the palette', () => {
    expect(tileTone('abc')).toBe(tileTone('abc'));
    for (const id of ['a', 'b', 'some-uuid-1234', '']) {
      expect(tileTone(id)).toBeGreaterThanOrEqual(0);
      expect(tileTone(id)).toBeLessThan(6);
    }
  });
});
