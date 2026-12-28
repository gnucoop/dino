import {presetFormId} from './saved-views-view';

describe('presetFormId', () => {
  it("reads the form of a form's list or of one of its views", () => {
    expect(presetFormId('/forms/f1')).toBe('f1');
    expect(presetFormId('/forms/f1/map')).toBe('f1');
  });

  it('finds none for other lists', () => {
    expect(presetFormId('/reports/r1')).toBeNull();
    expect(presetFormId('/forms')).toBeNull();
  });
});
