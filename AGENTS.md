# Rules for agents working on Optimizaticus

## Mandatory: document what you build

A job that adds, changes or removes a feature is not finished until the docs match it, in the same commit:

1. `docs/FEATURES.md`: what it does, how to use it, and its safety limits. Each section has an `<a id="..."></a>` anchor.
2. `app/core/docs/featureDocs.ts`: the in-app guide, with the same id.
3. `README.md`: if setup or headline behaviour changed.

A test fails when an in-app guide has no matching section. It cannot tell whether the text is right, so check that yourself.

## Checks before finishing

Run in `app/`: `npm run typecheck`, `npm test`, `npm run build`.

## Rules

- Never delete user data without showing what will go and getting a click.
- No claims the app cannot back up (no "RAM booster" tricks such as dropping the file cache).
- Every long task shows a loading state.
- Copies run from source update themselves from `main`, so never push something that does not build.
