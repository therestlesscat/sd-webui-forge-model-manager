// A saved filter the Civitai Images tab cannot use, in each mode (#481's
// follow-up 2): a model named by text, and another version. One page load; tests/unreadable_filters.mjs says
// what is checked, the same for each pair of keys.
import { unreadableLoad } from '../unreadable_filters.mjs';

await unreadableLoad({ raw: JSON.stringify({ v: 1, models: [['40', 'A LoRA']] }), what: "Library mode's saved filter naming a model by text, not its id" },
                     { raw: JSON.stringify({ v: 2, base_models: ['Illustrious'] }), what: "Civitai mode's saved filter of another version" });
