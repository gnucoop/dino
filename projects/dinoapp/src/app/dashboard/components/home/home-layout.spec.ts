import {layoutWidgets} from './home-layout';

describe('layoutWidgets', () => {
  it('puts notifications in a side column beside the blocks around it', () => {
    expect(layoutWidgets(['status', 'collect', 'continue', 'notifications'])).toEqual([
      'status',
      'collect',
      'continue',
      {side: ['notifications']},
    ]);
  });

  it('keeps my week, pinned reports and saved views as blocks of their own', () => {
    expect(
      layoutWidgets(['status', 'my-week', 'pinned-reports', 'saved-views', 'notifications']),
    ).toEqual(['status', 'my-week', 'pinned-reports', 'saved-views', {side: ['notifications']}]);
  });

  it('leaves out the side column when no side block is shown', () => {
    expect(layoutWidgets(['status', 'continue'])).toEqual(['status', 'continue']);
  });
});
