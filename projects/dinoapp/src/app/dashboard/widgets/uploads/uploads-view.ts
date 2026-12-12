import {StorageUploadResponse} from '@dino/core/file-upload';

type FormValue = {[key: string]: any};

/**
 * Puts the uploaded files in a record's answers, in place of their content.
 *
 * It works on the record as it is now, read again after the uploads, so that
 * an edit made meanwhile is kept. A file whose upload failed keeps its content,
 * and the "files to upload" flag goes only when no file is left to upload.
 * @param current The record's answers, read after the uploads
 * @param results The upload results, one per file
 * @param fieldKeys The answer each file belongs to, in the same order
 * @param replace Puts one uploaded file in the answers
 * @param stillPending True when the answers still hold a file to upload
 */
export function mergeUploads(
  current: FormValue,
  results: (StorageUploadResponse | null)[],
  fieldKeys: string[],
  replace: (value: FormValue, result: StorageUploadResponse, fieldKey: string) => FormValue,
  stillPending: (value: FormValue) => boolean,
): {data: FormValue; complete: boolean} {
  let data = {...current};
  results.forEach((result, i) => {
    if (result != null && result.isUploaded) {
      data = replace(data, result, fieldKeys[i]);
    }
  });
  const complete = !stillPending(data);
  if (complete) {
    delete data['dino_filestoupload'];
  }
  return {data, complete};
}
