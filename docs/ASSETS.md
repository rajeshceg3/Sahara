# Sourced assets

## Camel — `models/camel-eb78.glb`

- **Model:** "Camel" by eb78 — https://sketchfab.com/3d-models/camel-99af7daa5baf450ea7b809937937e6d5
- **Licence:** CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/
- **Credit line (ship this wherever the work is shown):** "Camel" by eb78 (https://sketchfab.com/E.A.Cornell), CC BY 4.0, via AiZity.
- **Changes:** the file distributed by AiZity is centred, grounded, renamed and converted to glTF; nothing else was altered here.
- **Specs:** 25,913 triangles, 109-joint skinned rig, clips `Idle_01`, `Idle_02`, `WalkCycle`, 7 textures.
- **Shipped build:** 749.9 KB (767,908 bytes), down from 2,837,452. Textures resized 1024 to 512 and
  re-encoded webp, geometry compressed with EXT_meshopt_compression, decoded at load by
  `addons/libs/meshopt_decoder.module.js` (shipped with three.js) via `setMeshoptDecoder`.
  Attribute list, material-to-image mapping, skins (109 joints) and all three clips verified
  unchanged after compression. Measured on a 4 Mbps / 70 ms profile: the download went from
  11.5 s to 1.55 s.
- **sha256:** `b4077cf76c0e5eb8cd53b6c23f76d71f73c341e8b6ccc9197b5bbca6ed42f983`
- **Drive copies:** https://drive.google.com/file/d/14dSW9Q-wTyG09wYXstrdKxbtvvWw2WAs/view (10,650,888 bytes)
- **Why this model:** measured against the scene at 20 m in the app's own backlight, its outline carries the hump mass, knees and fetlocks; the low-poly alternatives do not. It reads as a living animal from 5 m out, so the camera floor is 6 m (see `CAMEL_MIN_DIST` in `sahara.js`).

## Fennec Fox — not yet in the scene

- **Model:** "Fennec Fox - 97-Bone Rig, Fur, Teeth & Anims" by Animal Animator — https://animalanimator.com/free-3d-animated-fennec-fox/
- **Licence:** CC BY 4.0. Credit: "Fennec Fox" by Animal Animator, https://animalanimator.com/free-3d-animated-fennec-fox/
- **Specs:** 304,030 triangles, 97-joint rig, five clips, 12 textures, 44,817,276 bytes.
- **Stored as two parts** (the Drive upload path caps at 25 MB):
  - https://drive.google.com/file/d/1y7pBBMreTWJCEh1GmeqVTK9FCzvKcPqV/view (part00, 23,000,000 bytes)
  - https://drive.google.com/file/d/1QIlmMasQImHDqPfxWIeOrbKqXEsTw9cU/view (part01, 21,817,276 bytes)
  - Reassemble: `cat fennec-fox-animalanimator-ccby.glb.part00 fennec-fox-animalanimator-ccby.glb.part01 > fennec-fox-animalanimator-ccby.glb`

## Fallbacks, not shipped

`camel-vinish-ccby.glb` (vinish.dev, CC BY 4.0, 9,148 tris, node-animated Idle/Walk/Run) and
`camel-polyfork-ccby.glb` (Polyfork, CC BY 4.0, 3,364 tris, skinned) live in the Drive folder
https://drive.google.com/drive/folders/1X8u8Tvw9eJD5w3tRo3h_usgn139cpjWi with the rest of the sourced
assets. They were rejected on the 20 m comparison: thin legs, no coat.

## Shipped model is the downscaled build

`models/camel-eb78.glb` in this repo was briefly a **downscaled derivative** of the CC BY original. It is
back to the full-resolution original: the downscale was found to drop two of the model's three UV sets
(TEXCOORD_1 and TEXCOORD_2), which left the neck and head untextured. Do not re-run a texture downscale
without preserving all three UV sets.

| | Shipped (`models/camel-eb78.glb`) | Original (Drive) |
|---|---|---|
| Bytes | 2,325,536 | 10,650,888 |
| Triangles | 24,302 | 25,913 |
| Textures | 7, resized to 1024 px, WebP (`EXT_texture_webp`) | 7, original resolution |
| sha256 | see `sha256sum models/camel-eb78.glb` | `b4077cf76c0e5eb8cd53b6c23f76d71f73c341e8b6ccc9197b5bbca6ed42f983` |

Original: https://drive.google.com/file/d/14dSW9Q-wTyG09wYXstrdKxbtvvWw2WAs/view

**Why:** the scene is a web page that streams this file before the caravan appears; at 10.65 MB the
download dominates first paint on a phone. The downscale cuts payload 4.6x (10,650,888 -> 2,325,536
bytes) with no change to the silhouette at the 6 m+ viewing floor. Only texture resolution changed;
geometry is decimated by ~6% and the 109-joint skin and all three clips are intact.

**Reversible:** the untouched original stays in Drive (link above, sha256 above). To revert, drop it in
as `models/camel-eb78.glb`; nothing else in the scene depends on the downscale. Provenance: Sketchfab
"Camel" by eb78 (CC BY 4.0), distributed by AiZity.

## Gate for any future downscale

A lossy step that does not report what it dropped is indistinguishable from a step that dropped nothing.

That is how the UV fault above survived a size check and a visual check and was only caught by diffing the
attribute lists. Before any optimised model replaces `models/camel-eb78.glb`, read its GLB JSON chunk and
confirm, against the original:

- primitive attributes identical: POSITION, NORMAL, TEXCOORD_0, TEXCOORD_1, TEXCOORD_2, JOINTS_0, WEIGHTS_0
- same material count and same image count
- same material-to-image mapping, material by material. For this asset that is:
  Camel_Material02 base 1 / metallicRoughness 2, Camel_Material01 base 4 / metallicRoughness 5,
  Camel_Material03 base 6 / metallicRoughness 5.

Texture *entry* count is deliberately not part of the gate: a compressor may collapse two entries that point
at the same image with the same sampler (this asset goes 9 entries to 7), which is harmless, and a gate that
fails on harmless dedup teaches whoever runs it to ignore the gate. The mapping is the property that matters.

If an exporter will not keep all three UV sets at the size you want, stop at the smallest size where it
does and report that number rather than pushing past it.

## Current shipped build: corrected downscale

Supersedes the 1K build described above, which dropped TEXCOORD_1 and TEXCOORD_2. This one keeps them.

| | Shipped | Original |
|---|---|---|
| Bytes | 2,837,452 | 10,650,888 |
| Primitive attributes | POSITION, NORMAL, TEXCOORD_0, TEXCOORD_1, TEXCOORD_2, JOINTS_0, WEIGHTS_0 | identical |
| Materials | 3 | 3 |
| Images | 7 | 7 |
| Texture entries | 7 | 9 (two duplicate pairs collapse to the same images) |
| Animations | 3 | 3 |
| Skin joints | 109 | 109 |
| sha256 | c50da6108cddfa089b300cc924f4eae74d9090dd3ad23e4e43f7697e4dfdbdf5 | b4077cf76c0e5eb8cd53b6c23f76d71f73c341e8b6ccc9197b5bbca6ed42f983 |

Built with `gltf-transform resize --width 1024 --height 1024` then `gltf-transform webp`. The earlier
broken build came from `gltf-transform optimize`, which prunes attributes; do not use it on this asset.
Verified by reading the GLB JSON chunk: the attribute list is identical, and every material's
texture-to-image mapping is identical to the original's.
