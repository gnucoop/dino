import {NgModule} from '@angular/core';
import {RouterModule, Routes} from '@angular/router';
import {DashboardMenuComponent} from './components/dashboard/dashboard-menu.component';
import {DashboardReportComponent} from './components/dashboard/dashboard-report.component';
import {DashboardHomeComponent} from './components/home/dashboard-home.component';
import {environment} from 'src/environments/environment';

const dashboardComponents = {
  home: DashboardHomeComponent,
  menu: DashboardMenuComponent,
  report: DashboardReportComponent,
};

const routes: Routes = [
  {
    path: '',
    component:
      dashboardComponents[environment.layoutConfig.dashboardType] ?? DashboardMenuComponent,
    data: {breadcrumbs: null},
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class DashboardRoutingModule {}
