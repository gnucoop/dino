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

import {Pipe, PipeTransform} from '@angular/core';
import {Model} from '@dino/core/data';

/**
 * Type representing a file field
 */
export type listCellFile = {
  type: string;
  url: string;
  name: string;
  size: string;
  content: string;
  deleteUrl?: boolean;
  deleted?: boolean;
  isDeleted?: boolean;
  /**
   * When the storage received the file (ISO string), missing on files uploaded before it was recorded
   */
  uploadedAt?: string;
};

export interface ListCellFileView {
  href: string;
  download: boolean;
  targetBlank: boolean;
  isImage: boolean;
  isAudio: boolean;
}

/**
 * Pipe that checks if a list column displays files
 */
@Pipe({name: 'dinoListCellIsFile', pure: false, standalone: false})
export class ListCellIsFile implements PipeTransform {
  constructor() {}

  transform<T extends Model = Model>(element: T | {[key: string]: any} | string): boolean {
    if (element == null || element === undefined || typeof element !== 'object') return false;
    if (typeof element === 'string') return false;
    return isFileColumn(element);
  }
}

/**
 * Builds the file view configuration (href, download, target and type) based on whether the file is an image, URL or base64 content.
 */
@Pipe({name: 'dinoFileView', pure: true, standalone: false})
export class ListCellFileViewPipe implements PipeTransform {
  transform<T extends Model = Model>(element: T | {[key: string]: any} | string): ListCellFileView {
    if (!element || typeof element !== 'object') {
      return {href: '', download: false, targetBlank: false, isImage: false, isAudio: false};
    }

    const elemObj = element as {[key: string]: string};
    const isImage = elemObj['type']?.includes('image') ?? false;
    const isAudio = elemObj['type']?.includes('audio') ?? false;
    const isUrl = !!elemObj['url'];

    // A plain string: Angular no longer treats audio[src] as a URL context (since 19.2/20
    // patches), so a SafeUrl bound there is stringified. a[href] still sanitizes the string.
    let href = '';
    if (isUrl) {
      href = elemObj['url']!;
    } else if (elemObj['content']) {
      href = elemObj['content'];
    }
    return {
      href,
      download: !isUrl,
      targetBlank: isUrl && !isImage,
      isImage,
      isAudio,
    };
  }
}

/**
 * Pipe that checks if a list cell has a deleted file as value
 */
@Pipe({name: 'dinoListCellIsDeletedFile', pure: false, standalone: false})
export class ListCellIsDeletedFile implements PipeTransform {
  constructor() {}

  transform(element: {[key: string]: any} | string | null): boolean {
    if (element == null) return true;
    if (typeof element !== 'object') return false;
    return isDeletedFile(element);
  }
}

/**
 * Pipe that checks if a list cell has a storage image url as content.
 */
@Pipe({name: 'dinoListCellIsStorageImageUrl', pure: false, standalone: false})
export class ListCellIsStorageImageUrl implements PipeTransform {
  constructor() {}

  transform<T extends Model = Model>(element: T | {[key: string]: any} | string | null): boolean {
    return isStorageFileUrl(element);
  }
}

/**
 * Pipe that returns the info of the file in the list cell
 */
@Pipe({name: 'dinoListCellGetFile', pure: false, standalone: false})
export class ListCellGetFile implements PipeTransform {
  constructor() {}

  transform<T extends Model = Model>(element: T | {[key: string]: any} | string): listCellFile {
    if (element == null || element === undefined || typeof element !== 'object')
      return {type: '', url: '', name: '', content: '', size: ''};
    if (typeof element === 'string') return {type: '', url: '', name: '', content: '', size: ''};
    const elemObj = element as listCellFile;
    return elemObj;
  }
}

/**
 * Pipe that returns the icon text descriptor of the file icon to be displayed in the cell
 */
@Pipe({name: 'dinoListCellGetFileIcon', pure: false, standalone: false})
export class ListCellGetFileIcon implements PipeTransform {
  constructor() {}

  transform<T extends Model = Model>(element: T | {[key: string]: any} | string): string {
    if (element == null || element === undefined || typeof element !== 'object') return '';
    if (typeof element === 'string') return '';
    const elemObj = element as {[key: string]: string};
    const fileType = elemObj['type'];
    if (fileType == null) return '';

    if (fileType.includes('image')) return 'image';
    if (fileType.includes('audio')) return 'audiotrack';
    if (fileType.includes('pdf')) return 'picture_as_pdf';
    return 'insert_drive_file';
  }
}

/**
 * The url of a file in the storage: `/v1/files/<uuid>` on any host, as the storage domain
 * changes from one deployment to another.
 */
const storageFileUrlRegex =
  /^https?:\/\/[^\/\s]+\/v1\/files\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/**
 * Function that determines if a value is the url of a file uploaded to the storage
 * @param value The value to check
 * @returns True if the value is a storage file url
 */
export function isStorageFileUrl(value: unknown): value is string {
  return typeof value === 'string' && storageFileUrlRegex.test(value);
}

/**
 * Function that determines if a list cell belongs to a file column (the content is an ajf file)
 * @param element The cell content
 * @returns True if the content is an ajf file upload
 */
export function isFileColumn(element: {[key: string]: any}): boolean {
  if (element == null || element === undefined || typeof element !== 'object') {
    return false;
  }
  if ('content' in element && 'size' in element && 'type' in element && 'name' in element)
    return true;
  // A file whose content has been deleted keeps only the old url and the deletion
  // flags: `content` and `size` are set to undefined and are dropped when the form
  // value is serialized to the db, so the full ajf file shape doesn't match anymore.
  return (
    'type' in element &&
    ('url' in element || 'name' in element || 'content' in element) &&
    hasDeletedFlag(element)
  );
}

/**
 * Flags set on a file field value when its file is deleted, either by the ajf
 * file input/signature components (deleteUrl) or by the backend (deleted, isDeleted).
 */
const deletedFileFlags = ['deleteUrl', 'deleted', 'isDeleted', '_deleted', 'is_deleted'];

/**
 * Function that determines if a file value is flagged as deleted
 * @param element The cell content
 * @returns True if one of the deletion flags is set
 */
function hasDeletedFlag(element: {[key: string]: any}): boolean {
  return deletedFileFlags.some(flag => element[flag] === true);
}

/**
 * Function that determines if a file cell has no file to display, because it has
 * never been filled in or because its file has been deleted.
 * @param element The cell content
 * @returns True if nothing should be displayed for the file
 */
export function isDeletedFile(element: {[key: string]: any}): boolean {
  if (element == null || element === undefined || typeof element !== 'object') {
    return false;
  }
  if (hasDeletedFlag(element)) return true;
  return element['size'] <= 0 || element['name'] == null;
}
