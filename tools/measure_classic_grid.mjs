// Which of grid_classic_test's suites run any page code under the Classic grid
// that they do not run under Fast - by hand, to measure its SAME_EITHER_WAY
// list again (tests/js/grid_classic_test.mjs).
//
//     node.exe tools/measure_classic_grid.mjs [-j 8] [suite ...]
//
// Each suite that mounts the Generations or the Civitai Images tab - the
// suites grid_classic_test chooses before it leaves its list out, the listed
// ones included - runs four times with V8's block coverage (NODE_V8_COVERAGE):
// twice on Fast and twice with MM_TEST_GRID=Classic, eight at a time. A block
// of page code (javascript/) is Classic's alone when a Classic run ran it and
// neither Fast run did; two runs a way keep a block one run happened to reach,
// or miss, from deciding. Every block any of the four runs names is asked of
// each: V8 leaves out a nested range whose count is its parent's, so a branch
// Classic ran as often as its function is named only by the Fast runs, at 0.
// A block's count in a run is read from the innermost range of that run
// holding it. A suite with a run that failed, hung or wrote no coverage is not
// measured: it is named, and the tool exits 1. The raw coverage is kept under
// tests/work/classic_coverage/ until the next run.
//
// It prints each suite's Classic-only lines, then the suites with none against
// the list: those that could be added, and those listed that now run
// Classic-only code, which come off it. It changes no file of the tree.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SUITES = join(ROOT, 'tests', 'js');
const OUT = join(ROOT, 'tests', 'work', 'classic_coverage');
const GRID_CLASSIC = join(SUITES, 'grid_classic_test.mjs');
// The page code's folder, as a coverage report's file address spells it.
const PAGE = `${ROOT.replace(/\\/g, '/').replace(/\/$/, '')}/javascript/`.toLowerCase();

function stop(message) {
    console.log(message);
    process.exit(1);
}

const args = process.argv.slice(2);
let jobs = 8;
const named = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === '-j') {
        jobs = Number(args[++i]);
        if (!Number.isInteger(jobs) || jobs < 1) stop(`-j takes a whole number of 1 or more, not ${args[i]}`);
    } else if (args[i].startsWith('-')) {
        stop(`Unknown option ${args[i]}: the usage is at the top of this file`);
    } else {
        named.push(args[i].endsWith('.mjs') ? args[i] : `${args[i]}.mjs`);
    }
}

// grid_classic's own choice of suites, read from its source: its OWN list and
// its SAME_EITHER_WAY list, each a Set of quoted suite names.
const source = readFileSync(GRID_CLASSIC, 'utf8');
function listed(name) {
    const found = source.match(new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]`));
    if (!found) stop(`${name} not found in grid_classic_test.mjs: read its source and update this tool`);
    const names = [...found[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    const odd = names.filter((n) => !/^\w+_test\.mjs$/.test(n));
    if (!names.length || odd.length) {
        stop(`${name} in grid_classic_test.mjs read as ${JSON.stringify(names)}: update this tool's reading of it`);
    }
    return new Set(names);
}
const own = new Set([...listed('OWN'), 'grid_classic_test.mjs']);
const same = listed('SAME_EITHER_WAY');
const candidates = readdirSync(SUITES)
    .filter((name) => name.endsWith('_test.mjs') && !own.has(name))
    .filter((name) => /tab_(generations|gallery)\.py/.test(readFileSync(join(SUITES, name), 'utf8')));
const unknown = named.filter((name) => !candidates.includes(name));
if (unknown.length) stop(`Not among the suites grid_classic_test chooses: ${unknown.join(', ')}`);
const suites = named.length ? candidates.filter((name) => named.includes(name)) : candidates;

const RUNS = [['fast1', false], ['fast2', false], ['classic1', true], ['classic2', true]];
const failed = new Map();                // suite -> what went wrong, in which run

function run(suite, [mode, classic]) {
    return new Promise((resolve) => {
        const dir = join(OUT, mode, suite);
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir, { recursive: true });
        const env = { ...process.env, NODE_V8_COVERAGE: dir };
        if (classic) env.MM_TEST_GRID = 'Classic';
        else delete env.MM_TEST_GRID;
        const child = spawn(process.execPath, [join(SUITES, suite)], { cwd: SUITES, env });
        child.stdout.on('data', () => {});
        child.stderr.on('data', () => {});
        // A suite that spawns its own processes (generations_order_test)
        // leaves them running when killed: only the suite itself is stopped.
        const timer = setTimeout(() => child.kill(), 120000);
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            if (code !== 0) failed.set(suite, `${mode} ${signal ? `stopped (${signal})` : `exited ${code}`}`);
            else if (!readdirSync(dir).length) failed.set(suite, `${mode} wrote no coverage`);
            resolve();
        });
    });
}

// One run's coverage of the page code: for each file, each loaded copy's
// ranges ({start, end, count}). A copy loaded with a query (`?v=...`) is the
// same file.
function coverage(mode, suite) {
    const files = new Map();
    const dir = join(OUT, mode, suite);
    for (const report of readdirSync(dir)) {
        for (const script of JSON.parse(readFileSync(join(dir, report), 'utf8')).result) {
            if (!script.url.startsWith('file:')) continue;
            const path = decodeURIComponent(new URL(script.url).pathname).replace(/^\/(?=[A-Za-z]:)/, '');
            if (!path.toLowerCase().startsWith(PAGE)) continue;
            const file = `javascript/${path.slice(PAGE.length)}`;
            const ranges = script.functions.flatMap((f) => f.ranges)
                .map((r) => ({ start: r.startOffset, end: r.endOffset, count: r.count }));
            if (!files.has(file)) files.set(file, []);
            files.get(file).push(ranges);
        }
    }
    return files;
}

// A block's count in a run: the innermost range holding it, in each loaded
// copy of its file, the most of them; none loaded is 0.
function countIn(copies, start, end) {
    let most = 0;
    for (const ranges of copies || []) {
        let inner = null;
        for (const r of ranges) {
            if (r.start <= start && end <= r.end && (!inner || r.end - r.start < inner.end - inner.start)) inner = r;
        }
        if (inner) most = Math.max(most, inner.count);
    }
    return most;
}

const texts = new Map();
function lineOf(file, offset) {
    if (!texts.has(file)) texts.set(file, readFileSync(join(ROOT, file), 'utf8'));
    const text = texts.get(file);
    let line = 1;
    for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
    return line;
}

// The suite's Classic-only blocks, as lines: every block any run names,
// asked of each run.
function classicOnly(suite) {
    const [fast1, fast2, classic1, classic2] = RUNS.map(([mode]) => coverage(mode, suite));
    const lines = new Set();
    const files = new Set([fast1, fast2, classic1, classic2].flatMap((c) => [...c.keys()]));
    for (const file of files) {
        const blocks = new Map();
        for (const run of [fast1, fast2, classic1, classic2]) {
            for (const ranges of run.get(file) || []) {
                for (const { start, end } of ranges) blocks.set(`${start}:${end}`, [start, end]);
            }
        }
        for (const [start, end] of blocks.values()) {
            const inClassic = countIn(classic1.get(file), start, end) > 0 || countIn(classic2.get(file), start, end) > 0;
            if (inClassic && countIn(fast1.get(file), start, end) === 0 && countIn(fast2.get(file), start, end) === 0) {
                const from = lineOf(file, start);
                const to = lineOf(file, end);
                lines.add(`${file}:${from}${to !== from ? `-${to}` : ''}`);
            }
        }
    }
    return [...lines].sort();
}

const started = Date.now();
console.log(`${suites.length} suites, ${RUNS.length} runs each, ${jobs} at a time`);
const queue = suites.flatMap((suite) => RUNS.map((r) => [suite, r]));
await Promise.all(Array.from({ length: jobs }, async () => {
    while (queue.length) await run(...queue.shift());
}));
console.log(`ran in ${((Date.now() - started) / 1000).toFixed(0)} s\n`);

const none = [];
for (const suite of suites) {
    const mark = same.has(suite) ? '  (listed)' : '';
    if (failed.has(suite)) {
        console.log(`  ?  ${suite}${mark}  not measured: ${failed.get(suite)}`);
        continue;
    }
    const lines = classicOnly(suite);
    if (!lines.length) none.push(suite);
    console.log(`${lines.length ? String(lines.length).padStart(3) : '  -'}  ${suite}${mark}`);
    for (const line of lines) console.log(`       ${line}`);
}
const measured = suites.filter((s) => !failed.has(s));
const add = none.filter((s) => !same.has(s));
const remove = measured.filter((s) => same.has(s) && !none.includes(s));
console.log(`\n${none.length} of ${measured.length} measured run no page code under Classic that they do not run under Fast.`);
console.log(add.length ? `Not listed, and could be: ${add.join(', ')}` : 'None of them is missing from the list.');
console.log(remove.length ? `Listed, and run Classic-only code - take them off: ${remove.join(', ')}`
    : 'No listed suite measured runs Classic-only code.');
if (failed.size) stop(`Not measured, a run having failed: ${[...failed.keys()].join(', ')}`);
process.exit(0);
