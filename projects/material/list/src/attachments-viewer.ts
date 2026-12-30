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

import {TranslocoService} from '@ajf/core/transloco';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  Inject,
  Signal,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {MAT_DIALOG_DATA, MatDialog, MatDialogConfig, MatDialogRef} from '@angular/material/dialog';
import {MatPaginatorIntl, PageEvent} from '@angular/material/paginator';
import {transformDateByLocale} from '@dino/core/langs';
import {ListHeader} from '@dino/core/list';
import {parseISO} from 'date-fns';

import {ImagePreview} from './image-preview';
import {isDeletedFile, isStorageFileUrl, listCellFile} from './list-cell-file';
import {PaginatorIntl} from './paginator-intl';

/**
 * A file attached to a form data, with the field it belongs to
 */
export interface FormDataAttachment {
  /**
   * The label of the field holding the file
   */
  label: string;
  /**
   * The 1-based position of the repeating slide the file is in, null outside of one
   */
  slideIndex: number | null;
  /**
   * The file, as the list cells display it
   */
  file: listCellFile;
}

/**
 * Tells whether a form data value is a file that can be opened: an ajf file
 * (file, image, signature, audio) that has not been deleted, or the url of a
 * file uploaded to the storage.
 * @param value A value of the form data
 * @returns True if the value is a file to list among the attachments
 */
export function isAttachment(value: unknown): boolean {
  if (typeof value === 'string') {
    return isStorageFileUrl(value);
  }
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const file = value as {[key: string]: any};
  const hasSource =
    (typeof file['url'] === 'string' && file['url'].length > 0) ||
    (typeof file['content'] === 'string' && file['content'].length > 0);
  return 'type' in file && hasSource && !isDeletedFile(file);
}

/**
 * Collects the files attached to a form data, in the order of the list columns.
 * The values of a repeating slide are stored as `<field>__<index>`, and give one
 * entry per slide. Only the fields with a column are looked at: a field the
 * list hides from the User, by node visibility, keeps its files hidden too.
 * @param data The data of the form data
 * @param headers The list headers, which give the field labels
 * @returns The attachments found
 */
export function collectAttachments(
  data: {[key: string]: any} | null | undefined,
  headers: ListHeader<any>[],
): FormDataAttachment[] {
  if (data == null) {
    return [];
  }
  const attachments: FormDataAttachment[] = [];
  const add = (key: string, label: string, slideIndex: number | null) => {
    const value = data[key];
    if (isAttachment(value)) {
      attachments.push({label, slideIndex, file: toListCellFile(value)});
    }
  };

  for (const header of headers) {
    if (!header.dataColumn) {
      continue;
    }
    const column = String(header.column);
    if (header.repeatingSlideColumn) {
      Object.keys(data)
        .map(key => ({key, index: repeatingSlideIndex(key, column)}))
        .filter(({index}) => index != null)
        .sort((a, b) => a.index! - b.index!)
        .forEach(({key, index}) => add(key, header.label, index! + 1));
    } else {
      add(column, header.label, null);
    }
  }
  return attachments;
}

/**
 * Returns the repeating slide index of a data key, if the key belongs to the field
 */
function repeatingSlideIndex(key: string, field: string): number | null {
  const prefix = `${field}__`;
  if (!key.startsWith(prefix)) {
    return null;
  }
  const index = key.slice(prefix.length);
  return /^\d+$/.test(index) ? Number(index) : null;
}

/**
 * Gives a storage url the shape of a file: the list treats such urls as images.
 */
function toListCellFile(value: string | listCellFile): listCellFile {
  if (typeof value === 'string') {
    return {type: 'image', url: value, name: '', size: '', content: ''};
  }
  return value;
}

/**
 * Formats a file size in bytes for display
 * @param size The size in bytes, as a number or a numeric string
 * @returns The size with its unit, or null when the size is not known
 */
export function formatFileSize(size: number | string | null | undefined): string | null {
  const bytes = typeof size === 'string' ? Number(size) : size;
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

/**
 * Tells whether a file still holds its content, waiting to be uploaded to the storage
 * @param file The file
 * @returns True if the file is not in the storage yet
 */
export function isPendingUpload(file: listCellFile): boolean {
  return !file.url && typeof file.content === 'string' && file.content.startsWith('data:');
}

/**
 * A dialog that lists the files attached to a form data
 */
@Component({
  selector: 'dino-attachments-viewer',
  styleUrls: ['attachments-viewer.scss'],
  templateUrl: 'attachments-viewer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
  // The dialog is not created inside the list, which provides the translated labels to its own paginator.
  providers: [{provide: MatPaginatorIntl, useClass: PaginatorIntl}],
})
export class AttachmentsViewer {
  readonly pageSize = 10;
  readonly pageIndex = signal(0);
  readonly pageAttachments = computed(() => {
    const start = this.pageIndex() * this.pageSize;
    return this.data.attachments.slice(start, start + this.pageSize);
  });
  readonly formatFileSize = formatFileSize;
  readonly isPendingUpload = isPendingUpload;
  /**
   * The active language, read by the template so that the dates follow a change of it
   */
  readonly lang: Signal<string>;

  constructor(
    public dialogRef: MatDialogRef<AttachmentsViewer>,
    @Inject(MAT_DIALOG_DATA) public data: {attachments: FormDataAttachment[]},
    private _dialog: MatDialog,
    private _ts: TranslocoService,
  ) {
    this.lang = toSignal(this._ts.langChanges$, {initialValue: this._ts.getActiveLang()});
  }

  /**
   * Formats the upload date of a file in the format of the language, as the list
   * formats its timestamps
   * @param uploadedAt The upload date, as an ISO string
   * @param lang The language to format the date for
   * @returns The formatted date, or null when the date is not valid
   */
  formatUploadDate(uploadedAt: string, lang: string): string | null {
    const date = parseISO(uploadedAt);
    return isNaN(date.valueOf()) ? null : transformDateByLocale(date, lang, 'short');
  }

  /**
   * Opens an image in the image preview dialog
   * @param file The image file
   */
  previewImage(file: listCellFile): void {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.panelClass = 'image-preview-dialog';
    dialogConfig.data = file;
    this._dialog.open(ImagePreview, dialogConfig);
  }

  /**
   * Shows the page the paginator moved to
   * @param event The paginator event
   */
  onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
  }

  /**
   * Closes the dialog
   */
  close(): void {
    this.dialogRef.close();
  }
}
