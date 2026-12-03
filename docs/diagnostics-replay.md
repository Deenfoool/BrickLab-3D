# Diagnostics version and replay checks

The server manifest derives its release from the deployed index and hashes selected frontend files. The browser compares observed same-origin module URL version tokens. A match does not prove byte-identical loaded source; absent entries are unknown, and modules with conflicting declared versions are omitted.

The local Black Box records up to 40 recent technical events. For a mechanical fixture, explicitly arm recording in support, reproduce a motion on a model with at most 48 ordinary rigid parts and 96 connections, and separately select inclusion when previewing the report. The fixture contains catalog designs, poses, link endpoints renumbered locally and the observed solver result. No original project names or IDs are included. Electrical, flexible, custom-geometry and belted motions are not supported. Collision fixtures support up to 12 unique catalog designs and record locks, the requested movement and the collision result; browser replay loads the standard catalog geometry. Time-budget and missing-geometry outcomes are inconclusive. No project is changed by replay.

For a reviewed report downloaded from support, run Node 22.15+:
`node scripts/replay-diagnostic.mjs report.json`
The CLI runs non-collision fixtures; collision fixtures require the browser replay UI.
A match means the current solver returned equivalent poses within tolerance; it is not proof of correct physics. A changed result requires manual review, since a fix may intentionally alter the result. Do not commit visitor fixtures to the public repository; create a minimal synthetic fixture instead. Run all unit and browser checks before release.
