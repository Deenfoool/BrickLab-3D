# Private Timelapse Studio

Route: /TimelapseStudio (case-sensitive), backed by the existing authenticated HTTP server. The page, its dedicated JavaScript/CSS, the enhanced replay renderer and the grant API are protected. The browser has no public access merely by knowing the URL. The ordinary editor and account APIs retain their existing permissions; no cloud project or video is shared by granting studio access.

## Ownership

Migration 907 bootstraps the owner only if exactly one unblocked administrator exists at migration time. Otherwise the studio is closed. Explicit appointment by the database migration administrator can be performed after verifying the intended account UUID:

    INSERT INTO bricklab.timelapse_studio_owner(user_id)
    VALUES ('VERIFIED-OWNER-UUID')
    ON CONFLICT(singleton) DO UPDATE SET user_id=excluded.user_id;

Do not choose an arbitrary administrator. Only the appointed owner, who must still be an unblocked administrator, can list, grant or revoke access by exact username. An invited account does not receive administrative privileges. Role checks occur at the server and database boundaries; an open studio checks the session and grant periodically and before export. Revocation cannot recall code or files already delivered to a browser. Grants are capped at 200, with audit records. No default Plus entitlement.

## Director

The fullscreen page loads local projects, the signed-in user's private cloud projects, or a local .bricklab file. Local projects remain browser-local as in the existing editor. The assembly and scenario are separate; the latter can be saved locally per account/project or imported/exported as versioned JSON. Audio is local, is not persisted in the scenario, and is not uploaded.

Create scene groups or custom instruction steps in the editor to identify real nodes. Without groups/steps the automatic director uses four approximate assembly batches, not automatic mechanism recognition. Prioritize groups, edit the monotonic speed curve, and set camera keys on the timeline. A key can hold until every part of its node lands, pushing subsequent cues later within the chosen duration. The inspector shows shifted times. Azimuth/elevation/orbit, pan, zoom, FOV, light intensity, warmth, and optional depth-texture blur are interpolated. The final hold can preview a supported rotary mechanism using the native solver; unsupported or linear/actuator motions are not fabricated. Entry paths are illustrative, not physically collision-checked.

The audio recorder supports local user audio and synthetic click effects using Web Audio and MediaRecorder. The optional fixed-timestamp WebCodecs exporter renders video-only VP8/VP9 WebM at 24/30/60 FPS independently of rendering speed; support and maximum resolution depend on browser/GPU/encoder, and output is capped at 384 MiB. It does not mux audio, provide guaranteed MP4, or promise compatibility with every editor. Real-time recording can drop frames and aborts on large stalls. Do not equate this implementation with verified browser performance. Depth of field is approximate screen-space blur.

## Required acceptance before deployment

- Full isolated Node, HTTP, Telegram and database tests.
- Check authenticated owner, invited editor, outsider and signed-out direct page/module requests; verify same-origin grant, revoke, account switching and blocked account.
- Browser with WebGL: import a 2833-part Arocs and a small set; choose node, change order and speed, play held shot, scrub, drag camera and zoom, check lighting and depth blur.
- Verify export 9:16/16:9/1:1, local audio, cancel, browser codec fallback, WebM playback, and no document mutation. Check performance and GPU use at 1080p and optionally 2160p.
- Confirm existing public editor remains functional and owner link appears only for authorized sessions.

The first development pass is not deployed; automated target checks and browser acceptance are distinct.
