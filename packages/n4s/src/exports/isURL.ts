import type validator from 'validator';
import isURL from 'validator/es/lib/isURL.js';

import { enforce } from '../n4s';

enforce.extend({ isURL });

declare global {
  namespace n4s {
    interface EnforceMatchers {
      isURL: typeof validator.isURL;
    }
  }
}
