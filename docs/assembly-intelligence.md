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

## Phase 2 additions
- Optional BVH narrow phase for AABB-obstructed unrelated rigid pairs:
  continuous swept triangle separating-axis intervals, endpoint containment
  checks, and conservative rejection on ambiguity or budget exhaustion.
  Mating pairs retain the earlier connector exemption.
- Matching source MPD/LDR references are mapped by design and world pose to
  the existing project. Direct RGB colors are checked when present. Source
  steps are a candidate order; unsupported or mismatching sources are rejected.
  Source rotation directives are step boundaries, not camera overrides.
- Identical translated leaf scopes share build illustrations; both attachment
  operations and physical part counts remain. Edited, dynamic and mirrored
  differences prevent merging. General rotation/reflection equivalence is
  not inferred.
- Adjacent simple operations can share a page. Guide sheets have physically
  scaled length references for standard 4L, 6L, 8L and 10L axles; print at 100%.
  These are length rulers rather than exact part silhouettes.
- Operation-level note and camera edits persist in a versioned customInstructions
  object with a model fingerprint. Existing flat arrays remain supported.
  Changing the model invalidates the saved hierarchy hints. Operation reordering
  still uses the explicit flat editor.
- Technical edge outlines and absolute view labels improve the illustrations.

## Remaining limits
Arbitrary rotational insertion, deformation and gravity/support planning,
general symmetry equivalence, a full directional blocking graph, exact mating
surface collision certification, universal dimension silhouettes, and hierarchy
reordering are not implemented. The continuous test is limited to rigid
translations and the loaded triangle meshes; it is not a general physical
assembly proof. Browser rendering, large PDF memory/performance and human
assembly acceptance on 858/8845/42099 must be tested before production claims.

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
