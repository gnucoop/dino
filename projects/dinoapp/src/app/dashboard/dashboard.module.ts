import {CommonModule} from '@angular/common';
import {NgModule} from '@angular/core';
import {BreadcrumbsModule as DinoBreadcrumbsModule} from '@dino/material/breadcrumbs';
import {BreakpointObserverModule} from '@dino/material/breakpoint-observer';
import {EditReportModule as DinoEditReportModule} from '@dino/material/edit-report';
import {CollectModule as DinoCollectModule} from '@dino/material/collect';
import {DashboardMenuComponent} from './components/dashboard/dashboard-menu.component';
import {DashboardReportComponent} from './components/dashboard/dashboard-report.component';
import {MatButtonModule} from '@angular/material/button';
import {MatIconModule} from '@angular/material/icon';
import {DashboardHomeComponent} from './components/home/dashboard-home.component';
import {AdminWidgetComponent} from './widgets/admin/admin-widget.component';
import {CollectWidgetComponent} from './widgets/collect/collect-widget.component';
import {ContinueWidgetComponent} from './widgets/continue/continue-widget.component';
import {GettingStartedWidgetComponent} from './widgets/getting-started/getting-started-widget.component';
import {NotificationsWidgetComponent} from './widgets/notifications/notifications-widget.component';
import {MyWeekWidgetComponent} from './widgets/my-week/my-week-widget.component';
import {PinnedReportsWidgetComponent} from './widgets/pinned-reports/pinned-reports-widget.component';
import {SavedViewsWidgetComponent} from './widgets/saved-views/saved-views-widget.component';
import {StatusCardComponent} from './widgets/status-card/status-card.component';
import {UploadsWidgetComponent} from './widgets/uploads/uploads-widget.component';

import {DashboardRoutingModule} from './dashboard-routing.module';
import {TranslocoModule} from '@jsverse/transloco';
import {TourMatMenuModule} from 'ngx-ui-tour-md-menu';
import {environment} from 'src/environments/environment';

@NgModule({
  declarations: [
    AdminWidgetComponent,
    CollectWidgetComponent,
    ContinueWidgetComponent,
    DashboardHomeComponent,
    DashboardMenuComponent,
    DashboardReportComponent,
    GettingStartedWidgetComponent,
    MyWeekWidgetComponent,
    NotificationsWidgetComponent,
    PinnedReportsWidgetComponent,
    SavedViewsWidgetComponent,
    StatusCardComponent,
    UploadsWidgetComponent,
  ],
  imports: [
    BreakpointObserverModule,
    CommonModule,
    DashboardRoutingModule,
    DinoBreadcrumbsModule,
    DinoCollectModule,
    DinoEditReportModule,
    MatButtonModule,
    MatIconModule,
    TranslocoModule,
    environment.layoutConfig.uiTourConfig ? TourMatMenuModule : [],
  ],
})
export class DashboardModule {}
