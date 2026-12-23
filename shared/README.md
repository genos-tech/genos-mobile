# Shared code

Code that the web app and the phone app both use: types, rules and pure functions.

The rules, checked by `npm run lint` and `npm run typecheck`:

- No React, React Native or Expo, and no browser or device APIs (no `window`, no `fetch`).
  A platform part is passed in by the caller.
- Nothing is imported from outside this folder.
