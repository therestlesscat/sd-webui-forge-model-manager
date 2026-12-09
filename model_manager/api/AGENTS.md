# `model_manager/api/`: the HTTP endpoints

Lessons from the routes. What each endpoint module is for is in
`model_manager/AGENTS.md`, under `api/`.

## Learned the hard way

### The code

- **A check in one route and an act in another race.** Sync images' Start
  read the folder list, then registered its job; a Remove landing between
  the two passed its "running" check and took the folder off the list, and
  the sync wrote 54 generations under it that no Remove could reach. Found
  live on 7880, not by a suite; one lock now spans both routes, and a check
  sends the Remove from inside Start.
- **`api/settings._kind` read a Radio as a choice and a Dropdown as text**,
  so the settings window drew Sync images' level as a box taking any word.
  It reads both.
- **Neo's server refuses a request line past 64 KB.**
  `GET /model-manager/sync/estimate` carried the scoped sync's paths in its
  address: 65,370 bytes were answered, 65,408 got `400 Invalid HTTP request
  received.`, plain text the page's `response.json()` threw on, so the cost
  never came for more than 493 of one library's 1,872 files (#355). A list
  a route needs goes in a POST body, or is not sent at all: the route finds
  it from what was picked. The test client has no such limit, so no suite
  sees it. The original Forge's limit is not measured.
- **A JSON body is parsed before the gate.** With `Body(...)`, FastAPI
  answers a body that is not JSON with its own 422 `{"detail": ...}` before
  `common.gate` runs: with the tab off, 422 where JSON gets 403, and not the
  failure shape the pages read (`POST /model-manager/queue/several/runs`,
  run with a test client, #406). `gate`'s wrapper is synchronous, so a route
  cannot be `async` to read the raw bytes itself.
- **A stream over a plain generator is not closed when the browser hangs
  up.** Starlette reads a sync generator's lines on a worker thread, and a
  dropped request never closes it: #481's draw ran on for the 8 s watched
  after a drop, on a real uvicorn server. `streams_status` (`api/common.py`,
  three routes) streams this way, which suits its jobs: a sync goes on
  whoever watches. Work that must stop with the page reads its lines in an
  async generator: the drop cancels it, its `finally` sets the stop flag,
  and the draw stopped 0.25 s after (`gallery.draw_lines`). Seen through
  Gradio's own server on the test WebUI too. Its suite cancels a task
  reading the lines (`random_images_test.py`).

## Kept elsewhere, and true here too

Rules whose main code is in another folder, which this folder's code must
keep as well:

- `javascript/AGENTS.md`, "Nothing in the WebUI versions".
