# Served-build checks before calling a Sahara merge done

Run these against https://sahara-dbh.pages.dev after the deploy, in this order.
A local frame is evidence of the local server; only these count.

## 1. The two runtime paths exist at origin, not just in the edge cache

In a real browser on the live origin, force a cache bypass (curl is not usable here:
it gets the SPA fallback for files the app loads fine):

```js
await fetch('/addons/libs/meshopt_decoder.module.js', {cache: 'reload'})
// expect: 200, content-type application/javascript, ~24,850 bytes
await fetch('/models/camel-eb78.glb', {cache: 'reload'})
// expect: 200, application/octet-stream, 767,908 bytes
```

If either returns `text/html` at ~23,191 bytes it is the fallback page and the file
was never published. Stop; do not call the merge done.

## 2. The app starts

Fresh profile, 390x844. No page errors. Canvas present. "Waiting for the light..."
must be replaced by "Sahara." then "First light." within about 20 s.

## 3. The real animal is on screen

The caravan starts as a procedural placeholder and is replaced when the GLB loads.
The placeholder has 17 meshes and 22,047 vertices per animal; the real model has 3
meshes and 21,857 vertices. Check the swap happened, then capture the caravan frame
and confirm fur, halter and striped saddle blanket.

## 4. What a visitor sees first

Screenshot at 2-3 s and at 20 s at 390x844. The placeholder window is the download
plus about a second; confirm it is not visible in the first frames.

## Why this file exists

On 2026-12-12 a caravan merge to main published the new sahara.js but not
`models/camel-eb78.glb` or `addons/libs/meshopt_decoder.module.js`. The module graph
failed, the app never started, and the live site sat on the loading state until the
merge was reverted six minutes later. The push was verified on a local server, which
could not have caught it.
