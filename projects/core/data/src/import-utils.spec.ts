import * as XLSX from 'xlsx';

import {excelDateToJSDate, getValueFromRow} from './import-utils';

describe('import utils', () => {
  describe('excelDateToJSDate', () => {
    it('reads a serial built at local midnight east of UTC as its day', () => {
      // 1997-02-06 00:00 in CET, as xlsx parses it from a CSV file
      expect(excelDateToJSDate(35467 + 1 / 24)).toBe('1997-02-06');
    });

    it('reads a serial built at local midnight west of UTC as its day', () => {
      // 1997-02-06 00:00 in UTC-5: the serial falls on the evening before
      expect(excelDateToJSDate(35467 - 5 / 24)).toBe('1997-02-06');
    });
  });

  describe('getValueFromRow', () => {
    it('reads a CSV date as a date when the field is a date, whatever its name', () => {
      const wb = XLSX.read('birth\n1997-02-06\n', {type: 'string'});
      const [row] = XLSX.utils.sheet_to_json<{[key: string]: any}>(wb.Sheets[wb.SheetNames[0]]);
      expect(typeof row['birth']).toBe('number');
      expect(getValueFromRow(row['birth'], 'birth', undefined, true)).toBe('1997-02-06');
    });

    it('keeps a number when the field is not a date, whatever its name', () => {
      expect(getValueFromRow(42315, 'data_code', undefined, false)).toBe(42315);
    });

    it('falls back to the column name when the field type is not given', () => {
      expect(getValueFromRow(35467, 'created_at')).toBe('1997-02-06');
      expect(getValueFromRow(35467, 'code')).toBe(35467);
    });
  });
});
