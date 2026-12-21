import {AjfTranslocoModule} from '@ajf/core/transloco';
import {AjfReportsModule} from '@ajf/material/reports';
import {CommonModule} from '@angular/common';
import {NgModule} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {MatProgressBarModule} from '@angular/material/progress-bar';
import {MatSnackBarModule} from '@angular/material/snack-bar';
import {BreadcrumbsModule} from '@dino/material/breadcrumbs';
import {ReportExportMenuModule} from '@dino/material/report-export-menu';
import {SearchFiltersBarModule} from '@dino/material/search-filters-bar';

import {FormsChartsComponent} from './components/forms-charts';
import {FormsChartsRoutingModule} from './forms-charts-routing.module';

@NgModule({
  declarations: [FormsChartsComponent],
  imports: [
    AjfReportsModule,
    AjfTranslocoModule,
    BreadcrumbsModule,
    CommonModule,
    FormsChartsRoutingModule,
    MatIconModule,
    MatProgressBarModule,
    MatSnackBarModule,
    ReportExportMenuModule,
    SearchFiltersBarModule,
  ],
})
export class FormsChartsModule {}
