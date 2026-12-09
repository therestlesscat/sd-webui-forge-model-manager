// A saved filter the Civitai Images tab cannot use, in each mode (#481's
// follow-up 2): an unknown commercial use, and a list of numbers for base models. One page load; tests/unreadable_filters.mjs says
// what is checked, the same for each pair of keys.
import { unreadableLoad } from '../unreadable_filters.mjs';

await unreadableLoad({ raw: JSON.stringify({ v: 1, base_models: ['SDXL 1.0'], commercial: ['Bogus'] }), what: "Library mode's saved filter naming a commercial use not known" },
                     { raw: JSON.stringify({ v: 1, base_models: [1, 2] }), what: "Civitai mode's saved filter of numbers for base models" });
