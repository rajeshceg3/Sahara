# Building and shipping Sahara

The Pages build command copies exactly two files - `index.html` and `sahara.js` -
and nothing else. So both are generated and everything the app needs is inside them:

- `sahara.js` is an esbuild bundle of `src/sahara.js`, which pulls in
  `src/three.module.min.js`, `src/addons/` and `src/soundscape/`.
- `index.html` is generated from `src/index.html` with every font in `fonts/`
  inlined as a data URI.

Edit `src/`, then:

    node build.mjs            # rewrites sahara.js, index.html and BUILD-INPUTS.sha256
    npm run check             # fails if either generated file is stale

`npm run check` runs in verify.yml on every push, so a stale bundle cannot ship.

## The limit

This carries code and fonts. It does not carry a new binary asset: a model, a
texture or an audio file has no route through a two-file `cp` build command.
Base64-inlining a single GLB is about a megabyte of payload and does not scale to
several. Adding one needs the build command widened in the Cloudflare project
settings, which is outside this repo.
