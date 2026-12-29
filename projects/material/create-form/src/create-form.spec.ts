import {provideHttpClientTesting} from '@angular/common/http/testing';
import {EventEmitter} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {UntypedFormControl, UntypedFormGroup} from '@angular/forms';
import {BrowserAnimationsModule} from '@angular/platform-browser/animations';
import {AjfFormRendererService} from '@ajf/core/forms';
import {AUTH_SERVICE_CONFIG, AuthService, AuthServiceConfig} from '@dino/core/auth';
import {DATA_SERVICE_CONFIG, DataModelManager, DataServiceConfig, Model} from '@dino/core/data';
import {
  DepsOrigin,
  FormSchema,
  FormSchemaDeps,
  FormSchemaManager,
  FormStatusManager,
} from '@dino/core/forms';
import {UserData, UserDataManager, UserGroupManager} from '@dino/core/users';
import {getRxStorageMemory} from 'rxdb/plugins/storage-memory';
import {RxDocument} from 'rxdb';
import {BehaviorSubject, Observable, of} from 'rxjs';

import {CreateForm, CreateFormModule} from './public_api';
import {UI_TOUR_SERVICE_CONFIG} from '@dino/material/ui-tour-service';
import {provideHttpClient, withInterceptorsFromDi, withXhr} from '@angular/common/http';
import {ActivatedRoute, provideRouter} from '@angular/router';

const authServiceConfig: AuthServiceConfig = {
  host: 'http://test-auth-backend',
  applicationId: 'applicationId',
  apiKey: 'apiKey',
  retryRefreshTime: 5000,
  retryAttemptsMax: 1,
  failedAuthRedirect: 'login',
};

const authServiceMock = {
  authenticated: of({auth: true, evt: 'init'}),
  authToken: of('test_auth_token'),
  getUserInfo: () => {
    return {};
  },
  resetEvt: of(false),
  logout: () => of(false),
  logoutEvt: new EventEmitter<void>(),
  _authConfig: new BehaviorSubject<AuthServiceConfig>(authServiceConfig),
  authConfig: authServiceConfig,
} as unknown as AuthService;

let testDbIdx = 0;

const dummyUserData: RxDocument<UserData> = {
  id: 'dino_user_id',
  email: 'user@dino.gnu',
  full_name: 'dino_user',
  user_group_ids: ['1', '2', '3'],
  created_at: '',
  updated_at: '',
} as RxDocument<UserData>;

const userDataManagerMock = {
  getActiveUserData: () => of(dummyUserData),
} as unknown as UserDataManager;

function dataServiceConfig(): DataServiceConfig {
  return {
    databaseCreateOptions: {
      name: `dino_datamanager_test_db_${testDbIdx++}`,
      storage: getRxStorageMemory(),
    },
    syncOptions: {
      collection: null,
      replicationIdentifier: 'test-replication',
      url: {http: 'host'},
    },
  };
}

/**
 * Minimal RxDocument fake: only the production code's `toJSON()` is needed.
 */
function fakeRxDocument<T>(json: T): RxDocument<T> {
  return {toJSON: () => json} as RxDocument<T>;
}

function formDataDoc(data: {[key: string]: any}): RxDocument<any> {
  return fakeRxDocument({id: 'form_data_doc', data});
}

interface RelationshipInitSetup {
  deps: FormSchemaDeps;
  changes: any[][];
  formGroup: UntypedFormGroup;
  runInit: () => Promise<void>;
}

describe('Create Form', () => {
  let fsm: FormSchemaManager;
  let fixtureCreateForm: ComponentFixture<CreateForm>;
  let createForm: CreateForm;
  let rendererService: AjfFormRendererService;
  let route: ActivatedRoute;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BrowserAnimationsModule, CreateFormModule],
      providers: [
        FormSchemaManager,
        FormStatusManager,
        {provide: UserDataManager, useValue: userDataManagerMock},
        {provide: AuthService, useValue: authServiceMock},
        {provide: DATA_SERVICE_CONFIG, useValue: dataServiceConfig()},
        {provide: AUTH_SERVICE_CONFIG, useValue: authServiceConfig},
        {provide: UI_TOUR_SERVICE_CONFIG, useValue: undefined},
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fsm = TestBed.inject(FormSchemaManager);
    rendererService = TestBed.inject(AjfFormRendererService);
    route = TestBed.inject(ActivatedRoute);
    fixtureCreateForm = TestBed.createComponent(CreateForm);
    createForm = fixtureCreateForm.componentInstance;
  });

  it('should create the component', async () => {
    createForm.dataModelManager = fsm as unknown as DataModelManager<Model>;
    fixtureCreateForm.detectChanges();

    expect(createForm).toBeTruthy();
    expect(fsm).toBeTruthy();
  });

  it('should call the save event and then the "getFilesInForm" method of uploadService with action "draft"', async () => {
    createForm.dataModelManager = fsm as unknown as DataModelManager<Model>;
    const saveDraftUploadSpy = vi.spyOn(createForm.uploadService, 'getFilesInForm');
    fixtureCreateForm.detectChanges();

    createForm.saveDraft();

    expect(saveDraftUploadSpy).toHaveBeenCalledTimes(1);
  });

  describe('real ngOnInit relationship initialization', () => {
    const schemaId = 'relationship_schema';
    let routeParams: BehaviorSubject<{[key: string]: any}>;
    let routeData: BehaviorSubject<{[key: string]: any}>;
    let formGroupSubject: BehaviorSubject<UntypedFormGroup | null>;
    let depsStream: Observable<RxDocument<FormSchemaDeps>>;
    let schema: any;

    beforeEach(() => {
      routeParams = new BehaviorSubject<{[key: string]: any}>({form_schema_id: schemaId});
      routeData = new BehaviorSubject<{[key: string]: any}>({isFormData: false});
      formGroupSubject = new BehaviorSubject<UntypedFormGroup | null>(null);
      // populateDocRefs() JSON-copies the schema and then restores references via
      // populate(). Supplying only an observable property would lose that stream.
      schema = {
        id: schemaId,
        name: 'relationship_schema',
        visibility: 1,
        schema: {nodes: []},
        created_at: '',
        updated_at: '',
        form_schema_deps_ref_id: 'relationship_deps',
        populate: (ref: string) => (ref === 'form_schema_deps_ref_id' ? depsStream : of(null)),
      };

      // ActivatedRoute is controlled per test; no rendering is needed.
      (route as any).params = routeParams.asObservable();
      (route as any).data = routeData.asObservable();

      // Keep the production services, replacing only their controlled streams.
      vi.spyOn(fsm, 'get').mockReturnValue(of(schema as RxDocument<FormSchema>));
      (rendererService as any).formGroup = formGroupSubject.asObservable();
      vi.spyOn(TestBed.inject(UserGroupManager), 'getActiveUserGroups').mockReturnValue(of([]));
    });

    afterEach(() => {
      createForm.ngOnDestroy();
      vi.restoreAllMocks();
    });

    function setupRelationshipInit(deps: FormSchemaDeps, changes: any[][]): RelationshipInitSetup {
      const fields = deps
        .deps_origin!.filter((origin: any) => 'form_schema_ref_id' in origin)
        .flatMap((origin: any) => origin.fields_to_update || []);
      const formGroup = new UntypedFormGroup(
        fields.reduce((controls, field) => {
          controls[field] = new UntypedFormControl('initial');
          return controls;
        }, {} as {[key: string]: UntypedFormControl}),
      );
      formGroupSubject.next(formGroup);
      // A completing stream mirrors the real one-shot dependency query and avoids
      // retaining RxJS subscribers in the object copied by relationship initialization.
      depsStream = of(fakeRxDocument(deps));

      const getExternalDataSpy = vi.spyOn(fsm, 'getExternalData').mockReturnValue({
        extFormDataRes: of(changes),
        metricOptSource: of(null),
      });

      createForm.dataModelManager = fsm as unknown as DataModelManager<Model>;
      createForm.ngOnInit();

      const runInit = async () => {
        // Let RxJS deliver the schema, deps and zip results before the trigger.
        await Promise.resolve();
        createForm.isFormInizialized.next(true);
        await Promise.resolve();
        await Promise.resolve();
      };

      expect(getExternalDataSpy).toBeDefined();
      return {deps, changes, formGroup, runInit};
    }

    it('handles a skipped last non-choice dependency without exception and patches its field to null', async () => {
      const deps = {
        id: 'deps',
        deps_origin: [
          {
            form_schema_ref_id: 'related_schema',
            fields_to_update: ['skipped_last_field'],
            is_choice: false,
            filter_by_metric: ['project'],
          },
        ],
      } as FormSchemaDeps;
      // FormSchemaManager supplies [] for the skipped single-form relationship.
      const setup = setupRelationshipInit(deps, [[]]);

      await expect(setup.runInit()).resolves.not.toThrow();

      expect(setup.formGroup.get('skipped_last_field')?.value).toBeNull();
      expect(setup.formGroup.value.skipped_last_field).toBeNull();
    });

    it('keeps positions for a skipped middle dependency and gives the later field its own document data', async () => {
      const deps = {
        id: 'deps',
        deps_origin: [
          {
            form_schema_ref_id: 'first_schema',
            fields_to_update: ['first_field'],
            is_choice: false,
          },
          {
            form_schema_ref_id: 'skipped_schema',
            fields_to_update: ['skipped_middle_field'],
            is_choice: false,
            filter_by_metric: ['project'],
          },
          {
            form_schema_ref_id: 'last_schema',
            fields_to_update: ['last_field'],
            is_choice: false,
          },
        ],
      } as FormSchemaDeps;
      const setup = setupRelationshipInit(deps, [
        [formDataDoc({first_field: 'first value'})],
        [],
        [formDataDoc({last_field: 'last value'})],
      ]);

      await setup.runInit();

      expect(setup.formGroup.get('first_field')?.value).toBe('first value');
      expect(setup.formGroup.get('skipped_middle_field')?.value).toBeNull();
      expect(setup.formGroup.get('last_field')?.value).toBe('last value');
      // A shifted positional read would put the skipped slot's data (or nothing)
      // in the later field; it must receive its own later document instead.
      expect(setup.formGroup.value.last_field).not.toBe('first value');
    });

    it.each([
      {label: 'no relationship slots', changes: []},
      {label: 'only the first relationship slot', changes: [[]]},
    ])(
      'defensively handles $label without exception',
      async ({changes}: {label: string; changes: any[][]}) => {
        const deps = {
          id: 'deps',
          deps_origin: [
            {
              form_schema_ref_id: 'first_schema',
              fields_to_update: ['missing_first_field'],
              is_choice: false,
            },
            {
              form_schema_ref_id: 'second_schema',
              fields_to_update: ['missing_second_field'],
              is_choice: false,
            },
          ],
        } as FormSchemaDeps;
        const setup = setupRelationshipInit(deps, changes);

        await expect(setup.runInit()).resolves.not.toThrow();

        expect(setup.formGroup.get('missing_first_field')?.value).toBeNull();
        expect(setup.formGroup.get('missing_second_field')?.value).toBeNull();
      },
    );
  });
});
