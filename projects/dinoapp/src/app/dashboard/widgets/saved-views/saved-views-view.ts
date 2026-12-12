/**
 * The form a list belongs to, read from its path: /forms/<id>, or one of its
 * views such as /forms/<id>/map.
 * @param path The path of the list
 */
export function presetFormId(path: string): string | null {
  const match = /^\/forms\/([^/?#]+)/.exec(path);
  return match == null || match[1] === 'create' ? null : decodeURIComponent(match[1]);
}
