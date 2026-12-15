import { LEGAL_SYLLABLES, resolveXiaohe } from '@chimera/xiaohe/layout.ts';
import { createInputParser } from './input-core.js';

export const { parse, buildMandarinPhrases } = createInputParser({
  legalSyllables: LEGAL_SYLLABLES,
  resolveXiaohe,
});
