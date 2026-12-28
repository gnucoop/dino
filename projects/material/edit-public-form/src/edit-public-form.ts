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
  AjfForm,
  AjfFormActionEvent,
  AjfFormSerializer,
  AjfFormRendererService,
  AjfSlideInstance,
} from '@ajf/core/forms';
import {AjfPageSlider} from '@ajf/core/page-slider';
import {AjfCurrentSlidePipe, AjfFormRenderer} from '@ajf/material/forms';
import {Location} from '@angular/common';
import {UntypedFormGroup} from '@angular/forms';
import {
  AfterViewChecked,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  isDevMode,
  OnDestroy,
  Output,
  ViewChild,
  ViewEncapsulation,
} from '@angular/core';
import {MatSnackBar} from '@angular/material/snack-bar';
import {ActivatedRoute} from '@angular/router';
import {ActionTrigger, ActionTriggerData, InsertModel} from '@dino/core/data';
import {FileUploadService} from '@dino/core/file-upload';
import {
  FormData,
  FormSchema,
  FormStatus,
  isArchivedFormSchema,
  OnlineFormDataManager,
  OnlineFormSchemaManager,
  OnlineFormStatusManager,
} from '@dino/core/forms';
import {OnlineLangManager} from '@dino/core/langs';
import {OnlineUserDataManager} from '@dino/core/users';
import {TranslocoService} from '@jsverse/transloco';
import {format} from 'date-fns';
import {BehaviorSubject, Observable, Subscription, combineLatest, of as obsOf} from 'rxjs';
import {
  catchError,
  filter,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
  tap,
  withLatestFrom,
} from 'rxjs/operators';

const successMsg = 'Form submitted successfully!';
const redoBtn = 'FILL OUT ANOTHER ONE';
const errorMsg = 'Unable to save form.';
const retryBtn = 'TRY AGAIN';

@Component({
  selector: 'dino-edit-public-form',
  templateUrl: 'edit-public-form.html',
  styleUrls: ['edit-public-form.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  standalone: false,
})
export class EditPublicForm implements AfterViewChecked, OnDestroy {
  /**
   * If true, the content of the Ajf Form Fields is centered
   */
  @Input() centeredFieldsContent: boolean = false;

  /**
   * @deprecated No longer passed to the renderer: the restyled AJF form lays a
   * field out as a row of label, control and hint, so a form is always a single
   * column. Kept so that existing templates still compile. The multi-column
   * layout of the search filters is its own, in `dino-search-filters-widget`.
   */
  @Input() maxColumns: 1 | 2 | 3 = 1;

  /**
   * Custom languages to be shown in the survey Language Selector.
   * When undefined, the selector falls back to the Transloco configured languages.
   */
  @Input() customLanguages: string[] | undefined;

  /**
   * Platform logo shown in the "Powered by" footer branding. When unset, the
   * branding line is hidden. Provided by the host app (from environment config).
   */
  @Input() logoUrl?: string;

  /**
   * Platform/product name shown next to the logo ("Powered by <name>").
   */
  @Input() poweredByName = 'Dino';

  /**
   * True if the Form can have one or more null Metrics. When false, every Metric
   * type associated with the Form Schema must be provided in the public Url query
   * params, otherwise the form is not opened. Defaults to false.
   */
  @Input() hasOptionalMetrics: boolean = false;

  /**
   * The Ajf Form object
   */
  readonly form: Observable<AjfForm>;

  /**
   * The Ajf FormSchema object
   */
  readonly formSchema: Observable<FormSchema | null>;

  /**
   * The Form schema Statuses for the current Form schema
   */
  readonly formSchemaStatuses: Observable<FormStatus[] | null>;

  /**
   * True if no validation errors are encountered in the AjfForm
   */
  readonly isValid: Observable<boolean>;

  /**
   * True when a required Metric of the Form Schema is missing from the public
   * Url query params. When true the form is not rendered and an error is shown.
   */
  readonly requiredMetricsMissing$: Observable<boolean>;

  /**
   * Render state of the required-Metrics check: `checking` until the Form Schema
   * has been fetched, then `ok` or `missing`. The intermediate state is what the
   * template gates on: `requiredMetricsMissing$` alone emits nothing until the
   * schema arrives, so an `async` pipe on it reads as `null` on the first change
   * detection passes, which is not `false` and would flash the "missing
   * information" message before the check has actually run. `archived` when the
   * Form Schema is archived: it takes no new data, so the form is not shown.
   */
  readonly metricsState$: Observable<'checking' | 'ok' | 'missing' | 'archived'>;

  /**
   * True if the form has been submitted.
   */
  readonly submitted = new BehaviorSubject<boolean>(false);

  /**
   * The index of the slide (section) currently shown by the Ajf page slider.
   */
  readonly currentSlide$ = new BehaviorSubject<number>(0);

  /**
   * The total number of slides (sections) in the current form.
   */
  readonly slidesNum$: Observable<number>;

  /**
   * The label of the slide (section) currently on screen, for the heading under
   * the progress bar. Null on a slide with no label of its own.
   */
  readonly currentSlideLabel$: Observable<string | null>;

  /**
   * True when the currently shown slide has no validation errors (all its
   * mandatory questions are filled). Used to gate the "Avanti" button.
   */
  readonly currentSlideValid$: Observable<boolean>;

  /**
   * Fill percentage (0–100) of the section progress bar: on section n of N the
   * bar fills to n/N, so the first section shows a partial fill and the last
   * section reads 100%.
   */
  readonly progress$: Observable<number>;

  /**
   * The Ajf form renderer instance, used to drive the custom prev/next footer.
   */
  private _formRenderer?: AjfFormRenderer;

  /**
   * The same renderer as an observable, so the slide heading can follow it: the
   * instance only arrives once the view has been checked.
   */
  private readonly _formRenderer$ = new BehaviorSubject<AjfFormRenderer | null>(null);

  /**
   * Subscription to the page slider scroll events.
   */
  private _sliderSub: Subscription = Subscription.EMPTY;

  /**
   * The page slider `_sliderSub` is subscribed to, so that the wiring is
   * attempted until the slider exists and redone when it is replaced.
   */
  private _wiredSlider?: AjfPageSlider;

  @ViewChild('formContainer') set formRenderer(fr: AjfFormRenderer | undefined) {
    this._formRenderer = fr;
    this._formRenderer$.next(fr ?? null);
    if (fr == null) {
      this._sliderSub.unsubscribe();
      this._sliderSub = Subscription.EMPTY;
      this._wiredSlider = undefined;
      return;
    }
    this._wireSlider();
  }

  ngAfterViewChecked(): void {
    this._wireSlider();
  }

  /**
   * Subscribes to the page slider's paging, once there is a slider to subscribe
   * to.
   *
   * The renderer creates its slider inside an `*ngIf` on its own `slides`
   * observable, so on the check that hands this component the renderer,
   * `formSlider` is still undefined. Wiring only from the @ViewChild setter
   * would therefore silently never happen, leaving `currentSlide$` -- and with
   * it the progress bar, the slide heading and the footer buttons -- pinned to
   * the first slide. Hence the retry on every check, guarded by the slider that
   * is already wired so a rebuild (a language change) re-subscribes and every
   * other check does nothing.
   */
  private _wireSlider(): void {
    const slider = this._formRenderer?.formSlider;
    if (slider == null || slider === this._wiredSlider) {
      return;
    }
    this._wiredSlider = slider;
    this._sliderSub.unsubscribe();
    // The slider reports -1 until its first page settles.
    const page = () => Math.max(0, slider.currentPage ?? 0);
    this.currentSlide$.next(page());
    this._sliderSub = slider.pageScrollFinish.subscribe(() => {
      this.currentSlide$.next(page());
      this._cdr.markForCheck();
    });
    this._triggerInitialValidation();
  }

  /**
   * Emitted when a user tries to save a form
   */
  private _saveFormEvt: EventEmitter<AjfFormActionEvent> = new EventEmitter<AjfFormActionEvent>();

  /**
   * Save form event subscription
   */
  private _saveFormSub: Subscription;

  private _loadLangsSub: Subscription = Subscription.EMPTY;

  /**
   * Subscribes to the ajf validation state to save the form
   */
  private _saveValidFormSub: Subscription = Subscription.EMPTY;

  /**
   * While true, the save button is disabled
   */
  isSaving: boolean = false;

  /**
   * Event emitted as an Action hook
   */
  @Output() readonly emitActionTrigger: EventEmitter<ActionTrigger<FormData>> = new EventEmitter<
    ActionTrigger<FormData>
  >();

  constructor(
    route: ActivatedRoute,
    fsm: OnlineFormSchemaManager,
    fstm: OnlineFormStatusManager,
    fdm: OnlineFormDataManager,
    udm: OnlineUserDataManager,
    lm: OnlineLangManager,
    location: Location,
    snackBar: MatSnackBar,
    private frs: AjfFormRendererService,
    ts: TranslocoService,
    private _cdr: ChangeDetectorRef,
    uploadService: FileUploadService,
  ) {
    // The lang collection must be created before querying it: `list()` waits on
    // the collection-created flag, which is only set by subscribing to `init()`.
    this._loadLangsSub = lm
      .init()
      .pipe(switchMap(() => lm.loadLangs()))
      .subscribe();
    this.slidesNum$ = frs.slidesNum;

    // The current slide is invalid when its 1-based position is in the list of
    // slide positions with errors (AjfFormRendererService.errorPositions).
    // `currentSlide$` is the 0-based page index, hence the +1.
    this.currentSlideValid$ = combineLatest([
      this.currentSlide$,
      frs.errorPositions.pipe(startWith([] as number[])),
    ]).pipe(
      map(([current, positions]) => !(positions || []).includes(current + 1)),
      shareReplay(1),
    );

    this.progress$ = combineLatest([this.currentSlide$, this.slidesNum$]).pipe(
      map(([current, total]) =>
        total > 0 ? Math.min(100, Math.round(((current + 1) / total) * 100)) : 0,
      ),
      shareReplay(1),
    );

    // Which slide a page index lands on is not a division: a repeating slide
    // holds one page per repetition, and a start message takes a page of its
    // own. Rather than keep a second copy of that arithmetic in step with the
    // renderer's, resolve it with the very pipe the renderer uses.
    // The renderer's slides do not replay their last value, so they are subscribed to once
    // per renderer and combined with the page: resubscribing on every page change would
    // wait for the next change of the nodes, and keep the label of the first slide.
    const currentSlide = new AjfCurrentSlidePipe();
    const slides$ = this._formRenderer$.pipe(
      switchMap(fr =>
        fr
          ? fr.slides.pipe(map(slides => ({fr, slides})))
          : obsOf({fr: null, slides: [] as AjfSlideInstance[]}),
      ),
    );
    this.currentSlideLabel$ = combineLatest([slides$, this.currentSlide$]).pipe(
      map(([{fr, slides}, page]) => {
        const cur = currentSlide.transform(
          slides,
          page,
          fr?.hasStartMessage ?? false,
          fr?.hasEndMessage ?? false,
        );
        return cur.slide?.node?.label ?? null;
      }),
      shareReplay(1),
    );

    // Populate the survey language selector with the app's configured languages.
    // Without this the selector falls back to a single default language and the
    // user cannot switch back once they change it.
    if (this.customLanguages == null) {
      this.customLanguages = (ts.getAvailableLangs() as (string | {id: string})[]).map(lang =>
        typeof lang === 'string' ? lang : lang.id,
      );
    }

    const formSchemaManagerInit = fsm.init();
    const formDataManagerInit = fdm.init();
    const userDataManagerInit = udm.init();
    const formStatusManagerInit = fstm.init();

    const formSchemaId = route.params.pipe(
      map(params => params['form_schema_id'] as string),
      tap(id => {
        if (id == null) {
          location.back();
        }
      }),
      filter(id => id != null),
      shareReplay(1),
    );

    const metricParams = route.queryParams.pipe(
      map(params => {
        const ids: {[key: string]: string | null} = {};
        const metricNames = ['project', 'location', 'area', 'case', 'organization'];
        metricNames.forEach(metric => {
          ids[metric] = params[metric] ? (params[metric] as string) : null;
        });
        return ids;
      }),
    );

    this.formSchema = formSchemaId.pipe(
      switchMap(schemaId =>
        formSchemaManagerInit.pipe(
          switchMap(() =>
            fsm.get(schemaId).pipe(
              map(doc => {
                if (doc == null) {
                  return null;
                }
                return doc;
              }),
            ),
          ),
        ),
      ),
      shareReplay(1),
    );

    /**
     * Ritorna l'elenco degli stati attivi per il formschema corrente
     */
    this.formSchemaStatuses = this.formSchema.pipe(
      switchMap(schema =>
        formStatusManagerInit.pipe(
          switchMap(() => {
            if (schema == null) {
              return obsOf([]);
            }
            return fstm.formStatusesOfSchema(schema);
          }),
        ),
      ),
    );

    const anonymousUserData = userDataManagerInit.pipe(
      switchMap(() => udm.getDefaultAnonymousUser()),
    );

    this.form = combineLatest([
      this.formSchema,
      anonymousUserData,
      metricParams,
      ts.langChanges$,
    ]).pipe(
      map(([fschema, activeUser, metricIds, _lang]) => {
        if (fschema == null) {
          snackBar.open('Oops! We could not find this Form Schema', 'FORM NOT FOUND', {
            duration: 5000,
          });
          return AjfFormSerializer.fromJson({});
        }
        const schema = JSON.parse(JSON.stringify(fschema.schema));
        if (schema.choicesOrigins == null) {
          schema.choicesOrigins = [];
        }
        const fdata = {dino_form_info: {activeUser, activeUserGroups: [], metrics: metricIds}};
        return AjfFormSerializer.fromJson(schema, fdata);
      }),
      shareReplay(1),
    );

    this.isValid = frs.errors.pipe(
      map(errors => errors === 0),
      shareReplay(1),
    );

    // The public form must open only if every required Metric is present in the
    // Url. When Metrics are optional (hasOptionalMetrics) none are required.
    this.requiredMetricsMissing$ = combineLatest([this.formSchema, metricParams]).pipe(
      map(([fschema, metricIds]) => {
        if (fschema == null || this.hasOptionalMetrics) {
          return false;
        }
        const requiredMetrics = fschema.form_schema_metrics ?? [];
        return requiredMetrics.some(metric => metricIds[metric] == null);
      }),
      shareReplay(1),
    );

    this.metricsState$ = combineLatest([this.requiredMetricsMissing$, this.formSchema]).pipe(
      map(([missing, fs]) =>
        isArchivedFormSchema(fs) ? 'archived' : missing ? 'missing' : ('ok' as const),
      ),
      startWith('checking' as const),
      shareReplay(1),
    );

    this._saveFormSub = this._saveFormEvt
      .pipe(
        withLatestFrom(anonymousUserData, this.formSchema, metricParams, this.formSchemaStatuses),
        switchMap(([_, anonUserData, fschema, metricIds, formStatuses]) => {
          this.isSaving = true;
          if (
            fschema == null ||
            isArchivedFormSchema(fschema) ||
            (fschema &&
              fschema.form_status_ref_id &&
              fschema.form_status_ref_id.length &&
              (!formStatuses || !formStatuses.length))
          ) {
            return obsOf(null);
          }
          const data = frs.getFormValue();
          // Files reach the record as base64, never the storage: an anonymous user cannot
          // upload them. Flagged as the other forms do, so that once logged in the row shows
          // its upload icon.
          if (uploadService.hasFilesToUpload(data)) {
            data['dino_filestoupload'] = true;
          }

          let defaultFormStatus: string | null =
            formStatuses && formStatuses.length
              ? formStatuses.reduce((prev, curr) =>
                  prev.status_level < curr.status_level ? prev : curr,
                ).id
              : null;

          const form: InsertModel<FormData> = {
            user_data_ref_id: anonUserData?.id ?? '',
            form_schema_ref_id: fschema?.id,
            area_ref_id: metricIds['area'] || null,
            case_ref_id: metricIds['case'] || null,
            location_ref_id: metricIds['location'] || null,
            project_ref_id: metricIds['project'] || null,
            organization_ref_id: metricIds['organization'] || null,
            form_status_ref_id: defaultFormStatus,
            data,
            created_at: format(new Date(), 'yyyy-MM-dd'),
          };
          // Anonymous/public users can insert form_data but only have `select` permission on `id`.
          // A failed attempt ends as a null result, never as an error: an error would
          // end this subscription, and with it every later attempt to send the form.
          return formDataManagerInit.pipe(
            switchMap(() =>
              fdm
                .create(form, ['id'])
                .pipe(map(res => (res != null ? ({...form, ...res} as FormData) : null))),
            ),
            catchError(() => obsOf(null)),
          );
        }),
        withLatestFrom(anonymousUserData),
      )
      .subscribe(([res, anonUser]) => {
        if (res != null) {
          const trigData: ActionTriggerData<FormData> = {
            doc: res,
            additional_info: {
              activeUser: anonUser,
            },
          };
          const trigger: ActionTrigger<FormData> = {
            name: 'Form Data Created',
            triggerType: 'on_form_data_creation',
            triggerData: trigData,
          };
          this.emitActionTrigger.emit(trigger);
          this.submitted.next(true);

          snackBar
            .open(ts.translate(successMsg), ts.translate(redoBtn), {duration: 15000})
            .onAction()
            .pipe(
              tap(() => {
                this.windowReload();
              }),
              take(1),
            )
            .subscribe();
        } else {
          // Sends the same answers again: they are still in the form, which a page
          // reload would have emptied.
          snackBar
            .open(ts.translate(errorMsg), ts.translate(retryBtn), {duration: 15000})
            .onAction()
            .pipe(
              tap(() => {
                this.saveForm();
              }),
              take(1),
            )
            .subscribe();
          this.isSaving = false;
        }
      });
  }

  windowReload() {
    window.location.reload();
  }

  /**
   * Saves the form
   */
  saveForm() {
    this._saveValidFormSub = this.isValid
      .pipe(
        tap(valid => {
          if (valid) {
            this._saveFormEvt.emit();
          } else {
            if (isDevMode()) {
              console.log('Invalid form');
            }
          }
        }),
        take(1),
      )
      .subscribe();

    this._saveValidFormSub.unsubscribe();
  }

  /**
   * Forces one validation pass on the form as soon as it is rendered.
   *
   * AjfFormRendererService only emits validation state (`errors` /
   * `errorPositions`) after the first form value change, so on a fresh load the
   * "Forward"/"Send" buttons would stay enabled even with empty mandatory fields
   * — the gating would only start working after the user edits a field. Once the
   * form view exists we re-run the form group's validity (deferred so our async
   * pipes are already subscribed and don't miss the emission), which makes empty
   * mandatory fields disable the buttons from the very start.
   */
  private _triggerInitialValidation(): void {
    setTimeout(() => {
      this.frs.formGroup
        .pipe(
          filter((fg): fg is UntypedFormGroup => fg != null),
          take(1),
        )
        .subscribe(fg => fg.updateValueAndValidity());
    });
  }

  /**
   * Navigates to the next slide (section) of the form.
   */
  nextSlide(): void {
    this._formRenderer?.formSlider.slide({dir: 'forward'});
  }

  /**
   * Navigates to the previous slide (section) of the form.
   */
  prevSlide(): void {
    this._formRenderer?.formSlider.slide({dir: 'back'});
  }

  ngOnDestroy(): void {
    this._saveFormSub.unsubscribe();
    this._saveValidFormSub.unsubscribe();
    this._loadLangsSub.unsubscribe();
    this._sliderSub.unsubscribe();
  }

  /**
   * Called whenever the user invokes an action on a row item.
   * @param evt The user action event
   */
  onFormAction(evt: AjfFormActionEvent): void {
    if (evt.action === 'save') {
      this._saveFormEvt.emit(evt);
    }
  }
}
