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
  AjfReport,
  AjfReportInstance,
  AjfReportVariable,
  createReportInstance,
} from '@ajf/core/reports';
import {TranslocoService} from '@ajf/core/transloco';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  isDevMode,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import {
  AbstractControl,
  UntypedFormArray,
  UntypedFormBuilder,
  UntypedFormControl,
  UntypedFormGroup,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import {MatDialog, MatDialogRef} from '@angular/material/dialog';
import {MatSnackBar} from '@angular/material/snack-bar';
import {ActivatedRoute, Router} from '@angular/router';
import {
  ActiveMetric,
  DataQueryOptions,
  InsertModel,
  MetricsService,
  PermissionContextService,
} from '@dino/core/data';
import {
  FORM_SCHEMA_GROUP_COLORS,
  FormSchema,
  FormSchemaGroup,
  formSchemaGroupKey,
  formSchemaGroupsCatalogue,
  FormSchemaManager,
} from '@dino/core/forms';
import {Lang, LangManager} from '@dino/core/langs';
import {ReportSchema, ReportSchemaManager} from '@dino/core/reports';
import {IconsService} from '@dino/material/icons-service';
import {format} from 'date-fns';
import {RxDocument} from 'rxdb';
import {ReportSchemaNameMatchValidator} from './report-schema-name-validator';
import {
  BehaviorSubject,
  combineLatest,
  forkJoin,
  Observable,
  of as obsOf,
  Subscription,
  throwError,
} from 'rxjs';
import {
  catchError,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
  withLatestFrom,
} from 'rxjs/operators';

import {ImportReportSchema} from './import-report-schema';
import {ErrorHandlerMessageService} from '@dino/core/error-handler';

/**
 * An option of the group picker: a group already used by some report schema, or a new one
 * to create with the typed name.
 */
export type ReportGroupOption =
  | {kind: 'existing'; group: FormSchemaGroup}
  | {kind: 'create'; name: string};

/**
 * Rejects two groups with the same name, compared trimmed and case-insensitively.
 */
export function uniqueReportGroupNames(control: AbstractControl): ValidationErrors | null {
  const keys = ((control.value ?? []) as FormSchemaGroup[])
    .map(group => formSchemaGroupKey(group?.name))
    .filter(key => key.length > 0);
  return new Set(keys).size === keys.length ? null : {duplicateGroup: true};
}

/**
 * The Report Schema Editor component.
 * Report Schemas can be viewed or edited and saved here.
 */
@Component({
  selector: 'dino-edit-report-schema',
  styleUrls: ['edit-report-schema.scss'],
  templateUrl: 'edit-report-schema.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
})
export class EditReportSchema implements OnInit, OnDestroy {
  /**
   * List of filtered Material Icons identifiers
   */
  filteredIcons: Observable<string[]> = obsOf([]);

  /**
   * The Ajf Report instance
   */
  reportInstance$: Observable<AjfReportInstance | null>;

  /**
   * All the available active metrics.
   */
  availableMetrics: BehaviorSubject<ActiveMetric[]>;

  /**
   * Form group for editing the Report Schema attributes
   */
  readonly formGroup: Observable<UntypedFormGroup>;

  /**
   * The colors a group can take.
   */
  readonly groupColors = FORM_SCHEMA_GROUP_COLORS;

  /**
   * The text typed in the group picker. It is not part of the form group: it only
   * searches the groups to add.
   */
  readonly groupSearchCtrl = new UntypedFormControl('');

  /**
   * The options of the group picker: the known groups not assigned yet that match the
   * search, and the new group to create when the search names none of them.
   */
  readonly groupOptions: Observable<ReportGroupOption[]>;

  /**
   * The Report schema id
   */
  private _reportSchemaId: Observable<string | null>;

  /**
   * The Report schema object
   */
  private _reportSchema: Observable<ReportSchema | null>;

  /**
   * All the Form Schemas used by the Report
   */
  private _formSchemas: Observable<FormSchema[]>;
  get formSchemas(): Observable<FormSchema[]> {
    return this._formSchemas;
  }

  /**
   * The Schema object imported from Xls
   */
  private _importedReportSchema: BehaviorSubject<AjfReport | null> =
    new BehaviorSubject<AjfReport | null>(null);

  /**
   * True if the active user may save this Report Schema: create it when it is new, edit it
   * otherwise. Same checks as the add button and the edit flag on the reports page, which the
   * builder's URL can bypass.
   */
  readonly saveAllowed: Observable<boolean>;

  /**
   * True once there is a schema to save: the stored one when editing, or an imported XLSForm.
   * A new Report Schema cannot be written by hand, only imported.
   */
  readonly hasSchema: Observable<boolean>;

  /**
   * Emitted when the Form Schema is saved
   */
  private _saveEvt: EventEmitter<void> = new EventEmitter<void>();

  /**
   * The Save subscription
   */
  private _saveSub: Subscription = Subscription.EMPTY;

  /**
   * A reference to the MatDialog that contains the Xlsform Import component
   */
  private _dialogRef?: MatDialogRef<ImportReportSchema>;

  /**
   * Subscribes to the value returned by the MatDialog on its closing event
   */
  private _dialogSub: Subscription = Subscription.EMPTY;

  constructor(
    protected _cdr: ChangeDetectorRef,
    private _router: Router,
    private _route: ActivatedRoute,
    private _reportSchemaManager: ReportSchemaManager,
    private _snackbar: MatSnackBar,
    private _dialog: MatDialog,
    private _formBuilder: UntypedFormBuilder,
    private _schemaNameValidator: ReportSchemaNameMatchValidator,
    private _iconsService: IconsService,
    private _metricService: MetricsService,
    private _translocoService: TranslocoService,
    private _fs: FormSchemaManager,
    private _ehms: ErrorHandlerMessageService,
    private _pcs: PermissionContextService,
    private _lm: LangManager,
  ) {
    this._reportSchemaId = this._route.params.pipe(
      map(params => params['report_schema_id']),
      shareReplay(1),
    );

    this.saveAllowed = this._reportSchemaId.pipe(
      switchMap(id =>
        id == null
          ? this._pcs
              .getAllowedActions('report_schema', 'all')
              .pipe(map(actions => actions.includes('create')))
          : this._pcs.permissionContext.pipe(
              map(context => this._pcs.checkPermission(id, 'report_schema', 'edit', context)),
            ),
      ),
      catchError(() => obsOf(false)),
    );

    this._reportSchema = this._reportSchemaId.pipe(
      map(schemaId => {
        if (schemaId == null) {
          return obsOf(null);
        }
        return this._reportSchemaManager.get(schemaId).pipe(
          map(doc => {
            if (doc == null) {
              return null;
            }
            const item = doc.toJSON();
            return item;
          }),
        );
      }),
      switchMap(schema => schema as Observable<ReportSchema>),
      shareReplay(1),
    );

    this.hasSchema = combineLatest([this._reportSchema, this._importedReportSchema]).pipe(
      map(([reportSchema, imported]) => reportSchema != null || imported != null),
    );

    this.availableMetrics = this._metricService.activeMetrics;

    this._formSchemas = this._reportSchema.pipe(
      switchMap(rs => {
        if (!rs || !rs.form_schema_ids || !rs.form_schema_ids.length) return obsOf([]);
        const queryOptions: DataQueryOptions = {
          selector: {
            id: {$in: rs.form_schema_ids},
            is_deleted: {$ne: true},
          },
        };
        return this._fs.query(queryOptions);
      }),
    );

    this.reportInstance$ = combineLatest([this._reportSchema, this._importedReportSchema]).pipe(
      map(([editedSchema, importedSchema]) => {
        if (editedSchema == null && importedSchema == null) {
          return null;
        }
        return createReportInstance(
          importedSchema ?? (editedSchema ? editedSchema.schema : {}),
          {},
          this._translocoService,
        );
      }),
    );

    this.formGroup = this._reportSchema.pipe(
      map(rs =>
        this._formBuilder.group({
          name: [
            rs ? rs.name : null,
            Validators.required,
            this._schemaNameValidator.nameCheck(this._reportSchemaManager, this._cdr, rs?.name),
          ],
          label: [rs ? rs.label : null, Validators.required],
          icon: [rs ? rs.icon : null],
          icon_set: [
            rs && rs.icon && rs.icon.includes('icon-') ? 'humanitarian' : 'default',
            Validators.required,
          ],
          required_metrics: [
            rs && rs.required_metrics && rs.required_metrics.length ? rs.required_metrics : [],
          ],
          groups: this._formBuilder.array(
            (rs?.report_schema_groups ?? []).map(group => this._groupControl(group)),
            {validators: uniqueReportGroupNames},
          ),
        }),
      ),
      shareReplay(1),
    );

    // The report groups make a catalogue of their own, separate from the form groups.
    const groupCatalogue = this._reportSchemaManager.list().pipe(
      map(docs =>
        formSchemaGroupsCatalogue(
          docs
            .filter(doc => doc != null)
            .map(doc => ({
              form_schema_groups: doc.report_schema_groups,
              updated_at: doc.updated_at,
            })),
        ),
      ),
    );
    const assignedGroups = this.formGroup.pipe(
      switchMap(fg => {
        const groups = this.groupsArray(fg);
        return groups.valueChanges.pipe(startWith(groups.value)) as Observable<FormSchemaGroup[]>;
      }),
    );
    const groupSearch = this.groupSearchCtrl.valueChanges.pipe(
      startWith(''),
      map(value => (typeof value === 'string' ? value : '')),
    );
    this.groupOptions = combineLatest([groupCatalogue, assignedGroups, groupSearch]).pipe(
      map(([catalogue, assigned, search]) => {
        const assignedKeys = assigned.map(group => formSchemaGroupKey(group?.name));
        const key = formSchemaGroupKey(search);
        const existing: ReportGroupOption[] = catalogue
          .filter(group => !assignedKeys.includes(formSchemaGroupKey(group.name)))
          .filter(group => formSchemaGroupKey(group.name).includes(key))
          .map(group => ({kind: 'existing', group}));
        const known = [...assignedKeys, ...catalogue.map(g => formSchemaGroupKey(g.name))];
        const create: ReportGroupOption[] =
          key.length > 0 && !known.includes(key) ? [{kind: 'create', name: search.trim()}] : [];
        return [...create, ...existing];
      }),
    );

    this._saveSub = this._saveEvt
      .pipe(
        withLatestFrom(
          this._reportSchema,
          this._importedReportSchema,
          this.formGroup,
          this._fs.list(),
        ),
        switchMap(([_, reportSchema, importedReportSchema, formGroup, fsList]) => {
          if (importedReportSchema == null && reportSchema == null) {
            return obsOf(null);
          }
          const schema = importedReportSchema ?? (reportSchema ? reportSchema.schema : {});
          let form_schema_ids: string[] = [];
          if (importedReportSchema) {
            form_schema_ids = this._extractFormSchemaIds(schema, fsList);
          } else {
            form_schema_ids = reportSchema ? reportSchema.form_schema_ids : [];
          }
          const reportPatch: InsertModel<ReportSchema> = {
            schema: schema,
            form_schema_ids: form_schema_ids,
            name: formGroup.get('name')?.value?.trim(),
            label: formGroup.get('label')?.value,
            icon: formGroup.get('icon')?.value,
            required_metrics: formGroup.get('required_metrics')?.value,
            report_schema_groups: this._groupsValue(formGroup),
            created_at: format(new Date(), 'yyyy-MM-dd'),
          };
          if (reportSchema == null) {
            return this._reportSchemaManager.create(reportPatch).pipe(
              catchError(err => {
                this._ehms.captureErrorMessage(
                  `Could not create report schema: ${JSON.stringify(err)}`,
                  'error',
                );
                return obsOf(null);
              }),
              take(1),
            );
          }
          return this._reportSchemaManager.patch({...reportSchema, ...reportPatch}).pipe(
            catchError(err => {
              if (isDevMode()) {
                console.log(err);
              }
              this._ehms.captureErrorMessage(
                `Could not patch report schema: ${JSON.stringify(err)}`,
                'error',
              );
              return obsOf(null);
            }),
            take(1),
          );
        }),
      )
      .subscribe(rs => {
        if (rs != null) {
          this._saveImportedTranslations();
          this._snackbar.open(`"${rs.label}" saved`, 'SAVE', {duration: 5000});
          this._router.navigateByUrl('/reports');
        } else {
          this._snackbar.open('Oops! Something went wrong saving the Report', 'ERROR', {
            duration: 5000,
          });
        }
      });
  }

  /**
   * Opens the Import Xlsform dialog
   */
  openImportDialog(): void {
    this._dialogRef = this._dialog.open(ImportReportSchema);
    this._dialogSub = this._dialogRef
      .afterClosed()
      .pipe(
        switchMap(rs => rs as Observable<AjfReport | null>),
        map(rs => rs),
        catchError(err => throwError(() => new Error(err)) as Observable<null>),
        take(1),
      )
      .subscribe((reportSchema: AjfReport | null) => {
        if (reportSchema != null) {
          this._updateImportedReportSchema(reportSchema);
        }
      });
  }

  ngOnInit() {
    const iconSetValueChanges = this.formGroup.pipe(
      switchMap(fg => fg.get('icon_set')!.valueChanges.pipe(startWith(fg.get('icon_set')?.value))),
    );
    const iconValueChanges = this.formGroup.pipe(switchMap(fg => fg.get('icon')!.valueChanges));
    this.filteredIcons = combineLatest([iconSetValueChanges, iconValueChanges]).pipe(
      withLatestFrom(this._iconsService.getIcons(), this._iconsService.getHumanitarianIcons()),
      map(([[iconSetValue, iconValue], availableIcons, availableHumanitarianIcons]) => {
        if (iconValue == null || iconSetValue == null) {
          return [];
        }
        return this._filterIcons(
          iconSetValue === 'default' ? availableIcons : availableHumanitarianIcons,
          iconValue,
        );
      }),
    );
  }

  /**
   * The groups assigned to the report schema, in the editor's form group.
   */
  groupsArray(formGroup: UntypedFormGroup): UntypedFormArray {
    return formGroup.get('groups') as UntypedFormArray;
  }

  /**
   * Assigns a group picked from the group picker. A known group comes with its color and
   * description; a new one takes the first color the other groups of this report schema
   * do not use.
   */
  addGroup(formGroup: UntypedFormGroup, option: ReportGroupOption): void {
    const groups = this.groupsArray(formGroup);
    if (option.kind === 'existing') {
      groups.push(this._groupControl(option.group));
    } else {
      const used = (groups.value as FormSchemaGroup[]).map(group => group.color);
      const color =
        this.groupColors.find(c => !used.includes(c)) ??
        this.groupColors[groups.length % this.groupColors.length];
      groups.push(this._groupControl({name: option.name, color}));
    }
    groups.markAsDirty();
    this.groupSearchCtrl.setValue('');
  }

  /**
   * Removes a group from the report schema.
   */
  removeGroup(formGroup: UntypedFormGroup, index: number): void {
    const groups = this.groupsArray(formGroup);
    groups.removeAt(index);
    groups.markAsDirty();
  }

  /**
   * The label of a group picker option, once picked: the input is cleared instead.
   */
  groupOptionLabel(): string {
    return '';
  }

  private _groupControl(group: FormSchemaGroup): UntypedFormGroup {
    return this._formBuilder.group({
      name: [group.name ?? '', [Validators.required, Validators.maxLength(200)]],
      description: [group.description ?? ''],
      color: [group.color ?? this.groupColors[this.groupColors.length - 1]],
    });
  }

  /**
   * The groups to store: trimmed, without the empty fields and the unnamed groups.
   */
  private _groupsValue(formGroup: UntypedFormGroup): FormSchemaGroup[] {
    const groups = (this.groupsArray(formGroup)?.value ?? []) as FormSchemaGroup[];
    return groups
      .map(group => ({
        name: (group.name ?? '').trim(),
        ...(group.description?.trim() ? {description: group.description.trim()} : {}),
        ...(group.color ? {color: group.color} : {}),
      }))
      .filter(group => group.name.length > 0);
  }

  /**
   * Finds and returns an array of form schema UUIds used
   * by the provided AjfReport as AjfReportVariables.
   * If schema names are used instead uuids, they will be replaced with correct uuid.
   * @param reportSchema The AjfReport to be checked
   * @param formSchemaItems The list of all form schemas
   * @returns An array of the found UUIds
   */
  private _extractFormSchemaIds(
    reportSchema: AjfReport,
    formSchemaItems: RxDocument<FormSchema>[],
  ): string[] {
    const formSchemaIds: string[] = [];
    if (reportSchema == null || reportSchema.variables == null) {
      return formSchemaIds;
    }
    const variables: AjfReportVariable[] = reportSchema.variables;
    const regexForm = /(?<=forms\[['"])(.*?)(?=['"]\])/gi;
    const regexSchema = /(?<=schemas\[['"])(.*?)(?=['"]\])/gi;
    for (let variable of variables) {
      const matches = variable.formula.formula.match(regexForm);
      if (matches != null && matches.length === 1) {
        if (this._checkIfValidUUID(matches[0])) {
          formSchemaIds.push(matches[0]);
        } else {
          const schema = formSchemaItems.find(itm => itm.name === matches[0]);
          if (schema) {
            formSchemaIds.push(schema.id);
            variable.formula.formula = variable.formula.formula.replace(matches[0], schema.id);
          }
        }
      } else {
        const sMatches = variable.formula.formula.match(regexSchema);
        if (sMatches != null && sMatches.length === 1 && !this._checkIfValidUUID(sMatches[0])) {
          const schema = formSchemaItems.find(itm => itm.name === sMatches[0]);
          if (schema) {
            variable.formula.formula = variable.formula.formula.replace(sMatches[0], schema.id);
          }
        }
      }
    }
    return formSchemaIds;
  }

  /**
   * Filters the list of Material Icons
   * @param code The icon code identifier
   * @returns The list of filtered icons
   */
  private _filterIcons(icons: string[], code: string): string[] {
    const filterValue = code.toLowerCase();
    return icons.filter(icon =>
      icon
        .toLowerCase()
        .replace('_', ' ')
        .replace('icon-', '')
        .replace('-', ' ')
        .includes(filterValue),
    ) as string[];
  }

  /**
   * Updates the current imported report schema
   * @param schema The report schema
   */
  private _updateImportedReportSchema(schema: AjfReport | null): void {
    if (schema == null) {
      return;
    }
    this._importedReportSchema.next(schema);
  }

  /**
   * Stores the translations of an imported xls report: @ajf/core's xlsReport puts those of its
   * "global filter" sheet, converted by formconv, in the report's `translations`, by language.
   * As for an imported form schema, a language with no stored Lang is created and the others
   * take the report's strings over theirs. A report loaded from the database brings none: they
   * were stored when it was imported.
   */
  private _saveImportedTranslations(): void {
    const imported = this._importedReportSchema.value as {
      translations?: {[lang: string]: {[text: string]: string}};
    } | null;
    const translations = imported?.translations;
    if (translations == null || Object.keys(translations).length === 0) {
      return;
    }
    this._lm
      .list()
      .pipe(
        take(1),
        switchMap(docs => {
          const langs: Lang[] = docs.map(l => l.toJSON() as Lang);
          return forkJoin(
            Object.keys(translations).map(name => {
              const lang = langs.find(l => l.name === name);
              const saved =
                lang == null
                  ? this._lm.create({name, schema: translations[name]} as Lang)
                  : this._lm.patch({
                      id: lang.id,
                      schema: {...lang.schema, ...translations[name]},
                    } as Lang);
              return saved.pipe(take(1));
            }),
          );
        }),
        catchError(err => {
          this._ehms.captureErrorMessage(
            `Could not save the report schema translations: ${JSON.stringify(err)}`,
            'error',
          );
          return obsOf([]);
        }),
      )
      .subscribe(saved => {
        for (const lang of saved) {
          if (lang != null) {
            this._translocoService.setTranslation(lang.schema, lang.name);
          }
        }
      });
  }

  /**
   * Checks if a string is valid UUId
   * @param str The string to be checked
   * @returns True if the string is a vaid UUId
   */
  private _checkIfValidUUID(str: string): boolean {
    const regexExp =
      /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/gi;

    return regexExp.test(str);
  }

  /**
   * Saves the Report Schema
   */
  save(): void {
    this._saveEvt.emit();
  }

  ngOnDestroy() {
    this._saveEvt.complete();
    this._saveSub.unsubscribe();
    this._dialogSub.unsubscribe();
  }
}
