import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeName } from '../src/names.js';

test('normalizeName folds case, NFKC, whitespace, and Cyrillic/Greek/symbol look-alikes', () => {
  assert.equal(normalizeName('  Desert   Falcon  '), 'desert falcon');
  // Cyrillic а, е, о, р, с, у, х, і, ј, ѕ, ԁ and retroflex click ǃ
  assert.equal(normalizeName('f\u0435mb\u043E\u0443\u01C3'), 'femboy!');
  assert.equal(
    normalizeName('\u0430\u0435\u043E\u0440\u0441\u0443\u0445\u0456\u0458\u0455\u0501'),
    'aeopcyxijsd'
  );
  // Greek α, ο, ν
  assert.equal(normalizeName('\u03B1lph\u03B1 \u03BF\u03BD'), 'alpha ov');
  // Fullwidth Latin via NFKC
  assert.equal(normalizeName('\uFF24\uFF35\uFF2F'), 'duo');
  // Arabic stays intact while collapsing spaces
  assert.equal(normalizeName('  صقر   الصحراء '), 'صقر الصحراء');
});
