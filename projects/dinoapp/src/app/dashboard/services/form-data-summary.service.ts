import {Injectable} from '@angular/core';
import {DataService} from '@dino/core/data';
import {FormDataManager} from '@dino/core/forms';
import {firstValueFrom, merge, Observable, of as obsOf} from 'rxjs';
import {debounceTime, distinctUntilChanged, shareReplay, switchMap} from 'rxjs/operators';

import {DashboardContextService} from './dashboard-context.service';
import {
  FormDataSummary,
  readSummaryCache,
  scanDelay,
  summarize,
  SummarizedRecord,
  summaryIsCurrent,
  writeSummaryCache,
} from './form-data-summary';

const FORM_DATA = 'form_data';

export interface FormDataSummaryState {
  /** The figures; null until the first read ends, when none was saved before. */
  summary: FormDataSummary | null;
  /** True while the records are read again: the figures shown may be stale. */
  updating: boolean;
}

/**
 * The figures of the home dashboard's widgets about the records on this device,
 * read once for all of them.
 *
 * Counting records on this storage means loading each one, and every widget used
 * to do it on its own, after every sync cycle. Here a single read serves them all.
 * It runs only when a record was written since the last one (a check that costs
 * one index lookup), at most once a minute, and while no replication is running.
 * The last figures are saved on the device, so a visit shows them at once and
 * reads again in the background.
 *
 * Provided by the home dashboard component, so it lives as long as the page.
 */
@Injectable()
export class FormDataSummaryService {
  readonly state: Observable<FormDataSummaryState>;

  constructor(
    private _ctx: DashboardContextService,
    private _dataService: DataService,
    fdm: FormDataManager,
  ) {
    const triggers = merge(fdm.collectionChanged, _dataService.replicationCycleComplete).pipe(
      debounceTime(2000),
    );
    this.state = this._ctx.activeUser.pipe(
      distinctUntilChanged((a, b) => a?.id === b?.id),
      switchMap(user => this._follow(user?.id ?? null, triggers)),
      shareReplay({bufferSize: 1, refCount: true}),
    );
  }

  private _follow(userDataId: string | null, triggers: Observable<unknown>) {
    return new Observable<FormDataSummaryState>(subscriber => {
      const instanceName = this._ctx.instanceName;
      let state: FormDataSummaryState = {
        summary: readSummaryCache(instanceName, userDataId),
        updating: false,
      };
      let busy = false;
      let again = false;
      let closed = false;
      let lastScanAt: number | null = null;
      let wait: ReturnType<typeof setTimeout> | undefined;
      const emit = (next: FormDataSummaryState) => {
        state = next;
        subscriber.next(state);
      };

      const refresh = async (): Promise<void> => {
        if (busy) {
          again = true;
          return;
        }
        busy = true;
        try {
          await firstValueFrom(this._ctx.idle);
          const current = state.summary;
          const changed =
            current == null
              ? true
              : (
                  await firstValueFrom(
                    this._dataService.changedSince(FORM_DATA, current.checkpoint, 1),
                  )
                ).documents.length > 0;
          if (closed || summaryIsCurrent(current, new Date(), changed)) {
            return;
          }
          const delay = scanDelay(lastScanAt, Date.now());
          if (delay > 0) {
            await new Promise<void>(resolve => (wait = setTimeout(resolve, delay)));
            // Waiting may have outlived a sync: wait for the next quiet moment.
            await firstValueFrom(this._ctx.idle);
          }
          if (closed) {
            return;
          }
          emit({...state, updating: true});
          const {documents, checkpoint} = await firstValueFrom(
            this._dataService.changedSince<any>(FORM_DATA, null, Number.MAX_SAFE_INTEGER),
          );
          lastScanAt = Date.now();
          const summary = summarize(
            documents as unknown as SummarizedRecord[],
            userDataId,
            new Date(),
            checkpoint,
          );
          writeSummaryCache(instanceName, userDataId, summary);
          if (!closed) {
            emit({summary, updating: false});
          }
        } catch {
          // The figures stay as they were; the next change tries again.
          if (!closed) {
            emit({...state, updating: false});
          }
        } finally {
          busy = false;
          if (again && !closed) {
            again = false;
            refresh();
          }
        }
      };

      subscriber.next(state);
      refresh();
      const sub = triggers.subscribe(() => refresh());
      return () => {
        closed = true;
        clearTimeout(wait);
        sub.unsubscribe();
      };
    });
  }
}

/**
 * The summary alone, once there is one.
 * @param state The summary state
 */
export function summaryOf(state: Observable<FormDataSummaryState>): Observable<FormDataSummary> {
  return state.pipe(
    switchMap(s => (s.summary == null ? [] : obsOf(s.summary))),
    distinctUntilChanged(),
  );
}
