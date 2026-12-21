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

import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  ViewEncapsulation,
} from '@angular/core';

export type ReportExportOrientation = 'portrait' | 'landscape';

/**
 * The Export button of a report and its menu: PDF and Word in portrait or landscape, Excel.
 * It only emits the choice; the host builds the file, with the header it needs.
 */
@Component({
  selector: 'dino-report-export-menu',
  templateUrl: 'report-export-menu.html',
  styleUrls: ['report-export-menu.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
})
export class ReportExportMenu {
  @Input() disabled = false;

  @Output() readonly pdf = new EventEmitter<ReportExportOrientation>();
  @Output() readonly docx = new EventEmitter<ReportExportOrientation>();
  @Output() readonly xlsx = new EventEmitter<void>();
}
