import {AjfTranslocoModule} from '@ajf/core/transloco';
import {AjfReportsModule} from '@ajf/material/reports';
import {CommonModule} from '@angular/common';
import {NgModule} from '@angular/core';
import {MatButtonModule} from '@angular/material/button';
import {MatIconModule} from '@angular/material/icon';
import {MatMenuModule} from '@angular/material/menu';
import {MatProgressBarModule} from '@angular/material/progress-bar';
import {MatSnackBarModule} from '@angular/material/snack-bar';
import {BreadcrumbsModule} from '@dino/material/breadcrumbs';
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
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSnackBarModule,
    SearchFiltersBarModule,
  ],
})
export class FormsChartsModule {}
