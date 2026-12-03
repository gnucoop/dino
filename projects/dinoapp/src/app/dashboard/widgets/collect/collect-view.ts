import {FormSchema} from '@dino/core/forms';

/**
 * How many forms the block shows before "See all forms".
 */
export const MAX_COLLECT_TILES = 8;

/**
 * The colour families a tile can take, so neighbouring forms are told apart.
 */
const TILE_TONES = 6;

/**
 * A stable colour family for a form, so its tile keeps its colour across visits.
 * @param id The form schema id
 */
export function tileTone(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % TILE_TONES;
}

/**
 * Orders the forms the user can fill: the ones they used last first, then by
 * label, keeping at most `max` of them.
 * @param schemas The forms the user can create
 * @param recentIds Form schema ids of the user's records, most recent first
 * @param max How many to keep
 */
export function orderCollectForms<S extends Pick<FormSchema, 'id' | 'label' | 'name'>>(
  schemas: S[],
  recentIds: string[],
  max: number = MAX_COLLECT_TILES,
): S[] {
  const rank = new Map<string, number>();
  recentIds.forEach(id => {
    if (!rank.has(id)) {
      rank.set(id, rank.size);
    }
  });
  const label = (s: S) => (s.label ?? s.name ?? '').toLocaleLowerCase();
  return [...schemas]
    .sort((a, b) => {
      const ra = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const rb = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return ra !== rb ? ra - rb : label(a).localeCompare(label(b));
    })
    .slice(0, max);
}
