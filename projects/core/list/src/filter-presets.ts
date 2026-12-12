/**
 * @license
 * Copyright (C) Gnucoop soc. coop.
 *
 * This file is part of the Dino (dino).
 *
 * Dino (dino) is free software: you can redistribute it and/or
 * modify it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the License,
 * or (at your option) any later version.
 *
 * Dino (dino) is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero
 * General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with Dino (dino).
 * If not, see http://www.gnu.org/licenses/.
 *
 */
import {ActivatedRouteSnapshot} from '@angular/router';

/**
 * The prefix of the filter presets the filters bar saves in localStorage. The
 * value is the encoded filters, as the list keeps them in its `filters` query
 * parameter.
 */
export const FILTER_PRESET_PREFIX = 'filters_preset_';

/**
 * The prefix of the list each preset was saved on. Kept apart from the preset
 * itself, whose value the filters bar reads as it is, and named so that the
 * filters bar, which lists every key containing `FILTER_PRESET_PREFIX`, does
 * not offer it as a preset.
 */
export const FILTER_PRESET_ROUTE_PREFIX = 'dino_preset_route_';

/**
 * A filter preset together with the list it was saved on.
 */
export interface LinkedFilterPreset {
  name: string;
  /** The encoded filters. */
  filters: string;
  /** The path of the list, without query: /forms/<form schema id>. */
  path: string;
}

/**
 * Remembers the list a preset was saved on, so that it can be opened from
 * elsewhere, the home dashboard for instance.
 * @param name The preset name
 * @param path The path of the list, without query
 */
export function recordPresetRoute(name: string, path: string | null): void {
  if (!name || !path) {
    return;
  }
  try {
    localStorage.setItem(FILTER_PRESET_ROUTE_PREFIX + name, path);
  } catch {
    // Quota or blocked storage: the preset still works on its list.
  }
}

/**
 * The saved presets whose list is known, by name. Presets saved before their
 * list was recorded are left out: nothing tells which list they belong to.
 */
export function linkedFilterPresets(): LinkedFilterPreset[] {
  try {
    const presets: LinkedFilterPreset[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key == null || !key.startsWith(FILTER_PRESET_PREFIX)) {
        continue;
      }
      const name = key.slice(FILTER_PRESET_PREFIX.length);
      const filters = localStorage.getItem(key);
      const path = localStorage.getItem(FILTER_PRESET_ROUTE_PREFIX + name);
      if (name && filters && path) {
        presets.push({name, filters, path});
      }
    }
    return presets.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}
