import {AjfForm} from '@ajf/core/forms';
import {
  AjfReport,
  AjfReportInstance,
  automaticReport,
  createReportInstance,
  downloadReportDoc,
  exportReportXlsx,
  openReportPdf,
} from '@ajf/core/reports';
import {TranslocoService} from '@ajf/core/transloco';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  ViewChild,
  ViewEncapsulation,
} from '@angular/core';
import {MatSnackBar} from '@angular/material/snack-bar';
import {ActivatedRoute} from '@angular/router';
import {FormData, FormDataManager, FormInfo, FormSchema, FormSchemaManager} from '@dino/core/forms';
import {FilterItem, FiltersService, NodeVisibility, sectionStorageKey} from '@dino/core/list';
import {UserDataManager, UserGroupManager} from '@dino/core/users';
import {ListDataSource} from '@dino/material/list';
import {ReportExportOrientation} from '@dino/material/report-export-menu';
import {SearchFiltersBar} from '@dino/material/search-filters-bar';
import {AlignmentType, HeadingLevel, Paragraph} from 'docx';
import {combineLatest, Observable, Subject} from 'rxjs';
import {
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
  takeUntil,
  tap,
} from 'rxjs/operators';
import {environment} from 'src/environments/environment';

import {buildChartsContext} from './build-charts-context';

/**
 * Emits once the browser has painted the current frame. Reading thousands of records and
 * evaluating the report block the main thread for seconds: waiting for the paint first lets
 * the loader show up before that work starts, instead of a page that looks frozen.
 */
function afterPaint(): Observable<void> {
  return new Observable<void>(subscriber => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timeout = setTimeout(() => {
        subscriber.next();
        subscriber.complete();
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    };
  });
}

/**
 * The Charts view of a form: the AJF automatic report of the form schema, evaluated on the
 * records that match the filters shared with the Data and Map views.
 *
 * The records come from the local database, like the table and the map, so the report works
 * offline and counts the records not synced yet.
 */
@Component({
  selector: 'dinoapp-forms-charts',
  templateUrl: 'forms-charts.html',
  styleUrls: ['forms-charts.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
})
export class FormsChartsComponent implements AfterViewInit, OnDestroy {
  @ViewChild(SearchFiltersBar) filtersBar?: SearchFiltersBar;

  readonly isDataList = 'form';
  readonly secondaryMetricFieldsDisplayed: {[metricName: string]: string | string[]} | null =
    environment.metricsConfig.secondaryMetricFieldsDisplayed ?? null;

  /**
   * The shared list data source. Reused to populate the filter fields and to decode the
   * active filter into a query (via `queryDM`); its paged results are unused. Its count is
   * not shown: it follows every change to the collection, while the report is a snapshot.
   */
  readonly dataSource: ListDataSource<FormData, FormSchema>;

  /** The report evaluated on the filtered records; null until the first query ends. */
  instance: AjfReportInstance | null = null;

  /**
   * The number of records the current report is evaluated on, shown as the result count so
   * that the count, the report and the PDF header always agree.
   */
  recordCount = 0;

  /** The number of active filters; null until the first query runs. */
  filtersCount: number | null = null;

  /**
   * True while the records of a new filter are being read and the report rebuilt: a thin
   * progress bar shows above the previous report until the new one replaces it.
   */
  loading = true;

  private _formSchema: FormSchema | null = null;
  private readonly _destroy = new Subject<void>();
  private readonly _schemaId: string;
  private readonly _additionalDataSchema$: Observable<FormSchema | null>;
  private readonly _nodesVisibility$: Observable<NodeVisibility[]>;

  constructor(
    private _route: ActivatedRoute,
    private _cdr: ChangeDetectorRef,
    private _filtersService: FiltersService,
    private _formDataManager: FormDataManager,
    private _formSchemaManager: FormSchemaManager,
    private _translateService: TranslocoService,
    private _snackbar: MatSnackBar,
    private _udm: UserDataManager,
    private _ugm: UserGroupManager,
  ) {
    this._schemaId = this._route.snapshot.params['form_schema_id'];

    // Reset any basic-filter form groups left over from another view: the FiltersService
    // is a root singleton shared with the Table and Map views.
    this._filtersService.clearAdditionalBasicFilters();

    this.dataSource = new ListDataSource(
      this._formDataManager,
      this._filtersService,
      this._formSchemaManager,
      this.isDataList,
    );

    // Schema with resolved relationships — mirrors FormsListComponent and FormsMapComponent.
    this._additionalDataSchema$ = this._formSchemaManager.get(this._schemaId).pipe(
      filter(schema => schema != null),
      switchMap(schema => this._formSchemaManager.getSchemaWithRelationships(schema, true, null)),
      shareReplay(1),
    );

    // Ajf node visibility — drives which advanced-filter fields are available.
    this._nodesVisibility$ = combineLatest([
      this._additionalDataSchema$,
      this._udm.getActiveUserData(),
      this._ugm.getActiveUserGroups(),
    ]).pipe(
      map(([fschema, activeUser, activeUserGroups]) => {
        if (fschema == null || activeUser == null || activeUserGroups == null) {
          return [];
        }
        const dinoFormInfo: FormInfo = {
          activeUser,
          activeUserGroups,
          createdAt: null,
          status: null,
          allStatuses: [],
          user: null,
          userGroups: null,
        };
        return this._formSchemaManager.getPermissionsRelevant(fschema.schema.nodes, dinoFormInfo);
      }),
      shareReplay(1),
    );
  }

  ngAfterViewInit(): void {
    this._nodesVisibility$
      .pipe(takeUntil(this._destroy))
      .subscribe(nv => (this.dataSource.nodesVisibility = nv));

    this._additionalDataSchema$.pipe(take(1)).subscribe(schema => {
      this._formSchema = schema;
      // The report depends on the schema only: build it once, evaluate it on every filter.
      const report: AjfReport | null =
        schema == null
          ? null
          : automaticReport({schema: schema.schema as Partial<AjfForm>, id: schema.id});

      // Subscribe before the filter initialization below. FiltersService.queryString replays
      // its last value only while someone is subscribed (shareReplay with refCount), and that
      // value may predate the filters restored below. Subscribed first, the seed and the
      // restored filter arrive in the same tick, and the debounce keeps only the latter.
      combineLatest([
        // Seed an empty filter so the report of all the records shows straight away. The
        // same filter emitted again (the seed followed by the real empty filter, a filter
        // applied twice) would rebuild an identical report: drop the repeats.
        this._filtersService.queryString.pipe(
          startWith(this._emptyQueryString()),
          distinctUntilChanged(),
        ),
        this._formDataManager.permissionContext,
      ])
        .pipe(
          debounceTime(50),
          tap(() => {
            this.loading = true;
            this._cdr.markForCheck();
          }),
          // Let the loader paint before the long, blocking work below.
          switchMap(args => afterPaint().pipe(map(() => args))),
          switchMap(([queryString, permissionContext]) => {
            this.filtersCount = this._countFilters(queryString);
            const query = this.dataSource.queryDM(
              queryString,
              permissionContext,
              false,
              schema,
              null,
              null,
              [],
              true,
            );
            return this._formDataManager.query(query).pipe(take(1));
          }),
          map(docs => docs.map(doc => doc.toJSON() as FormData)),
          takeUntil(this._destroy),
        )
        .subscribe(records => {
          this.recordCount = records.length;
          this.instance =
            report == null || schema == null
              ? null
              : createReportInstance(
                  report,
                  buildChartsContext(schema.id, schema.schema, records),
                  this._translateService,
                );
          this.loading = false;
          this._cdr.markForCheck();
        });

      // Now trigger the filter initialization that makes queryString emit.
      this.dataSource.additionalDataSchema = schema as FormSchema;
      this._initBasicFilters(schema);
      this._cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this._destroy.next();
    this._destroy.complete();
    this.dataSource.disconnect();
    this._filtersService.clearModelFilters();
    this._filtersService.clearCustomFilters();
    this._filtersService.clearAdditionalBasicFilters();
    this._filtersService.storageKey = null;
  }

  /** Opens the current report as a PDF. */
  exportPdf(orientation: ReportExportOrientation): void {
    if (this.instance == null) {
      return;
    }
    const header: any[] = [
      {
        text: this._reportLabel(),
        fontSize: 22,
        bold: true,
        alignment: 'center',
        margin: [0, 0, 0, 10],
      },
      {
        text: this._itemsFoundText(),
        fontSize: 14,
        alignment: 'left',
        margin: [0, 0, 0, 10],
      },
    ];
    openReportPdf(this.instance, orientation, undefined, header);
  }

  /** Downloads the current report as a Word document. */
  exportDocx(orientation: ReportExportOrientation): void {
    if (this.instance == null) {
      return;
    }
    const header: Paragraph[] = [
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        text: this._reportLabel(),
      }),
      new Paragraph({text: this._itemsFoundText()}),
    ];
    downloadReportDoc(this.instance, header, orientation as any);
  }

  /** Downloads the exportable widgets of the current report as an Excel file. */
  exportXlsx(): void {
    if (this.instance == null) {
      return;
    }
    if (!exportReportXlsx(this.instance, {})) {
      this._snackbar.open(
        this._translateService.translate('No exportable widget found in this report'),
        undefined,
        {duration: 5000},
      );
    }
  }

  /**
   * Registers the metric/status/user basic filters on the shared FiltersService, then
   * re-initializes the bar. Mirrors FormsMapComponent._initBasicFilters.
   */
  private _initBasicFilters(schema: FormSchema | null): void {
    const labels = ['form_status', 'user_data', 'unavailableFilter'];
    if (schema) {
      if (!schema.form_schema_metrics || !schema.form_schema_metrics.length) {
        labels.push('project', 'location', 'area', 'case', 'organization');
      } else {
        labels.push(...schema.form_schema_metrics);
      }
    }
    for (const label of labels) {
      if (this._filtersService.availableBasicFilterLabels.indexOf(label) > -1) {
        this._filtersService.addBasicFilter(label);
      }
    }
    if (this.filtersBar != null) {
      // The charts summarize the data of the form, so they use the very filters of its
      // table: same section, same storage key.
      this._filtersService.storageKey = sectionStorageKey(
        'filters',
        this._route.snapshot,
        undefined,
      );
      this.filtersBar.initFilters();
    }
  }

  private _reportLabel(): string {
    return this._formSchema?.label || this._formSchema?.name || '';
  }

  private _itemsFoundText(): string {
    return `${this._translateService.translate('Items found')}: ${this.recordCount}`;
  }

  private _countFilters(queryString: string): number {
    try {
      const parsed: {filters?: FilterItem[]} = JSON.parse(decodeURI(atob(queryString)));
      return parsed.filters?.length ?? 0;
    } catch {
      return 0;
    }
  }

  /** The base64-encoded empty filter, as ListDataSource encodes "no filters". */
  private _emptyQueryString(): string {
    return btoa(encodeURI(JSON.stringify({filters: [], additionalFiltersLogic: 'and'})));
  }
}
