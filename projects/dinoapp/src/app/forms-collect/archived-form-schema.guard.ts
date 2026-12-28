import {inject} from '@angular/core';
import {MatSnackBar} from '@angular/material/snack-bar';
import {CanActivateFn, Router, UrlTree} from '@angular/router';
import {FormSchemaManager, isArchivedFormSchema} from '@dino/core/forms';
import {TranslocoService} from '@jsverse/transloco';
import {Observable} from 'rxjs';
import {map, take} from 'rxjs/operators';

/**
 * Keeps the routes that write form data away from an archived form, whose data can only be
 * consulted: editing a record opens it in the view, creating or importing goes back to the
 * list. Only the way in is closed: records already saved offline are pushed as usual.
 */
export const archivedFormSchemaGuard: CanActivateFn = (
  route,
  state,
): Observable<boolean | UrlTree> => {
  const router = inject(Router);
  const snackbar = inject(MatSnackBar);
  const ts = inject(TranslocoService);
  // The parent route has no component, so its children inherit its params.
  const schemaId: string = route.params['form_schema_id'];
  return inject(FormSchemaManager)
    .get(schemaId)
    .pipe(
      take(1),
      map(doc => {
        if (doc == null || !isArchivedFormSchema(doc)) {
          return true;
        }
        snackbar.open(
          ts.translate('This form is archived: its data can only be consulted.'),
          'OK',
          {
            duration: 5000,
          },
        );
        const editRecord = /\/edit\/(?!details\/)([^/?#]+)/.exec(state.url);
        return editRecord != null
          ? router.parseUrl(state.url.replace(/\/edit\//, '/view/'))
          : router.createUrlTree(['/forms', schemaId]);
      }),
    );
};
