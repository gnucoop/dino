import {provideHttpClientTesting} from '@angular/common/http/testing';
import {EventEmitter} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {UntypedFormControl, UntypedFormGroup} from '@angular/forms';
import {AUTH_SERVICE_CONFIG, AuthService, AuthServiceConfig} from '@dino/core/auth';
import {DATA_SERVICE_CONFIG, DataModelManager, DataServiceConfig, Model} from '@dino/core/data';
import {FormSchemaManager, FormStatusManager} from '@dino/core/forms';
import {UserDataManager, UserGroupManager} from '@dino/core/users';
import {getRxStorageMemory} from 'rxdb/plugins/storage-memory';
import {BehaviorSubject, of} from 'rxjs';
import {BrowserAnimationsModule} from '@angular/platform-browser/animations';

import {EditForm, EditFormModule} from './public_api';
import {provideHttpClient, withInterceptorsFromDi, withXhr} from '@angular/common/http';
import {ActivatedRoute, provideRouter} from '@angular/router';
import {AjfFormRendererService} from '@ajf/core/forms';

let testDbIdx = 0;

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

describe('Edit Form', () => {
  let fsm: FormSchemaManager;
  let fixtureEditForm: ComponentFixture<EditForm>;
  let editForm: EditForm;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [BrowserAnimationsModule, EditFormModule],
      providers: [
        FormSchemaManager,
        {provide: AuthService, useValue: authServiceMock},
        {provide: DATA_SERVICE_CONFIG, useValue: dataServiceConfig()},
        {provide: AUTH_SERVICE_CONFIG, useValue: authServiceConfig},
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fsm = TestBed.inject(FormSchemaManager);
    fixtureEditForm = TestBed.createComponent(EditForm);
    editForm = fixtureEditForm.componentInstance;
  });

  it('should create the component', async () => {
    editForm.dataModelManager = fsm as unknown as DataModelManager<Model>;
    fixtureEditForm.detectChanges();

    expect(editForm).toBeTruthy();
    expect(fsm).toBeTruthy();
  });
});

describe('Edit Form - relationship initialization regression', () => {
  let editForm: EditForm;
  let fsm: FormSchemaManager;
  let formGroup: UntypedFormGroup;

  function fakeDoc(json: any) {
    return {toJSON: () => json} as any;
  }

  async function setupAndInit(
    depsOrigin: any[],
    changes: any[][],
    controlNames: string[],
  ): Promise<void> {
    formGroup = new UntypedFormGroup(
      controlNames.reduce((acc: {[key: string]: UntypedFormControl}, name) => {
        acc[name] = new UntypedFormControl(`initial_${name}`);
        return acc;
      }, {}),
    );

    const routeMock = {
      params: new BehaviorSubject({form_id: 'test_form_data_id'}),
      data: new BehaviorSubject({isView: false, isDetails: false}),
    };

    const formDataDoc = fakeDoc({
      id: 'test_form_data_id',
      data: {
        data: {},
        form_schema_ref_id: 'test_schema_id',
      },
      user_data_ref_id: 'test_user_id',
      form_status_ref_id: null,
      created_at: '2024-01-01',
    });

    const dmmMock = {
      get: vi.fn().mockReturnValue(of(formDataDoc)),
    } as unknown as DataModelManager<Model>;

    const depsDoc = fakeDoc({deps_origin: depsOrigin});

    const schemaData = {
      id: 'test_schema_id',
      name: 'Test Schema',
      label: 'Test Schema',
      form_schema_deps_ref_id: 'test_deps_id',
      schema: {nodes: [], choicesOrigins: []},
      created_at: '2024-01-01',
      updated_at: '2024-01-01',
    };

    const schemaDoc = {
      ...schemaData,
      populate: (prop: string) => {
        if (prop === 'form_schema_deps_ref_id') {
          return of(depsDoc);
        }
        return of(null);
      },
      toJSON: () => schemaData,
    };

    const rendererServiceMock = {
      formGroup: of(formGroup),
    } as unknown as AjfFormRendererService;

    const fstMock = {
      formStatusesOfSchema: vi.fn().mockReturnValue(of(null)),
    } as unknown as FormStatusManager;

    const udmMock = {
      get: vi.fn().mockReturnValue(of(null)),
      getActiveUserData: vi.fn().mockReturnValue(of(null)),
    } as unknown as UserDataManager;

    const ugmMock = {
      query: vi.fn().mockReturnValue(of([])),
      getActiveUserGroups: vi.fn().mockReturnValue(of([])),
    } as unknown as UserGroupManager;

    TestBed.configureTestingModule({
      imports: [BrowserAnimationsModule, EditFormModule],
      providers: [
        FormSchemaManager,
        {provide: AuthService, useValue: authServiceMock},
        {provide: DATA_SERVICE_CONFIG, useValue: dataServiceConfig()},
        {provide: AUTH_SERVICE_CONFIG, useValue: authServiceConfig},
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
        {provide: ActivatedRoute, useValue: routeMock},
        {provide: AjfFormRendererService, useValue: rendererServiceMock},
        {provide: FormStatusManager, useValue: fstMock},
        {provide: UserDataManager, useValue: udmMock},
        {provide: UserGroupManager, useValue: ugmMock},
      ],
    }).compileComponents();

    // Override the template to avoid rendering child components.
    TestBed.overrideComponent(EditForm, {
      set: {template: ''},
    });

    // Prevent Angular from auto-invoking ngAfterViewInit (which needs a fully
    // configured renderer service). We drive only ngOnInit manually below.
    vi.spyOn(EditForm.prototype, 'ngAfterViewInit').mockImplementation(() => {});

    fsm = TestBed.inject(FormSchemaManager);
    const fixture = TestBed.createComponent(EditForm);
    editForm = fixture.componentInstance;
    editForm.dataModelManager = dmmMock;

    vi.spyOn(fsm, 'get').mockReturnValue(of(schemaDoc) as any);
    vi.spyOn(fsm, 'getExternalData').mockReturnValue({
      extFormDataRes: of(changes),
      metricOptSource: of(null),
    } as any);

    // Drive the REAL ngOnInit subscription (no detectChanges / rendering)
    editForm.ngOnInit();

    // Trigger relationship initialization
    editForm.metricChanges.next(null);
    editForm.isFormInizialized.next(true);

    // Flush any pending RxJS work
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  it('should handle skipped-last non-choice dependency without exception and patch it to null', async () => {
    const doc1 = fakeDoc({data: {field1: 'value1'}});

    await setupAndInit(
      [
        {form_schema_ref_id: 'rel_1', fields_to_update: ['field1'], is_choice: false},
        {form_schema_ref_id: 'rel_2', fields_to_update: ['field2'], is_choice: false},
      ],
      [[doc1], []],
      ['field1', 'field2'],
    );

    expect(formGroup.get('field1')?.value).toBe('value1');
    expect(formGroup.get('field2')?.value).toBeNull();
  });

  it('should not shift data when a middle non-choice dependency is skipped', async () => {
    const doc1 = fakeDoc({data: {field1: 'value1'}});
    const doc3 = fakeDoc({data: {field3: 'value3'}});

    await setupAndInit(
      [
        {form_schema_ref_id: 'rel_1', fields_to_update: ['field1'], is_choice: false},
        {form_schema_ref_id: 'rel_2', fields_to_update: ['field2'], is_choice: false},
        {form_schema_ref_id: 'rel_3', fields_to_update: ['field3'], is_choice: false},
      ],
      [[doc1], [], [doc3]],
      ['field1', 'field2', 'field3'],
    );

    expect(formGroup.get('field1')?.value).toBe('value1');
    expect(formGroup.get('field2')?.value).toBeNull();
    expect(formGroup.get('field3')?.value).toBe('value3');
  });

  it('should handle a deliberately short changes array via the nullish defensive guard', async () => {
    const doc1 = fakeDoc({data: {field1: 'value1'}});

    await setupAndInit(
      [
        {form_schema_ref_id: 'rel_1', fields_to_update: ['field1'], is_choice: false},
        {form_schema_ref_id: 'rel_2', fields_to_update: ['field2'], is_choice: false},
      ],
      [[doc1]],
      ['field1', 'field2'],
    );

    expect(formGroup.get('field1')?.value).toBe('value1');
    expect(formGroup.get('field2')?.value).toBeNull();
  });
});
