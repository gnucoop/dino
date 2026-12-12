import {mergeUploads} from './uploads-view';

describe('mergeUploads', () => {
  const pending = (v: {[key: string]: any}) =>
    Object.values(v).some(x => typeof x === 'string' && x.startsWith('data:'));
  const replace = (v: {[key: string]: any}, r: any, key: string) => ({...v, [key]: r.url});

  it('puts the uploaded files in place and clears the flag when none is left', () => {
    const {data, complete} = mergeUploads(
      {photo: 'data:a', sign: 'data:b', dino_filestoupload: true, name: 'x'},
      [{isUploaded: true, url: 'u1'} as any, {isUploaded: true, url: 'u2'} as any],
      ['photo', 'sign'],
      replace,
      pending,
    );
    expect(complete).toBe(true);
    expect(data).toEqual({photo: 'u1', sign: 'u2', name: 'x'});
  });

  it('keeps the content and the flag of a file whose upload failed', () => {
    const {data, complete} = mergeUploads(
      {photo: 'data:a', sign: 'data:b', dino_filestoupload: true},
      [{isUploaded: true, url: 'u1'} as any, {isUploaded: false} as any],
      ['photo', 'sign'],
      replace,
      pending,
    );
    expect(complete).toBe(false);
    expect(data).toEqual({photo: 'u1', sign: 'data:b', dino_filestoupload: true});
  });

  it('keeps answers changed while the files were uploading', () => {
    const {data} = mergeUploads(
      {photo: 'data:a', note: 'edited meanwhile', dino_filestoupload: true},
      [{isUploaded: true, url: 'u1'} as any],
      ['photo'],
      replace,
      pending,
    );
    expect(data['note']).toBe('edited meanwhile');
  });
});
