// The other half of state-table.test.mjs's cut tests (#628): each clear in the state table taken
// out is noticed by the soak's state-fields rule. Split from that file so CI can run the two
// halves in different shards (#687).
import { cutTests } from './state-table-cuts.mjs';

cutTests(1, 2);
