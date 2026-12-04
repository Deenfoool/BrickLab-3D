# Preview connectivity validation

Scope: feature/preview-connectivity only. Do not deploy through the production release mode. The solver changes fixed-pose recovery and aligned phases of scene snap; it is not a full CAD constraint or collision solver.

- Candidate discovery uses the native non-mutating insertion preview. Conflicts use shaft/socket occupancy intervals and shared slot namespaces.
- Prefer solid seats over flexible guide contacts, maximize compatible candidates within small conflict groups, and apply only candidates common to all optimal solutions. Larger groups and exhausted budgets remain unresolved.
- Recheck each selected joint through native insertion. Preserve existing links, poses in fixed-pose recovery, belts and hidden parts. Do not infer selector-state contacts.
- The graph report measures connectivity, not physical stability or collision freedom.
- Reference models are private; do not commit the supplied Supra. On a checked-out preview worktree with dependencies and Node 22, run:
  `BRICKLAB_SUPRA_REFERENCE=/absolute/path/to/model.bricklab node --test tests/supra-completion.test.js`
- The deletion experiment reports recovery recall and unexpected contacts; these are measurements, not guaranteed correctness. Review ambiguous and unexpected candidates before accepting a reference.
- Run the full isolated suite against the exact preview SHA before staging rollout. Verify the actual preview reverse proxy target and separate database before changing any service.
