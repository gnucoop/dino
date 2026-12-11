import {EventEmitter} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {UntypedFormGroup} from '@angular/forms';
import {MatDialogModule} from '@angular/material/dialog';
import {BrowserAnimationsModule} from '@angular/platform-browser/animations';
import {RouterTestingModule} from '@angular/router/testing';
import {TranslocoService} from '@ajf/core/transloco';
import {AuthService, AuthServiceConfig} from '@dino/core/auth';
import {DATA_SERVICE_CONFIG, DataServiceConfig} from '@dino/core/data';
import {LangManager} from '@dino/core/langs';
import {ReportSchemaManager} from '@dino/core/reports';
import {TRANSLATIONS_CONFIG} from '@dino/core/translations';
import {getRxStorageMemory} from 'rxdb/plugins/storage-memory';
import {BehaviorSubject, of} from 'rxjs';

import {EditReportSchema, EditReportSchemaModule} from './public_api';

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

describe('Edit ReportSchema', () => {
  let fixtureEditReportSchema: ComponentFixture<EditReportSchema>;
  let editReportSchema: EditReportSchema;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        BrowserAnimationsModule,
        EditReportSchemaModule,
        RouterTestingModule,
        MatDialogModule,
      ],
      providers: [
        ReportSchemaManager,
        {provide: AuthService, useValue: authServiceMock},
        {provide: DATA_SERVICE_CONFIG, useValue: dataServiceConfig()},
        {provide: TRANSLATIONS_CONFIG, useValue: {defaultLanguage: 'eng'}},
      ],
    }).compileComponents();

    fixtureEditReportSchema = TestBed.createComponent(EditReportSchema);
    editReportSchema = fixtureEditReportSchema.componentInstance;
  });

  it('should create the component', async () => {
    await fixtureEditReportSchema.whenStable();
    fixtureEditReportSchema.detectChanges();

    expect(editReportSchema).toBeTruthy();
  });

  describe('groups', () => {
    let fgroup: UntypedFormGroup;

    beforeEach(async () => {
      await fixtureEditReportSchema.whenStable();
      fixtureEditReportSchema.detectChanges();
      editReportSchema.formGroup.subscribe(fg => (fgroup = fg));
    });

    it('should store the assigned groups trimmed and without the empty ones', () => {
      editReportSchema.addGroup(fgroup, {
        kind: 'existing',
        group: {name: ' Finance ', description: ' Budget ', color: '#4fd1d9'},
      });
      editReportSchema.addGroup(fgroup, {kind: 'existing', group: {name: 'M&E', description: ''}});
      editReportSchema.addGroup(fgroup, {kind: 'existing', group: {name: '  '}});

      expect((editReportSchema as any)._groupsValue(fgroup)).toEqual([
        {name: 'Finance', description: 'Budget', color: '#4fd1d9'},
        {name: 'M&E', color: '#a3abb5'},
      ]);
    });

    it('should give a new group a color', () => {
      editReportSchema.addGroup(fgroup, {kind: 'create', name: 'Finance'});
      const group = editReportSchema.groupsArray(fgroup).at(0).value;
      expect(group.name).toBe('Finance');
      expect(editReportSchema.groupColors).toContain(group.color);
    });

    it('should reject two groups with the same name', () => {
      editReportSchema.addGroup(fgroup, {kind: 'existing', group: {name: 'Finance'}});
      expect(editReportSchema.groupsArray(fgroup).valid).toBe(true);

      editReportSchema.addGroup(fgroup, {kind: 'create', name: 'finance '});
      expect(editReportSchema.groupsArray(fgroup).hasError('duplicateGroup')).toBe(true);
      expect(fgroup.valid).toBe(false);

      editReportSchema.removeGroup(fgroup, 1);
      expect(editReportSchema.groupsArray(fgroup).valid).toBe(true);
    });
  });

  describe('translations', () => {
    let lm: LangManager;

    beforeEach(() => {
      lm = TestBed.inject(LangManager);
      const stored = {id: 'ita-id', name: 'ITA', schema: {'Year': 'Anno', 'Region': 'Zona'}};
      vi.spyOn(lm, 'list').mockReturnValue(of([{toJSON: () => stored}]) as any);
      vi.spyOn(lm, 'create').mockImplementation((lang: any) => of(lang));
      vi.spyOn(lm, 'patch').mockImplementation((lang: any) => of({...stored, ...lang}));
    });

    it('stores the translations of an imported xls report', () => {
      const setTranslation = vi.spyOn(TestBed.inject(TranslocoService), 'setTranslation');
      (editReportSchema as any)._importedReportSchema.next({
        translations: {ITA: {'Region': 'Regione'}, FRA: {'Region': 'Région'}},
      });

      (editReportSchema as any)._saveImportedTranslations();

      expect(lm.patch).toHaveBeenCalledWith({
        id: 'ita-id',
        schema: {'Year': 'Anno', 'Region': 'Regione'},
      });
      expect(lm.create).toHaveBeenCalledWith({name: 'FRA', schema: {'Region': 'Région'}});
      expect(setTranslation).toHaveBeenCalledWith({'Region': 'Région'}, 'FRA');
      expect(setTranslation).toHaveBeenCalledWith({'Year': 'Anno', 'Region': 'Regione'}, 'ITA');
    });

    it('stores nothing for a report with no translations', () => {
      (editReportSchema as any)._importedReportSchema.next({});

      (editReportSchema as any)._saveImportedTranslations();

      expect(lm.list).not.toHaveBeenCalled();
    });
  });
});
