import {layoutWidgets} from './home-layout';

describe('layoutWidgets', () => {
  it('stacks notifications and pinned reports in one side column', () => {
    expect(
      layoutWidgets(['status', 'collect', 'continue', 'notifications', 'pinned-reports']),
    ).toEqual(['status', 'collect', 'continue', {side: ['notifications', 'pinned-reports']}]);
  });

  it('keeps the configured order inside the side column', () => {
    expect(layoutWidgets(['pinned-reports', 'continue', 'notifications'])).toEqual([
      {side: ['pinned-reports', 'notifications']},
      'continue',
    ]);
  });

  it('leaves out the side column when no side block is shown', () => {
    expect(layoutWidgets(['status', 'continue'])).toEqual(['status', 'continue']);
  });
});
