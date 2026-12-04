# BrickLab Assembly Intelligence — phase 1

The automatic reader now compiles a versioned operation plan instead of using the
legacy flat step list as its page model. The existing saved manual instructions
remain supported. The old spatial planner is used as the fallback and seed
ordering; it is not a proof of physical feasibility.

## Core contract
- `add`: introduce physical parts once in a named assembly scope.
- `attach`: consume an already completed child scope and transfer its parts
  into the parent using one common validated straight-line displacement.
- `beforeIds`: exact previous state of that scope, not the global model.
- Graph edges come from recorded connections. User groups, semantic mechanical
  islands, and graph bridges are proposals; both sides must be connected.
- All crossing joints must share an insertion direction. A swept AABB per
  moving member checks unrelated fixed members. Compatible mating pairs use
  the existing connector exemption; this is conservative and not exact mesh
  collision validation. Unsupported boundary joints, flexible/actuated
  assemblies and exhausted search budgets can reject a candidate.
- Up to three valid alternatives per scope, four split levels and 24 allocated
  child IDs; the compiler prefers fewer unresolved part operations and then
  more valid attachments. If validation or coverage fails, use the flat plan.
- New automatic operations use at most ten pieces / five design-color variants
  and at most three initial pieces per scope; unresolved tracks are isolated.
  The previous 100-step cap does not control operation size. Reader and PDF
  support up to 4096 pages for the existing 2000-part project limit.
- Camera direction uses bounded dynamic programming within scopes, with a
  visibility-ranked candidate list and angular transition costs. The renderer
  can refine the planned direction using actual visible pixels. This does not
  yet guarantee global mesh-based camera optimality.
- The reader shows the independent scope, a separate attachment illustration
  with a common translation segment and a completed-unit inventory entry.
  Original colors are preserved in automatic mode. A single supported part
  can be shown offset before insertion. Multi-part steps show final poses.
- Coverage validator checks introduced parts, scope states and child consumption.
  It is not a stability or collision proof. All unresolved individual tracks
  remain visible as warnings. Saved manual edits intentionally flatten the
  generated hierarchy after confirmation.

## Not implemented yet
Exact mesh/continuous collision solver, full directional blocking graph,
gravity/hand support, arbitrary rotational insertion, source MPD step import,
symmetry/repetition detection, dimension/1:1 guides, multi-operation page
composition, native manual hierarchy editing, and human assembly acceptance
tests on 858/8845/42099. Full browser rendering and large PDF memory/performance
must be tested before claiming production quality.

## References informing the design
- Agrawala et al., Designing Effective Step-by-Step Assembly Instructions:
  https://graphics.stanford.edu/papers/assembly_instructions/assembly.pdf
- Component-based building instructions for block assembly:
  https://doi.org/10.1080/16864360.2016.1240450
- Computational LEGO Technic Design:
  https://xuhaocuhk.github.io/projects/compute_technic/
- Assemble Them All: https://assembly.csail.mit.edu/
- BrickLink Designer Program building instruction guidelines:
  https://www.bricklink.com/v3/designer-program/guidelines.page?guideline=4

The implementation is independently designed using existing BrickLab
geometry and connectors; no third-party implementation is copied.
