// Every suite of the Generations and Civitai Images tabs, run again with the
// browser's grid (#240).
//
// Fast is the default, so the suites run on it. Classic is a setting away and
// has to keep working: each suite that mounts either tab runs again here, in
// a process of its own, with MM_TEST_GRID=Classic - ui-options says Classic
// for both grids, whatever the suite's stand-in answers (harness.mjs,
// gridLayout). The suites that switch the setting themselves are left out.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OWN = new Set([basename(fileURLToPath(import.meta.url)), 'generations_grid_test.mjs', 'gallery_grid_test.mjs',
                     'tiles_placed_test.mjs']);
// Suites that mount a tab and run no page code under the Classic grid that
// they do not run under Fast: each run with V8's block coverage both ways, a
// block's count read from the innermost range holding it, no block ran under
// Classic that had not run under Fast (19 on 2026-12-11, three more on
// 2026-12-12). Run again here they repeated their Fast run: about 42 % of
// the 60 suites' time, 43.3 of 102.6 s at twelve at a time, 44.8 of 105.9 s
// at sixteen. Measured by hand with tools/measure_classic_grid.mjs, before
// a suite is added to the list and after a change to how a tab draws its
// grid: nothing notices a listed suite that starts drawing a grid later,
// which comes off it.
const SAME_EITHER_WAY = new Set([
    'gallery_alone_test.mjs', 'gallery_period_kept_test.mjs', 'gallery_place_test.mjs', 'gallery_viewer_test.mjs',
    'generations_place_test.mjs', 'generations_shared_test.mjs', 'media_queue_test.mjs', 'newer_database_test.mjs',
    'offered_when_running_test.mjs', 'refused_page_test.mjs', 'resources_other_versions_test.mjs',
    'resources_pick_list_test.mjs', 'resources_send_status_test.mjs', 'resources_several_test.mjs',
    'resources_usual_test.mjs', 'resources_view_test.mjs', 'save_file_test.mjs', 'send_several_test.mjs',
    'settings_window_test.mjs', 'shared_version_test.mjs', 'tabs_all_off_test.mjs', 'ui_options_failed_test.mjs',
]);
const present = new Set(readdirSync(HERE));
const missing = [...SAME_EITHER_WAY].filter((name) => !present.has(name));
const suites = readdirSync(HERE)
    .filter((name) => name.endsWith('_test.mjs') && !OWN.has(name) && !SAME_EITHER_WAY.has(name))
    .filter((name) => /tab_(generations|gallery)\.py/.test(readFileSync(join(HERE, name), 'utf8')));

function run(name) {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, [join(HERE, name)], {
            cwd: HERE, env: { ...process.env, MM_TEST_GRID: 'Classic' },
        });
        let output = '';
        child.stdout.on('data', (chunk) => { output += chunk; });
        child.stderr.on('data', (chunk) => { output += chunk; });
        const timer = setTimeout(() => child.kill(), 60000);
        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({ name, code, output });
        });
    });
}

// The slowest first, by the times the runner keeps of each suite's own run
// (run.py, TIMES), as the runner orders its own: in the list's order, the
// 23 s settings_window_test started late and ended alone, this suite's 31
// to 39 s against its suites' 102.6 s summed over four (2026-12-11). A suite with no
// time yet is taken for a slow one.
const TIMES = join(HERE, '..', 'work', 'test_times.json');
let times = {};
try {
    const parsed = existsSync(TIMES) ? JSON.parse(readFileSync(TIMES, 'utf8')) : {};
    times = parsed && typeof parsed === 'object' ? parsed : {};
} catch {
    // An unreadable file orders nothing: the list's order, as before.
}
const took = (name) => (typeof times[name] === 'number' ? times[name] : Infinity);

// Four at a time: in a run this suite is one of the runner's twenty, and
// these come on top of them.
const results = [];
// Two with no time give NaN, which the sort takes as a tie.
const queue = [...suites].sort((a, b) => took(b) - took(a));
await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) results.push(await run(queue.shift()));
}));
const failed = results.filter((r) => r.code !== 0);
failed.forEach((r) => console.log(`FAIL ${r.name} with the Classic grid\n${r.output.split('\n').filter((l) => /FAIL|Error|got|want/.test(l)).slice(0, 12).join('\n')}`));
if (suites.length < 10) console.log(`FAIL only ${suites.length} suites found that mount either tab`);
// A suite renamed or removed leaves its name here naming nothing.
missing.forEach((name) => console.log(`FAIL ${name}, listed as the same either way, is no suite here`));
const bad = failed.length || suites.length < 10 || missing.length;
console.log(bad ? '' : `All checks passed: ${suites.length} suites with the Classic grid.`);
process.exit(bad ? 1 : 0);
