import {provideHttpClientTesting} from '@angular/common/http/testing';
import {EventEmitter} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {AUTH_SERVICE_CONFIG, AuthService, AuthServiceConfig} from '@dino/core/auth';
import {
  DATA_SERVICE_CONFIG,
  DataQueryOptions,
  DataServiceConfig,
  Metric,
  MetricsService,
} from '@dino/core/data';
import {getRxStorageMemory} from 'rxdb/plugins/storage-memory';
import {RxDocument} from 'rxdb';
import {BehaviorSubject, firstValueFrom, of as obsOf} from 'rxjs';

import {
  DepsOrigin,
  FormData,
  FormDataManager,
  FormSchema,
  FormSchemaDeps,
  FormSchemaManager,
  FormSchemaVisibility,
} from './public_api';
import {UserData, UserGroup} from '@dino/core/users';
import {FormInfo} from './form-info';
import {NodeVisibility} from '@dino/core/list';
import {provideHttpClient, withInterceptorsFromDi, withXhr} from '@angular/common/http';

// Custom Ajf functions used by the visibility tests below. Kept local to the spec
// so it does not depend on the e2e-app project.
function isUserInGroup(groupName: string, info: FormInfo | null): boolean {
  let allUserGroups: string[] = [];
  if (groupName && info && info.activeUserGroups) {
    allUserGroups = info.activeUserGroups.map(g => g.groupName);
  }
  return allUserGroups.includes(groupName);
}
function isUserInAtLeastOneGroup(groupNames: string[], info: FormInfo | null): boolean {
  let allUserGroups: string[] = [];
  if (groupNames && info && info.activeUserGroups) {
    allUserGroups = info.activeUserGroups.map(g => g.groupName);
  }
  return allUserGroups.some(ug => groupNames.includes(ug));
}
const ajfCustomFunctions: {[key: string]: (...args: any[]) => any} = {
  isUserInGroup,
  isUserInAtLeastOneGroup,
};

let testDbIdx = 0;

function dataServiceConfig(): DataServiceConfig {
  return {
    databaseCreateOptions: {
      name: `dino_data_test_db_${testDbIdx++}`,
      storage: getRxStorageMemory(),
    },
    syncOptions: {
      collection: null,
      replicationIdentifier: 'test-replication',
      url: {http: 'http://dinoServer/v1/graphql', ws: 'ws://dinoServer/v1/graphql'},
      webSocketImpl: WebSocket,
      authErrorMessage: 'Could not verify JWT: JWTExpired',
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
  authenticated: obsOf({auth: true, evt: 'init'}),
  authToken: obsOf('test_auth_token'),
  getUserInfo: () => {
    return {};
  },
  logout: () => obsOf(false),
  logoutEvt: new EventEmitter<void>(),
  resetEvt: obsOf(false),
  _authConfig: new BehaviorSubject<AuthServiceConfig>(authServiceConfig),
  authConfig: authServiceConfig,
} as unknown as AuthService;

const testAjfSchema = {
  'nodes': [
    {
      'id': 1,
      'name': '_1',
      'label': 'DUMMY FILTER GROUP',
      'nodes': [
        {
          'id': 101,
          'name': 'f_1_101',
          'size': 'normal',
          'label': 'Name',
          'parent': 1,
          'editable': true,
          'nodeType': 0,
          'fieldType': 0,
          'hasChoices': true,
          'parentNode': 0,
          'validation': {'notEmpty': true, 'conditions': []},
          'visibility': {'condition': 'true'},
          'defaultValue': null,
          'conditionalBranches': [{'condition': 'true'}],
        },
      ],
      'parent': 0,
      'nodeType': 3,
      'parentNode': 0,
      'visibility': {'condition': 'true'},
      'conditionalBranches': [{'condition': 'true'}],
    },
  ],
};

export const formSchema: FormSchema = {
  id: '1',
  name: 'test_schema',
  schema: testAjfSchema,
  created_at: '',
  updated_at: '',
  visibility: FormSchemaVisibility.Private,
};

describe('FormSchemaManager', () => {
  let fsm: FormSchemaManager;
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        FormSchemaManager,
        {provide: DATA_SERVICE_CONFIG, useValue: dataServiceConfig()},
        {provide: AUTH_SERVICE_CONFIG, useValue: authServiceConfig},
        {provide: AuthService, useValue: authServiceMock},
        {provide: Router, useValue: {}},
        provideHttpClient(withXhr(), withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    fsm = TestBed.inject(FormSchemaManager);
  });

  it('should generate the correct filters from an AjfFormSchema', () => {
    const filters = fsm.generateAdditionalFilters(formSchema);
    const filterGroup = filters[0];
    const additionalFilters = filterGroup.filterGroupAdditionalFilters!;

    expect(filters.length).toEqual(1);
    expect(filterGroup).not.toBeNull();
    expect(filterGroup.filterGroupName).toEqual('DUMMY FILTER GROUP');
    expect(additionalFilters).not.toBeNull();
    expect(additionalFilters.length).toEqual(1);
    expect(additionalFilters[0]).not.toBeNull();
    expect(additionalFilters[0].label).toEqual('Name');
    expect(additionalFilters[0].isAdditionalFilter).toBe(true);
  });

  it('should correctly evaluate Relevant Permissions', () => {
    const mockSchema = {
      'nodes': [
        {
          'id': 1,
          'name': '_1',
          'label': 'MOCK SCHEMA',
          'nodes': [
            {
              'id': 101,
              'name': 'first_field',
              'size': 'normal',
              'label': 'First Field',
              'parent': 1,
              'editable': true,
              'nodeType': 0,
              'fieldType': 0,
              'parentNode': 0,
              'validation': {'notEmpty': true, 'conditions': []},
              'visibility': {'condition': 'true'},
              'defaultValue': null,
              'conditionalBranches': [{'condition': 'true'}],
            },
            {
              'id': 102,
              'name': 'second_field',
              'size': 'normal',
              'label': 'Second Field',
              'parent': 101,
              'editable': true,
              'nodeType': 0,
              'fieldType': 0,
              'parentNode': 0,
              'validation': {'notEmpty': true, 'conditions': []},
              'visibility': {
                'condition': `(first_field != null) && (dino_permissions_begin||(isUserInGroup('MockGroup',dino_form_info)&&!isUserInGroup('MockNotGroup',dino_form_info))||dino_permissions_end)`,
              },
              'defaultValue': null,
              'conditionalBranches': [{'condition': 'true'}],
            },
            {
              'id': 103,
              'name': 'third_field',
              'size': 'normal',
              'label': 'Third Field',
              'parent': 102,
              'editable': true,
              'nodeType': 0,
              'fieldType': 0,
              'parentNode': 0,
              'validation': {'notEmpty': true, 'conditions': []},
              'visibility': {
                'condition': `(dino_permissions_begin||(isUserInGroup('NonExistentGroup',dino_form_info))||dino_permissions_end)`,
              },
              'defaultValue': null,
              'conditionalBranches': [{'condition': 'true'}],
            },
          ],
          'parent': 0,
          'nodeType': 3,
          'parentNode': 0,
          'visibility': {'condition': 'true'},
          'conditionalBranches': [{'condition': 'true'}],
        },
      ],
    };

    const mockGroup: UserGroup = {
      groupName: 'MockGroup',
      user_role_ref_id: '1',
      area_ref_id: [],
      case_ref_id: [],
      location_ref_id: [],
      organization_ref_id: [],
      project_ref_id: [],
      form_status_ref_id: [],
      groupFormSchemaIds: [],
      groupReportSchemaIds: [],
      id: 'mockid',
      created_at: '',
      updated_at: '',
    };

    const mockUser: UserData = {
      id: 'id',
      email: 'test@dino.io',
      full_name: 'Test User',
      user_group_ids: [],
      user_auth_ref_id: '',
      created_at: '',
      updated_at: '',
    };

    const mockFormInfo: FormInfo = {
      status: null,
      allStatuses: [],
      user: null,
      userGroups: null,
      activeUser: mockUser,
      activeUserGroups: [mockGroup],
      createdAt: null,
    };

    const nodesVisibility = fsm.getPermissionsRelevant(mockSchema.nodes, mockFormInfo, {
      isUserInGroup: ajfCustomFunctions['isUserInGroup'],
      isUserInAtLeastOneGroup: ajfCustomFunctions['isUserInAtLeastOneGroup'],
    });

    const expectedNodeVisibility: NodeVisibility[] = [
      {name: '_1', type: 'slide', visible: true},
      {name: 'first_field', type: 'field', visible: true},
      {name: 'second_field', type: 'field', visible: true},
      {name: 'third_field', type: 'field', visible: false},
    ];

    expect(nodesVisibility).not.toBeNull();
    expect(nodesVisibility).toEqual(expectedNodeVisibility);
  });

  describe('getExternalFormData', () => {
    let metricsService: MetricsService;
    let fdm: FormDataManager;
    let querySpy: ReturnType<typeof vi.spyOn>;

    const activeMetrics = (metricNames: string[]): void => {
      metricsService.activeMetrics.next(
        metricNames.map(metricName => ({
          label: metricName,
          icon: 'icon',
          metricName,
        })),
      );
    };

    const metricDoc = (id: string): Metric =>
      ({id, name: id, created_at: '', updated_at: ''} as Metric);

    const formDataDoc = (id: string, schemaRefId: string): RxDocument<FormData> =>
      ({
        id,
        form_schema_ref_id: schemaRefId,
        created_at: '',
        updated_at: '',
        data: {},
      } as unknown as RxDocument<FormData>);

    const depsOrigin = (deps: Partial<DepsOrigin>): DepsOrigin =>
      ({
        form_schema_ref_id: 'schema_ref',
        fields_to_update: ['field'],
        ...deps,
      } as DepsOrigin);

    const formSchemaDeps = (depsOriginList: DepsOrigin[]): FormSchemaDeps =>
      ({deps_origin: depsOriginList} as FormSchemaDeps);

    const queryOptionsAt = (callIdx: number): DataQueryOptions =>
      querySpy.mock.calls[callIdx][0] as DataQueryOptions;

    const executedSchemaRefs = (): unknown[] => {
      const calls = querySpy.mock.calls as [DataQueryOptions][];
      return calls.map(call => call[0].selector['form_schema_ref_id']);
    };

    beforeEach(() => {
      metricsService = TestBed.inject(MetricsService);
      fdm = TestBed.inject(FormDataManager);
      querySpy = vi.spyOn(fdm, 'query');
    });

    it('single form: unfiltered dependencies all execute, non-choice queries use limit=1', async () => {
      activeMetrics([]);
      const docA = formDataDoc('doc-a', 'schema_a');
      const docB = formDataDoc('doc-b', 'schema_b');
      querySpy.mockImplementation((options: DataQueryOptions) => {
        const schemaRefId = (options.selector['form_schema_ref_id'] as {$eq: string}).$eq;
        return obsOf(schemaRefId === 'schema_a' ? [docA] : [docB]);
      });

      const deps = formSchemaDeps([
        depsOrigin({form_schema_ref_id: 'schema_a', is_choice: true}),
        depsOrigin({form_schema_ref_id: 'schema_b'}),
      ]);

      const result = await firstValueFrom(fsm.getExternalFormData(deps, false, null));

      expect(result).toHaveLength(2);
      expect(result![0]).toEqual([docA]);
      expect(result![1]).toEqual([docB]);
      expect(querySpy).toHaveBeenCalledTimes(2);

      const choiceOptions = queryOptionsAt(0);
      const nonChoiceOptions = queryOptionsAt(1);
      expect(choiceOptions.limit).toBeUndefined();
      expect(choiceOptions.selector).toEqual({
        form_schema_ref_id: {$eq: 'schema_a'},
        is_deleted: {$ne: true},
      });
      expect(nonChoiceOptions.limit).toBe(1);
      expect(nonChoiceOptions.selector).toEqual({
        form_schema_ref_id: {$eq: 'schema_b'},
        is_deleted: {$ne: true},
      });
    });

    it('single form: unselected metric-filtered dependency last keeps its slot as []', async () => {
      activeMetrics(['project']);
      const docA = formDataDoc('doc-a', 'schema_a');
      querySpy.mockReturnValue(obsOf([docA]));

      const deps = formSchemaDeps([
        depsOrigin({form_schema_ref_id: 'schema_a', is_choice: true}),
        depsOrigin({
          form_schema_ref_id: 'schema_b',
          filter_by_metric: ['project'],
        }),
      ]);
      // metricSel does not contain the 'project' metric: the query is skipped.
      const metricSel = {};

      const result = await firstValueFrom(fsm.getExternalFormData(deps, false, metricSel));

      expect(result).toHaveLength(2);
      expect(result![0]).toEqual([docA]);
      expect(result![1]).toEqual([]);
      expect(querySpy).toHaveBeenCalledTimes(1);
      expect(queryOptionsAt(0).selector['form_schema_ref_id']).toEqual({
        $eq: 'schema_a',
      });
    });

    it('single form: unselected metric-filtered dependency in the middle preserves later slots', async () => {
      activeMetrics(['project']);
      const docA = formDataDoc('doc-a', 'schema_a');
      const docC = formDataDoc('doc-c', 'schema_c');
      querySpy.mockImplementation((options: DataQueryOptions) => {
        const schemaRefId = (options.selector['form_schema_ref_id'] as {$eq: string}).$eq;
        return obsOf(schemaRefId === 'schema_a' ? [docA] : [docC]);
      });

      const deps = formSchemaDeps([
        depsOrigin({form_schema_ref_id: 'schema_a', is_choice: true}),
        depsOrigin({
          form_schema_ref_id: 'schema_b',
          filter_by_metric: ['project'],
        }),
        depsOrigin({form_schema_ref_id: 'schema_c'}),
      ]);
      // metricSel does not contain the 'project' metric: the middle query is skipped.
      const metricSel = {};

      const result = await firstValueFrom(fsm.getExternalFormData(deps, false, metricSel));

      expect(result).toHaveLength(3);
      expect(result![0]).toEqual([docA]);
      expect(result![1]).toEqual([]);
      expect(result![2]).toEqual([docC]);
      expect(querySpy).toHaveBeenCalledTimes(2);
      expect(executedSchemaRefs()).toEqual([{$eq: 'schema_a'}, {$eq: 'schema_c'}]);
    });

    it('single form: active metric with no matching selection skips the query with a placeholder', async () => {
      activeMetrics(['project']);
      const docA = formDataDoc('doc-a', 'schema_a');
      querySpy.mockReturnValue(obsOf([docA]));

      const deps = formSchemaDeps([
        depsOrigin({form_schema_ref_id: 'schema_a', is_choice: true}),
        depsOrigin({
          form_schema_ref_id: 'schema_b',
          filter_by_metric: ['project'],
        }),
      ]);
      // metricSel is null: the active metric cannot be resolved to a selected doc.

      const result = await firstValueFrom(fsm.getExternalFormData(deps, false, null));

      expect(result).toHaveLength(2);
      expect(result![0]).toEqual([docA]);
      expect(result![1]).toEqual([]);
      expect(querySpy).toHaveBeenCalledTimes(1);
    });

    it('single form: inactive metric dependency is skipped with a placeholder and no query', async () => {
      activeMetrics([]);
      const docA = formDataDoc('doc-a', 'schema_a');
      querySpy.mockReturnValue(obsOf([docA]));

      const deps = formSchemaDeps([
        depsOrigin({form_schema_ref_id: 'schema_a', is_choice: true}),
        depsOrigin({
          form_schema_ref_id: 'schema_b',
          filter_by_metric: ['project'],
        }),
      ]);
      // Even with a metricSel entry, an inactive metric cannot be used as a filter.
      const metricSel = {project: metricDoc('project-1')};

      const result = await firstValueFrom(fsm.getExternalFormData(deps, false, metricSel));

      expect(result).toHaveLength(2);
      expect(result![0]).toEqual([docA]);
      expect(result![1]).toEqual([]);
      expect(querySpy).toHaveBeenCalledTimes(1);
      expect(queryOptionsAt(0).selector['project_ref_id']).toBeUndefined();
    });

    it('single form: selected active metric adds the metric ref to the selector', async () => {
      activeMetrics(['project']);
      const docA = formDataDoc('doc-a', 'schema_a');
      querySpy.mockReturnValue(obsOf([docA]));

      const deps = formSchemaDeps([
        depsOrigin({
          form_schema_ref_id: 'schema_a',
          is_choice: true,
          filter_by_metric: ['project'],
        }),
      ]);
      const metricSel = {project: metricDoc('project-1')};

      const result = await firstValueFrom(fsm.getExternalFormData(deps, false, metricSel));

      expect(result).toEqual([[docA]]);
      expect(querySpy).toHaveBeenCalledTimes(1);
      const options = queryOptionsAt(0);
      expect(options.selector['project_ref_id']).toEqual({$eq: 'project-1'});
      // Choice relationships do not get a limit.
      expect(options.limit).toBeUndefined();
    });

    it('list mode: non-choice queries are omitted without placeholders, choices execute', async () => {
      activeMetrics(['project']);
      const docA = formDataDoc('doc-a', 'schema_a');
      const docB = formDataDoc('doc-b', 'schema_b');
      const docC = formDataDoc('doc-c', 'schema_c');
      querySpy.mockImplementation((options: DataQueryOptions) => {
        const schemaRefId = (options.selector['form_schema_ref_id'] as {$eq: string}).$eq;
        if (schemaRefId === 'schema_a') return obsOf([docA]);
        if (schemaRefId === 'schema_b') return obsOf([docB]);
        return obsOf([docC]);
      });

      const deps = formSchemaDeps([
        depsOrigin({form_schema_ref_id: 'schema_a', is_choice: true}),
        depsOrigin({
          form_schema_ref_id: 'schema_b',
          is_choice: true,
          filter_by_metric: ['project'],
        }),
        depsOrigin({form_schema_ref_id: 'schema_c', is_choice: true}),
        depsOrigin({form_schema_ref_id: 'schema_d'}),
      ]);
      const metricSel = {project: metricDoc('project-1')};

      const result = await firstValueFrom(fsm.getExternalFormData(deps, true, metricSel));

      // In list mode, only choices execute (metric filters are ignored).
      // The non-choice schema_d is skipped without a placeholder.
      // All three choices (schema_a, schema_b, schema_c) execute.
      expect(result).toHaveLength(3);
      expect(result![0]).toEqual([docA]);
      expect(result![1]).toEqual([docB]);
      expect(result![2]).toEqual([docC]);
      expect(querySpy).toHaveBeenCalledTimes(3);
      expect(executedSchemaRefs()).toEqual([
        {$eq: 'schema_a'},
        {$eq: 'schema_b'},
        {$eq: 'schema_c'},
      ]);
      // List mode never applies limit=1.
      const calls = querySpy.mock.calls as [DataQueryOptions][];
      calls.forEach(call => {
        expect(call[0].limit).toBeUndefined();
      });
    });

    it('list mode: metric-filtered choice queries execute normally (filters not applied in list mode)', async () => {
      activeMetrics(['project']);
      const docA = formDataDoc('doc-a', 'schema_a');
      querySpy.mockReturnValue(obsOf([docA]));

      const deps = formSchemaDeps([
        depsOrigin({
          form_schema_ref_id: 'schema_a',
          is_choice: true,
          filter_by_metric: ['project'],
        }),
      ]);
      const metricSel = {project: metricDoc('project-1')};

      const result = await firstValueFrom(fsm.getExternalFormData(deps, true, metricSel));

      expect(result).toEqual([[docA]]);
      expect(querySpy).toHaveBeenCalledTimes(1);
      const options = queryOptionsAt(0);
      // In list mode, metric filters are NOT applied to the selector.
      expect(options.selector['project_ref_id']).toBeUndefined();
      expect(options.selector['form_schema_ref_id']).toEqual({$eq: 'schema_a'});
      expect(options.limit).toBeUndefined();
    });
  });
});
