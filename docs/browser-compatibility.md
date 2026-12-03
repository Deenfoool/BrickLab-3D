# Browser compatibility smoke matrix

This is a guest-only, read-only production smoke check (projects are created locally inside temporary browser contexts). It does not deploy anything, sign in, modify cloud projects, or test real mobile hardware. A PASS requires an interactive empty or buggy editor, switching to kinematics, and reopening after reload. It records capability probes, page exceptions, failing static resources and console errors. PASS_WITH_WARNINGS and BLOCKED require review. WebKit/Chromium mobile profiles simulate viewport/touch, not actual Safari/Huawei/Samsung devices. Software WebGL may differ from physical GPUs.

Run using the current Playwright image on a machine with Docker, preferably not production:

```bash
docker run --rm --shm-size=1g -v "$PWD/scripts/browser-compat-smoke.mjs:/input/smoke.mjs:ro" -e BRICKLAB_URL=https://bricklab-3d.ru/ mcr.microsoft.com/playwright:v1.64.1-noble bash -lc 'cd /tmp && mkdir smoke && cd smoke && npm install --no-audit --no-fund --save-exact playwright@1.64.1 && cp /input/smoke.mjs . && node smoke.mjs'
```

For legacy Chromium 120 / Firefox 119 / WebKit 17.4, use image v1.40.1-jammy and package playwright@1.40.1. Run this older browser suite only against your own trusted application. Avoid using these outdated browsers for ordinary browsing. No production deploy needed.

The real-device matrix additionally requires Safari on macOS/iOS/iPadOS, Chrome/Edge/Firefox stable, Huawei Browser on HarmonyOS, Samsung Internet, Android WebView and in-app browsers, Yandex Browser, Opera and Brave. For each, repeat empty and buggy, place a part, orbit/touch, rotate, kinematics, save/reopen, instructions/PDF, collaboration, and video export where supported. Record browser/OS versions and GPU capability separately. Not all features are required on all devices.

## Follow-up audit (2026-12-02)
Initial matrix: 23 successful with warnings, 12 blocked by missing Firefox WebGL2 in the headless VPS environment, 1 WebKit 17.4 phone startup timeout. A blocked environment is not proof of browser incompatibility. CSP eval messages from the automated debugger must not justify relaxing CSP. Real device testing remains required.

New test options: BRICKLAB_PROFILES, BRICKLAB_SCENARIOS, BRICKLAB_MAP_MODE=offline or slow, BRICKLAB_CONTEXT_TEST=1, BRICKLAB_FIREFOX_HEADED=1 with xvfb-run, and BRICKLAB_ALLOW_WARNINGS=1 (allows warnings but not browser errors or blocked environments). API failures record only HTTP status and path. Test reports remain local; no automatic device telemetry added.

Additional options: BRICKLAB_NO_GZIP_STREAM=1 tests the HTTP gzip decoding fallback; BRICKLAB_LOCAL_ONLY=1 blocks requests outside the test origin. The new GitHub browser workflow uses the local server with no database or production credentials. Timelapse access/encoding requires separate authenticated tests. 

## Follow-up 2026-12-03
Second full deployed matrix: 35/36 passed with warnings, both Firefox versions passed using Xvfb/Mesa. The WebKit 17.4 phone/buggy startup timeout recurred. The public HTML and startup module had the expected release URLs. The underlying WebKit stall is not yet isolated. Direct routes, reduced motion, coarse pointers and narrow viewports now bypass the decorative intro synchronously. Desktop home intro is time-limited, and map prefetch starts after reveal; other routes load the track on demand. Repeat the original phone empty/buggy order using BRICKLAB_REPEAT=3. BRICKLAB_PROBE_AFTER_MENU=1 moves the artificial WebGL probe after the menu for diagnostic comparison; BRICKLAB_MOTION=normal tests full motion. 

### WebKit 17.4 follow-up
The third deployed run opened the empty phone editor three times but failed opening Dune Buggy three times. The main startup was already hidden and ready. The original smoke test did not distinguish an example fetch, project hash navigation and editor mounting. Enable BRICKLAB_DIAGNOSTICS=1 for stage timings, click/hash events, outstanding request paths and periodic DOM state, and interval-based readiness polling. Compare a paired empty/buggy run with BRICKLAB_PROBE_AFTER_EDITOR=1 (checks the existing editor canvas without creating/losing an extra WebGL context before opening the project) against the original pre-editor WebGL probe. Diagnostics are guest-only and print no request bodies, cookies or project IDs. These are diagnostic variants, not confirmation of a production fix.

### Example opening hotfix (2026-12-03)
The two diagnostic runs both completed the HTTP 200 request for dune-buggy.json (2.6 and 3.7 seconds) but stayed on the examples route with the button disabled and no editor DOM. Moving the WebGL probe after editor startup did not prevent the failure. The exact unresolved promise is not proven. The example loader now uses asynchronous XHR text first, bounded Fetch as fallback, then normal project validation. Both transports have 15-second deadlines including response body consumption. The UI releases the button after failure and ignores stale route results. The smoke diagnostic now records exampleState. Re-run the failing mobile WebKit scenario before claiming a fix.

### Navigation follow-up (2026-12-03)
The XHR-first loader completed successfully in all three failing WebKit phone runs: exampleState=opened, exampleDisabled=false, URL route=project, but shellHidden=false, editorHidden=true, editorChildren=0 and no editor canvas. No hashchange event was recorded. This locates the remaining failure before editor mount. Programmatic project navigation now writes the hash and synchronously applies the route, with duplicate browser events ignored after rendering. Native history traversal is still handled. The underlying browser event delivery problem and the unusually slow example-page click remain unverified. BRICKLAB_SUPPRESS_PROJECT_HASHCHANGE=1 deliberately suppresses project hashchange/popstate delivery to test the direct navigation path; it is a separate fault-injection regression, not a substitute for the ordinary browser matrix.

## BrickLab System Check (Diagnostics 1.3)

The support dialog runs nine explicit device probes. It uses a generated one-page PDF and the same PDF reader as the editor, a static module worker, a two-pixel WebGL test canvas and temporary storage keys/databases. A disabled catalog is a skipped check, not an upstream outage. No user project or support message is sent. The report is opt-in.

With the matching Playwright package and engines installed, run against a staging or isolated server:

```bash
BRICKLAB_URL=http://127.0.0.1:8080/ BRICKLAB_ENGINES=chromium,firefox,webkit node scripts/system-check-smoke.mjs
```

For software-rendered Firefox/WebKit, use Xvfb/Mesa if needed with BRICKLAB_HEADED=1. A failure in a headless test environment is not proof of failure on actual hardware. The smoke script does not check the authenticated support UI or submit diagnostics.
