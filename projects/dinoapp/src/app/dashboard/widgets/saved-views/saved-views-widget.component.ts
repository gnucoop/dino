import {ChangeDetectionStrategy, Component} from '@angular/core';
import {FormSchema, FormSchemaManager} from '@dino/core/forms';
import {linkedFilterPresets} from '@dino/core/list';
import {Observable, of as obsOf} from 'rxjs';
import {catchError, map, startWith, take} from 'rxjs/operators';

import {presetFormId} from './saved-views-view';

interface ViewLink {
  name: string;
  path: string;
  filters: string;
  /** The form of the list, when the preset was saved on a form's list. */
  formLabel: string | null;
}

/**
 * "Saved views": the filter presets saved from the lists' filters bar, each
 * reopening its list with those filters. Presets saved before their list was
 * recorded do not appear: nothing tells which list they belong to.
 */
@Component({
  selector: 'dinoapp-saved-views-widget',
  templateUrl: './saved-views-widget.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class SavedViewsWidgetComponent {
  /**
   * The views; undefined while loading.
   */
  readonly views: Observable<ViewLink[] | undefined>;

  constructor(fsm: FormSchemaManager) {
    const presets = linkedFilterPresets();
    this.views = fsm.list().pipe(
      take(1),
      map(list => new Map(list.map(s => [s.id, s]))),
      catchError(() => obsOf(new Map<string, FormSchema>())),
      map(byId =>
        presets.map(p => {
          const formId = presetFormId(p.path);
          const schema = formId == null ? undefined : byId.get(formId);
          return {
            ...p,
            formLabel: schema == null ? null : schema.label ?? schema.name ?? null,
          };
        }),
      ),
      startWith(undefined),
    );
  }
}
