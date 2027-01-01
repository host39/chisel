# Features

## Scope and Shared Rules

Chisel is a web and Android home-design workspace for people who want to visualize interiors before buying or building. An account owner controls their homes, uploaded plans and photos, alternatives and approval of proposed edits. The deployment operator configures sign-in, storage and available AI connections. Optional assistants can propose edits under a signed-in account. The single-level layout, object positions, scale, materials, colors and rendered photographs are approximations. Use of the product does not establish fit, survey dimensions, ordering specifications or code compliance. There are no manual drafting tools or standalone desktop app.

## Feature Index

| ID | Outcome | Status |
| --- | --- | --- |
| [F-001](#f-001-sign-in-and-manage-a-home-workspace) | Sign in and manage a home workspace | Supported |
| [F-002](#f-002-import-a-supported-vector-plan-locally) | Import a supported vector plan locally | Supported |
| [F-003](#f-003-upload-a-single-pdf-page-or-plan-image-for-assisted-intake) | Upload a single PDF page or plan image for assisted intake | Supported |
| [F-004](#f-004-correct-or-accept-an-uncertain-plan) | Correct or accept an uncertain plan | Supported |
| [F-005](#f-005-preserve-valid-wall-openings-through-rounding) | Preserve valid wall openings through rounding | Required |
| [F-006](#f-006-recognize-supported-inline-svg-opening-colors) | Recognize supported inline SVG opening colors | Required |
| [F-007](#f-007-preview-and-save-a-typed-design-change) | Preview and save a typed design change | Supported |
| [F-008](#f-008-use-a-reference-image-for-object-placement) | Use a reference image for object placement | Supported |
| [F-009](#f-009-browse-choose-and-compare-alternatives) | Browse, choose and compare alternatives | Supported |
| [F-010](#f-010-create-and-view-a-room-photograph) | Create and view a room photograph | Supported |
| [F-011](#f-011-keep-window-dimensions-consistent-across-previews) | Keep window dimensions consistent across previews | Required |
| [F-012](#f-012-store-homes-encrypted-and-choose-who-can-open-them) | Store homes encrypted and choose who can open them | Supported |
| [F-013](#f-013-open-or-recover-a-vault-on-eligible-clients) | Open or recover a vault on eligible clients | Supported |
| [F-014](#f-014-encrypt-each-private-file-with-an-independent-key) | Encrypt each private file with an independent key | Required |
| [F-015](#f-015-route-requests-only-to-disclosed-configured-providers) | Route requests only to disclosed configured providers | Supported |
| [F-016](#f-016-complete-shared-account-recovery-screens) | Complete shared account recovery screens | Required |
| [F-017](#f-017-install-the-browser-app-and-use-the-offline-shell) | Install the browser app and use the offline shell | Supported |
| [F-018](#f-018-connect-android-to-an-authorized-server) | Connect Android to an authorized server | Supported |
| [F-019](#f-019-read-and-propose-from-an-authorized-mcp-client) | Read and propose from an authorized MCP client | Supported |
| [F-020](#f-020-connect-the-on-device-chisel-copilot-plugin) | Connect the on-device Chisel Copilot plugin | Supported |
| [F-021](#f-021-return-room-images-through-an-on-device-plugin) | Return room images through an on-device plugin | Required |
| [F-022](#f-022-offer-explicit-end-to-end-encryption-settings) | Offer explicit end-to-end encryption settings | Required |

## Homes and Plan Intake

### F-001 Sign in and manage a home workspace

**Supported** in desktop/mobile browser and Android. Use an authorized account and vault to access only your homes. Start a new home, set name and context, reopen saved homes or archive and restore them. Delete with confirmation to remove the home, uploaded content, related designs and saved views. Archive is reversible; deletion does not erase earlier operator backups immediately. From Your Homes, Try Bengaluru 4 BHK creates a private copy of the reference four-bedroom apartment with two balconies and two living-room finishes. Compare both saved finishes without an AI service. Test archiving and reopening one home, then verify another account cannot enumerate or read its records.

### F-002 Import a supported vector plan locally

**Supported**. Upload a one-level SVG containing axis-aligned rectangular rooms, numeric wall geometry and in-room labels. Accept horizontal or vertical lines, stroked rectangles, polylines, polygons and straight M/L/H/V/Z paths, including supported translations, scales and quarter turns. Specify openings using data-kind=door, window or passage, and omit decorative groups with data-kind=ignore. Limit SVG to 2 MiB, 2,000 elements, 1,500 segments and 32 wall coordinates per axis, rejecting unsupported shapes, external assets or complex style/symbol use. Read the SVG locally and save the resulting layout without uploading its source SVG. Infer scale from consistent metric or imperial dimension labels, then an 800 mm door when no data-mm-per-unit is provided. Without those, try millimetres or a typical 3 m room width; estimated layouts require review. Verify a labeled two-room drawing gives two rooms and external assets do not fetch.

### F-003 Upload a single PDF page or plan image for assisted intake

**Supported**. A PDF must be unlocked, one page and no larger than 12 MiB. Convert it locally to JPEG with a 2,800-pixel long edge. Embedded images above 16 megapixels or unusual fonts/forms/annotations may be omitted. Preview the image before choosing Read My Plan and seeing the configured vision provider which receives it. Upload a supported scan/photo for the same intake flow and keep design reference images separately. Reject malformed, locked or multi-page PDF and offer an image instead. Replace Plan changes source for a new read; prior answers are not silently applied to an unrelated image.

### F-004 Correct or accept an uncertain plan

**Supported**. Show 3D review and a flat fallback if WebGL is unavailable. Rooms the reader is uncertain about are hatched, numbered and linked to notes. Accept or rename a room locally. Correct guessed width with physical units such as 4.65 m or 465 cm, scaling the whole plan without a provider request. A free-form answer or correction sends the proposed layout, notes and prior answers to the selected model, plus original reading image for vision when available. Show one question at a time and allow Skip, Keep As Read, Show The Correction, Build My Home or Keep My Guesses as applicable. Support up to 60 rectangular rooms, rejecting overlap, invalid dimensions and contradictory openings. A correction can reconcile edges within 25 mm or mirror a compatible shared opening and ask for review. Leaving discards unsaved answers. Correcting a saved plan produces a fresh comparison lineage while earlier options keep their original layout.

### F-005 Preserve valid wall openings through rounding

**Required**. A valid opening remains wholly on its wall and clear of adjacent openings when accepted SVGs are parsed or an owner scales the whole plan. Consistent one-millimetre rounding must avoid rejecting the otherwise valid geometry; impossible or conflicting openings still fail with a useful review state.

### F-006 Recognize supported inline SVG opening colors

**Required**. An otherwise supported room drawing whose door/window stroke is written as an inline style should give the same opening classification as its equivalent color attribute. Unknown colors remain wall or unclassified according to the reader, with no silent conversion of documented opening colors.

## Design Options and Viewing

### F-007 Preview and save a typed design change

**Supported**. Select or name a room and describe a design change. The app proposes supported operations for wall/floor finish, fixture, artwork, decoration or object placement and previews changes. Validate target, room bounds and overlaps before acceptance. Save As Option creates a new branch from the selected option, while Discard leaves saved options unchanged. Color and pattern changes use consistent local coordinates through openings. Patterns include 100 mm stripes, 300 mm tile with accent grout, 300 mm alternating checker squares and 600 mm trellis. Two distinct six-digit hex colors select the base and accent. Test a valid trellis on one wall and an invalid or unsupported edit, preserving all previously saved options.

### F-008 Use a reference image for object placement

**Supported**. Upload a picture as reference and identify or name the object and target room. The designated vision provider receives the needed reference, and the proposal highlights the chosen photo region and plausible placement. Review approximate size and footprint; Place It saves a new option and Different Spot requests another proposal. Illustrative art centers at 1.4 m and permits furniture beneath where vertical extents do not overlap. A wrong crop, blocks in a doorway or impossible overlap need correction rather than implying guaranteed fit. Test the same sink reference twice and confirm saved choice keeps the selected crop and room.

### F-009 Browse, choose and compare alternatives

**Supported**. Browse homes and archive, select an alternative, inspect its timeline and compare parent and child using the same room and camera. Plan correction starts a fresh comparison family; unrelated layouts do not pretend to share an identical camera. Select a room in the 3D preview, rotate and zoom by touch or pointer, and open its room camera. WebGL failure shows a flat plan. Choosing a saved alternative does not remove prior options. Test switching between two wall treatments and confirm same geometry persists across comparison.

### F-010 Create and view a room photograph

**Supported**. The fixed plain rendering is always the basis for comparison. If a configured image provider is available, explicitly choose to make a photograph with the relevant mask, context, and selected object crop where applicable. Label saved images with provider and model. A first photograph uses the plain camera guide without a parent-photo mask. A changed comparison with a parent photo preserves pixels outside the masked change. If appearance at the same camera is unchanged, reuse its parent photo without making a provider call, even when a provider is unavailable. The server limits responses to 16 MiB, refuses remote URLs, incompatible dimensions and obvious shifts, and gives the provider 120 seconds within a 150-second request. If rejected or delayed, plain preview remains available. Saved views can be reopened without starting generation, including two saved photos in an eligible assistant comparison.

### F-011 Keep window dimensions consistent across previews

**Required**. Set a shared sill height for interactive geometry, visual preview and plan defaults. Current 3D/text shows 0.72 m while fixed/photo geometry uses 0.90 m. Verify an unchanged opening remains at the confirmed height from both views and in the displayed defaults.

## Accounts, Data and AI Services

### F-012 Store homes encrypted and choose who can open them

**Supported**. Every account's home data is stored in encrypted records. Default access allows the authorized server to open content for jobs. Choose Only My Devices Can Open It to remove that access and have an unlocked device re-encrypt existing records. Expose progress and access limitations while older records remain on a prior key. Account recoverability is distinct from vault recoverability; a password reset alone cannot recover a missing device-only key. Server-visible metadata includes record kind, sizes, key identity, timestamps, owner and grouping. Test an unrelated account's requests and test that device-only saves are unavailable to background hosted reads after migration. Previously read external copies remain subject to their own retention.

### F-013 Open or recover a vault on eligible clients

**Supported**. Unlock with sign-in password where linked, or use an enrolled separate passphrase, recovery key or supported browser security key. Android supports password, passphrase and recovery key. An enrolled browser may retain a wrapped key and restore a verified sign-in/vault on reload; a separate account may not reuse it. Sign out ends access and clears the open account state. If no valid device unlock remains, an account recovery alone does not reopen device-encrypted homes.

### F-014 Encrypt each private file with an independent key

**Required**. Create a separate key for each encrypted file and keep it inside its encrypted metadata so rotating the account key can replace small records without reuploading the file. Test account key rotation preserving readable files and refusing prior account access after migration.

### F-015 Route requests only to disclosed configured providers

**Supported**. Operators independently configure chat, vision and image roles with provider/model/credentials. The user sees the provider and relevant disclosure, chooses to send the request, and can use available local viewing without configured AI. Chat/vision calls can take 60 seconds, plan review 90 seconds and an edit combining identification/proposal 150 seconds. A missing or failed role disables the corresponding action or reports a failure without silently switching providers. A device-only account may still intentionally share the requested slice through the server to a selected provider. Request and response content is not saved in service logs or temp files; provider retention is separate.

### F-016 Complete shared account recovery screens

**Required**. Adopt the supported RSAuth recovery methods, policies and screen states with explicit account recovery independent of device-only vault keys. Verify success and expiration, wrong credentials and recovery options using the shared workflow when that upstream contract is available.

## Optional Clients and Assistants

### F-017 Install the browser app and use the offline shell

**Supported**. Browser install needs HTTPS or localhost and compatible platforms. If the server is offline, a cached app shell displays a retry state without cached private homes. Fetch pages network first, using the saved shell on server error or after three seconds; use fingerprinted static files cache first. Offer reload for a new release without interrupting edits, and check for a release when foregrounded at most hourly. A test offline launch opens the shell but cannot retrieve private home data.

### F-018 Connect Android to an authorized server

**Supported** with available Android 10+ debug artifacts retained 14 days. Debug builds use disposable signing keys; uninstall before replacing a differently signed build and expect local app state to be removed while homes remain on the server. Use the exact API origin (including port, without path/credentials/query/fragment) matching AUTH_PUBLIC_URL and HTTPS trusted on the handset. The operator adds the exact bundled origin `https://appassets.androidplatform.net` in CORS_ALLOWED_ORIGINS. On connection failure, check TLS, CORS and API address, retry or return to server selection. Phone app and browser open the same saved home with the same account. Android Back returns through pages then offers leaving the server/WebView, which is independent from remote sign-out. The document picker selects a plan/reference; a delegated camera app supplies a temporary private file on confirm and supports cancellation without Android camera/storage permission. Test cancel and retake, then reopen the saved home on a large screen.

### F-019 Read and propose from an authorized MCP client

**Supported** for server-readable vaults. Stateless Streamable HTTP uses an Authorization header, and a presented Origin must match a configured CORS origin. The local stdio bridge signs in separately with password-only RSAuth and HTTPS except loopback. It holds the session only in memory, attempts sign-out on exit or termination, and must be reconnected after expiration. Revoke an orphaned session through account management. List homes, inspect saved data, render fixed room views, compare parent/child and propose an edit. Use the room-review prompt for the review workflow. Plain PNG is the default, with parent then selected image for a comparison. Choose saved for existing photos without generation; if a photograph is missing, explicitly request a plain view. One hosted job at a time is limited to 15 seconds, 256 records and 2 MiB of sealed record text, plus two bounded saved images for photo comparison. Edit queues a proposal; no existing option is replaced and no home is deleted. Review and accept in Chisel. Direct hosted reads fail for device-only accounts.

### F-020 Connect the on-device Chisel Copilot plugin

**Supported**. A trusted Copilot device plugin can list homes, inspect notes and alternatives and queue validated room proposals under either vault access choice. It uses Chisel password and optional vault unlock secret stored through the device host, and supports no interactive second factor or security key. The account credentials and decrypted data key stay in the permitted local Copilot device secret store, with address/account-scoped history. Disconnect by revoking the RSAuth session and forgetting the plugin’s local data. It does not request photo bytes. A call reads at most 256 selected records, 8 MiB sealed text and returns at most 256 KiB JSON. Stop on damaged records, expiration or vault rotation and reacquire authorized access. Copilot can see authorized tool results and may share them with its selected provider.

### F-021 Return room images through an on-device plugin

**Required**. Extend the compatible Copilot host to return trusted plain and saved images through the device plugin, including two same-camera comparisons for device-only accounts. A missing photograph falls back to plain view without generating a new image.

### F-022 Offer explicit end-to-end encryption settings

**Required.** Adopt the user-facing Enable End-to-End Encryption label and an operator-controlled starting preference for new accounts, off by default. Confirm the device unlock and recovery-key requirements before enabling a new account. Verify ordinary default access still allows server jobs, while an enabled account retains device-only authority after migration.

## Open Questions

- F-003, F-005 and F-006. Determine accepted limits for visual ambiguity, inline SVG equivalence and geometry rounding from real fixtures.
- F-008 to F-011. Complete the documented plan/photo/fixture/two-wall-treatment evaluation on handset and laptop and settle the unified sill value. Full room AR, multi-level homes and stairs remain out of scope; immersive extensions need separate decisions.
- F-012, F-014 and F-016. Confirm migration and recovery behavior across account configurations and newer RSAuth baselines, including the supported pre-1.0 reset and old backups.
- F-018 and F-021. Physical phone camera, trusted production deployment and the Copilot image output depend on separate verification. Scope of a signed Android release has no current commitment.
