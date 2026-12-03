# Account showcase / 3D-сцена авторизации

The source asset is the uploaded LDraw OMR 42099-1 MPD by Philippe Hurbain [Philo], licensed as stated in its original headers (CCAL 2.0). Its source is retained at assets/startup/42099-1.mpd with line endings normalized. The part files retain their original attribution and license metadata; see assets/ldraw/CAreadme.txt, CAlicense.txt and CAlicense4.txt.

The build runs scripts/build-auth-vehicle.mjs to collect an exact dependency closure from the bundled LDraw library, then from the official LDraw archive only if necessary. Supply an existing complete.zip using LDRAW_ARCHIVE=/path/to/complete.zip, or use --offline to forbid archive downloads. Missing references are a build error, not silently replaced parts. Generated 42099-hero.mpd and 42099-hero.png are derived assets. The transparent PNG is rendered from actual source geometry with a CPU depth buffer, not generated concept art.

The scene uses only local assets and the vendored Three.js loader. It shows a 20-second visual loop, preserves the source part colors, separates body/axles/wheels, rotates selected gears and wheels, and responds subtly to the pointer. The axle movement is illustrative, not a validated physical simulation. Narrow layouts, reduced motion, data saver and low-resource devices use the static fallback. Slow rendering, WebGL loss or loading errors also restore the static artwork. Authentication never waits for the scene.

## Verification before deployment

- node --test tests/auth-vehicle.test.js
- node scripts/build-auth-vehicle.mjs (or use LDRAW_ARCHIVE)
- node scripts/check-release-history.mjs
- node --test tests/release-history.test.js
- Existing isolated VPS checks; inspect the actual login page at desktop and mobile widths, and with WebGL disabled and prefers-reduced-motion. Verify all four wheels and the intact body at cycle boundaries, no clipping, no requests to external domains from the browser, and no canvas after leaving the account route. Do not deploy the candidate if the generated pack or preview is incomplete.
