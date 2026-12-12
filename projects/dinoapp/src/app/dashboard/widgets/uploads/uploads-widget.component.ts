import {ChangeDetectionStrategy, Component} from '@angular/core';
import {NetworkStatusService} from '@dino/core/auth';
import {FileUploadService, StorageUploadResponse} from '@dino/core/file-upload';
import {FormDataManager, FormSchema, FormSchemaManager} from '@dino/core/forms';
import {BehaviorSubject, combineLatest, from, Observable, of as obsOf, zip} from 'rxjs';
import {catchError, concatMap, map, reduce, switchMap, take} from 'rxjs/operators';

import {FormDataSummaryService, summaryOf} from '../../services/form-data-summary.service';
import {mergeUploads} from './uploads-view';

/**
 * How many records the block lists.
 */
export const UPLOADS_LISTED = 5;

interface UploadRow {
  id: string;
  schemaId: string;
  formLabel: string;
}

interface UploadsModel {
  count: number;
  rows: UploadRow[];
  /** The records "Upload now" goes through. */
  ids: string[];
}

/**
 * The outcome of the last "Upload now".
 */
interface UploadOutcome {
  done: number;
  failed: number;
}

/**
 * "Waiting for attachments": the user's records whose photos or files are still
 * kept inside the record on this device, not uploaded to the storage yet.
 *
 * "Upload now" sends them as the list's own upload action does. Nothing is lost
 * on a failure: a file leaves the record only once the storage has it.
 */
@Component({
  selector: 'dinoapp-uploads-widget',
  templateUrl: './uploads-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class UploadsWidgetComponent {
  /**
   * The records; null when none is waiting, undefined while loading.
   */
  readonly model: Observable<UploadsModel | null | undefined>;

  readonly online: Observable<boolean>;

  readonly uploading = new BehaviorSubject<boolean>(false);

  readonly outcome = new BehaviorSubject<UploadOutcome | null>(null);

  constructor(
    private _fdm: FormDataManager,
    private _fus: FileUploadService,
    fsm: FormSchemaManager,
    summary: FormDataSummaryService,
    network: NetworkStatusService,
  ) {
    this.online = network.isOnline$;
    const schemas: Observable<Map<string, FormSchema>> = fsm.list().pipe(
      take(1),
      map(list => new Map(list.map(s => [s.id, s]))),
      catchError(() => obsOf(new Map<string, FormSchema>())),
    );
    this.model = combineLatest([summaryOf(summary.state), schemas]).pipe(
      map(([s, byId]) => {
        if (s.pendingUploadCount === 0) {
          return null;
        }
        return {
          count: s.pendingUploadCount,
          ids: s.pendingUploads.map(r => r.id),
          rows: s.pendingUploads.slice(0, UPLOADS_LISTED).map(r => {
            const schema = byId.get(r.form);
            return {id: r.id, schemaId: r.form, formLabel: schema?.label ?? schema?.name ?? ''};
          }),
        };
      }),
    );
  }

  /**
   * Uploads the files of the records, one record at a time.
   * @param ids The records
   */
  uploadAll(ids: string[]): void {
    if (this.uploading.value || ids.length === 0) {
      return;
    }
    this.uploading.next(true);
    this.outcome.next(null);
    from(ids)
      .pipe(
        concatMap(id => this._uploadRecord(id)),
        reduce((acc, ok) => ({done: acc.done + (ok ? 1 : 0), failed: acc.failed + (ok ? 0 : 1)}), {
          done: 0,
          failed: 0,
        } as UploadOutcome),
      )
      .subscribe(outcome => {
        this.uploading.next(false);
        this.outcome.next(outcome);
      });
  }

  /**
   * Uploads one record's files. True when none is left to upload.
   */
  private _uploadRecord(id: string): Observable<boolean> {
    return this._fdm.get(id).pipe(
      take(1),
      switchMap(doc => {
        const data = doc?.data as {[key: string]: any} | undefined;
        if (doc == null || data == null) {
          return obsOf(false);
        }
        const {filesToUpload, fileFieldKeys} = this._fus.getFilesInForm(data);
        const uploads: Observable<(StorageUploadResponse | null)[]> =
          filesToUpload.length === 0 ? obsOf([]) : zip(this._fus.uploadFiles(filesToUpload));
        return uploads.pipe(
          take(1),
          // Read again: the record may have been edited while its files were uploading.
          switchMap(results =>
            this._fdm.get(id).pipe(
              take(1),
              switchMap(fresh => {
                const current = fresh?.data as {[key: string]: any} | undefined;
                if (fresh == null || current == null) {
                  return obsOf(false);
                }
                const merged = mergeUploads(
                  current,
                  results,
                  fileFieldKeys,
                  (value, result, key) => this._fus.replaceUploadedFile(value, result, key),
                  value => this._fus.getFilesInForm(value).filesToUpload.length > 0,
                );
                return this._fdm
                  .patch({id, data: merged.data} as any)
                  .pipe(map(res => res != null && merged.complete));
              }),
            ),
          ),
        );
      }),
      catchError(() => obsOf(false)),
    );
  }
}
