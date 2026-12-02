# Browser compatibility smoke matrix

This is a guest-only, read-only production smoke check (projects are created locally inside temporary browser contexts). It does not deploy anything, sign in, modify cloud projects, or test real mobile hardware. A PASS requires an interactive empty or buggy editor, switching to kinematics, and reopening after reload. It records capability probes, page exceptions, failing static resources and console errors. PASS_WITH_WARNINGS and BLOCKED require review. WebKit/Chromium mobile profiles simulate viewport/touch, not actual Safari/Huawei/Samsung devices. Software WebGL may differ from physical GPUs.

Run using the current Playwright image on a machine with Docker, preferably not production:

```bash
docker run --rm --shm-size=1g -v "$PWD/scripts/browser-compat-smoke.mjs:/input/smoke.mjs:ro" -e BRICKLAB_URL=https://bricklab-3d.ru/ mcr.microsoft.com/playwright:v1.64.1-noble bash -lc 'cd /tmp && mkdir smoke && cd smoke && npm install --no-audit --no-fund --save-exact playwright@1.64.1 && cp /input/smoke.mjs . && node smoke.mjs'
```

For legacy Chromium 120 / Firefox 119 / WebKit 17.4, use image v1.40.1-jammy and package playwright@1.40.1. Run this older browser suite only against your own trusted application. Avoid using these outdated browsers for ordinary browsing. No production deploy needed.

The real-device matrix additionally requires Safari on macOS/iOS/iPadOS, Chrome/Edge/Firefox stable, Huawei Browser on HarmonyOS, Samsung Internet, Android WebView and in-app browsers, Yandex Browser, Opera and Brave. For each, repeat empty and buggy, place a part, orbit/touch, rotate, kinematics, save/reopen, instructions/PDF, collaboration, and video export where supported. Record browser/OS versions and GPU capability separately. Not all features are required on all devices.
