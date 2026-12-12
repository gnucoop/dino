import {
  FILTER_PRESET_PREFIX,
  FILTER_PRESET_ROUTE_PREFIX,
  linkedFilterPresets,
  recordPresetRoute,
} from './filter-presets';

describe('filter presets', () => {
  beforeEach(() => localStorage.clear());
  afterAll(() => localStorage.clear());

  it('lists the presets whose list is known, by name', () => {
    localStorage.setItem(`${FILTER_PRESET_PREFIX}Zeta`, 'z');
    localStorage.setItem(`${FILTER_PRESET_PREFIX}Alpha`, 'a');
    recordPresetRoute('Zeta', '/forms/f2');
    recordPresetRoute('Alpha', '/forms/f1');
    expect(linkedFilterPresets()).toEqual([
      {name: 'Alpha', filters: 'a', path: '/forms/f1'},
      {name: 'Zeta', filters: 'z', path: '/forms/f2'},
    ]);
  });

  it('leaves out presets saved before their list was recorded', () => {
    localStorage.setItem(`${FILTER_PRESET_PREFIX}Old`, 'o');
    expect(linkedFilterPresets()).toEqual([]);
  });

  it('keeps the list of a preset out of the preset names', () => {
    recordPresetRoute('Mine', '/forms/f1');
    const key = `${FILTER_PRESET_ROUTE_PREFIX}Mine`;
    expect(localStorage.getItem(key)).toBe('/forms/f1');
    expect(key.includes(FILTER_PRESET_PREFIX)).toBe(false);
  });

  it('records nothing without a name or a path', () => {
    recordPresetRoute('', '/forms/f1');
    recordPresetRoute('Mine', null);
    expect(localStorage.length).toBe(0);
  });
});
