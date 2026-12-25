import type validator from 'validator';
import isAfter from 'validator/es/lib/isAfter.js';
import isBefore from 'validator/es/lib/isBefore.js';
import isDate from 'validator/es/lib/isDate.js';
import isISO8601 from 'validator/es/lib/isISO8601.js';

import { enforce } from '../n4s';
import type { WidenFirstParam } from '../n4sTypes';

enforce.extend({ isAfter, isBefore, isDate, isISO8601 });

declare global {
  namespace n4s {
    interface EnforceMatchers {
      isAfter: WidenFirstParam<
        typeof validator.isAfter,
        string | Date | number
      >;
      isBefore: WidenFirstParam<
        typeof validator.isBefore,
        string | Date | number
      >;
      isDate: WidenFirstParam<typeof validator.isDate, string | Date | number>;
      isISO8601: WidenFirstParam<
        typeof validator.isISO8601,
        string | Date | number
      >;
    }
  }
}
