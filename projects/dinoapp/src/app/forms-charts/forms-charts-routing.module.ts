import {NgModule} from '@angular/core';
import {RouterModule, Routes} from '@angular/router';
import {FormsChartsComponent} from './components/forms-charts';

const routes: Routes = [
  {path: '', component: FormsChartsComponent, data: {breadcrumbs: null, isFormData: true}},
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class FormsChartsRoutingModule {}
