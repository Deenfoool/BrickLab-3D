# UCE LAB (preview only)
The ordinary editor remains available. On preview.bricklab-3d.ru open the command menu and search for UCE LAB.
- Keep verified links: re-measure saved links and discover additional native fits.
- Rebuild from geometry: reconstruct independently except stateful selector and hidden contacts.
- Global repair: solve connected groups with up to 2,000 bodies, using bounded sparse numerical least squares. Preserve locked and specialized mechanism anchors, native occupancy and existing gear engagement. Fallback windows may still be necessary.
- The lab exports a separate model and JSON evidence. A native-fit-valid candidate is not a collision-certified build. Collision status is independent; a budget/missing mesh does not discard an experimental candidate.
- Reports include identity-level changes, ambiguous discovery, strict residuals, total residual score, solver work and actual body displacements. Lower residual score is not a substitute for mechanical acceptance.
- A global solve is synchronous and may temporarily block the browser; it has work limits, not a guaranteed wall-clock deadline.
Fast preview release (after fetching the branch):
```bash
git show FETCH_HEAD:scripts/deploy-preview-static.sh | bash -s -- "$(git rev-parse FETCH_HEAD)"
```
Only the static preview directory is switched. The script does not use the production deploy script, databases, containers, or Nginx reloads. Full server checks are deferred until promotion to production; preview smoke tests check actual served files, not browser execution.
