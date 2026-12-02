/* Student self-registration — validation rules shared by the page and /api/join. */
import { describe, expect, it } from 'vitest';
import { ageOn, cleanJoin, digitsOnly, normalisePhone, toEn, validateJoin, type JoinInput } from './join';
import { GRADES_BY_STAGE, STAGES } from './types';

const TODAY = new Date(2026, 11, 2); // 2 Dec 2026, local time

const good: JoinInput = {
  fullName: 'محمد عبدالله أحمد القحطاني',
  nationalId: '1012345678',
  birthDate: '2015-06-15',
  guardianPhone: '0512345678',
  stage: 'ابتدائي',
  grade: 'خامس ابتدائي',
};
const v = (patch: Partial<JoinInput>) => validateJoin({ ...good, ...patch }, TODAY);

describe('digitsOnly / toEn', () => {
  it('should convert Arabic-Indic digits to Latin', () => {
    expect(toEn('١٢٣٤٥٦٧٨٩٠')).toBe('1234567890');
    expect(digitsOnly('٠٥١٢-٣٤٥ ٦٧٨')).toBe('0512345678');
  });
  it('should strip everything that is not a digit', () => {
    expect(digitsOnly(' 10a1-2 ')).toBe('1012');
    expect(digitsOnly(null)).toBe('');
    expect(digitsOnly(undefined)).toBe('');
  });
});

describe('normalisePhone', () => {
  it.each([
    ['0512345678', '0512345678'],
    ['512345678', '0512345678'],
    ['966512345678', '0512345678'],
    ['+966 51 234 5678', '0512345678'],
    ['٠٥١٢٣٤٥٦٧٨', '0512345678'],
    ['٩٦٦٥١٢٣٤٥٦٧٨', '0512345678'],
  ])('should normalise %s to %s', (input, out) => {
    expect(normalisePhone(input)).toBe(out);
  });
  it('should leave a 9-digit number not starting with 5 untouched', () => {
    expect(normalisePhone('412345678')).toBe('412345678');
  });
});

describe('ageOn', () => {
  it('should count full years only', () => {
    expect(ageOn('2015-12-02', TODAY)).toBe(11);
    expect(ageOn('2015-12-03', TODAY)).toBe(10);
    expect(ageOn('2015-11-30', TODAY)).toBe(11);
  });
  it('should reject impossible calendar dates', () => {
    expect(ageOn('2020-02-31', TODAY)).toBeNull();
    expect(ageOn('2021-02-29', TODAY)).toBeNull();
    expect(ageOn('2020-13-01', TODAY)).toBeNull();
    expect(ageOn('2020-00-10', TODAY)).toBeNull();
  });
  it('should accept a leap day in a leap year', () => {
    expect(ageOn('2020-02-29', TODAY)).toBe(6);
  });
  it('should reject non-ISO formats', () => {
    expect(ageOn('', TODAY)).toBeNull();
    expect(ageOn('15/06/2015', TODAY)).toBeNull();
    expect(ageOn('2015-6-15', TODAY)).toBeNull();
    expect(ageOn('٢٠١٥-٠٦-١٥', TODAY)).toBeNull();
  });
});

describe('validateJoin', () => {
  it('should accept a complete valid request', () => {
    expect(v({})).toEqual({});
  });

  describe('fullName', () => {
    it('should require four parts', () => {
      expect(v({ fullName: 'محمد عبدالله القحطاني' }).fullName).toBeTruthy();
      expect(v({ fullName: '' }).fullName).toBeTruthy();
    });
    it('should collapse extra spaces before counting', () => {
      expect(v({ fullName: '  محمد   عبدالله  أحمد    القحطاني ' }).fullName).toBeUndefined();
    });
    it('should require letters in every part', () => {
      expect(v({ fullName: 'محمد عبدالله 123 القحطاني' }).fullName).toBeTruthy();
      expect(v({ fullName: 'محمد - أحمد القحطاني' }).fullName).toBeTruthy();
    });
    it('should accept English names and more than four parts', () => {
      expect(v({ fullName: 'Omar Ali Saleh Ahmed' }).fullName).toBeUndefined();
      expect(v({ fullName: 'محمد بن عبدالله بن أحمد القحطاني' }).fullName).toBeUndefined();
    });
  });

  describe('nationalId', () => {
    it.each(['1012345678', '2012345678', '١٠١٢٣٤٥٦٧٨', '1012 345 678'])('should accept %s', (id) => {
      expect(v({ nationalId: id }).nationalId).toBeUndefined();
    });
    it.each(['3012345678', '0012345678', '101234567', '10123456789', '', 'abcdefghij'])('should reject %s', (id) => {
      expect(v({ nationalId: id }).nationalId).toBeTruthy();
    });
  });

  describe('birthDate', () => {
    it('should reject an impossible date', () => {
      expect(v({ birthDate: '2015-02-31' }).birthDate).toBeTruthy();
    });
    it('should reject empty', () => {
      expect(v({ birthDate: '' }).birthDate).toBeTruthy();
    });
    it('should accept ages 3 and 25 at the edges', () => {
      expect(v({ birthDate: '2023-12-02' }).birthDate).toBeUndefined(); // exactly 3
      expect(v({ birthDate: '2000-12-03' }).birthDate).toBeUndefined(); // 25, turns 26 tomorrow
    });
    it('should reject under 3 and over 25', () => {
      expect(v({ birthDate: '2023-12-03' }).birthDate).toBeTruthy();   // 2
      expect(v({ birthDate: '2000-12-02' }).birthDate).toBeTruthy();   // 26
      expect(v({ birthDate: '2030-01-01' }).birthDate).toBeTruthy();   // future
    });
  });

  describe('guardianPhone', () => {
    it.each(['0512345678', '512345678', '966512345678', '٠٥١٢٣٤٥٦٧٨'])('should accept %s', (p) => {
      expect(v({ guardianPhone: p }).guardianPhone).toBeUndefined();
    });
    it.each(['0412345678', '051234567', '05123456789', '', '0112345678'])('should reject %s', (p) => {
      expect(v({ guardianPhone: p }).guardianPhone).toBeTruthy();
    });
  });

  describe('stage and grade', () => {
    it('should reject an unknown stage', () => {
      const e = v({ stage: 'جامعي', grade: 'أول متوسط' });
      expect(e.stage).toBeTruthy();
      expect(e.grade).toBeUndefined();
    });
    it('should reject a grade from another stage', () => {
      expect(v({ stage: 'متوسط', grade: 'خامس ابتدائي' }).grade).toBeTruthy();
      expect(v({ stage: 'ثانوي', grade: '' }).grade).toBeTruthy();
    });
    it('should accept every grade listed under its own stage', () => {
      for (const s of STAGES) for (const g of GRADES_BY_STAGE[s]) {
        expect(v({ stage: s, grade: g })).toEqual({});
      }
    });
  });

  it('should report all errors at once', () => {
    const e = validateJoin({ fullName: '', nationalId: '', birthDate: '', guardianPhone: '', stage: '', grade: '' }, TODAY);
    expect(Object.keys(e).sort()).toEqual(['birthDate', 'fullName', 'guardianPhone', 'nationalId', 'stage']);
  });

  it('should not throw on missing fields from a hostile client', () => {
    expect(() => validateJoin({} as JoinInput, TODAY)).not.toThrow();
  });
});

describe('cleanJoin', () => {
  it('should normalise name, id and phone', () => {
    expect(cleanJoin({
      fullName: '  محمد  عبدالله أحمد   القحطاني ',
      nationalId: '١٠١٢ ٣٤٥ ٦٧٨',
      birthDate: '2015-06-15',
      guardianPhone: '+966 512345678',
      stage: 'ابتدائي', grade: 'خامس ابتدائي',
    })).toEqual({
      fullName: 'محمد عبدالله أحمد القحطاني',
      nationalId: '1012345678',
      birthDate: '2015-06-15',
      guardianPhone: '0512345678',
      stage: 'ابتدائي', grade: 'خامس ابتدائي',
    });
  });
});
