// A saved filter the Civitai Images tab cannot use, in each mode (#481's
// follow-up 2): a key that is not JSON, and a media not known. One page load; tests/unreadable_filters.mjs says
// what is checked, the same for each pair of keys.
import { unreadableLoad } from '../unreadable_filters.mjs';

await unreadableLoad({ raw: '{"v": 1, "base_models": ["SDXL', what: "Library mode's saved filter cut short, not JSON" },
                     { raw: JSON.stringify({ v: 1, media: ['gif'] }), what: "Civitai mode's saved filter naming a media not known" });
