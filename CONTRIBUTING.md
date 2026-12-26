# Working on OldTab

Use Node.js 22.12 or newer. From a checkout of this repository, run

```sh
npm ci
npx playwright install chromium
npm test
npm run test:pack
```

Set `CHROME_PATH` to an existing Chrome executable to use it for local Chromium tests. Set `OLDTAB_ALL_BROWSERS=1` after installing Firefox and WebKit with Playwright to run the same suites across all three engines.

## Where a change belongs

- `src/index.cjs` owns one deployment and its request log. Keep it usable without a browser.
- `src/static.cjs` handles static files. Serve only build outputs on loopback.
- `src/playwright.cjs` provides the optional fixture. Keep the public types alongside the implementation.
- `demo/` holds the local UI and the sample builds it serves. Update both languages when changing a label.
- `tests/vite.spec.ts` exercises real production builds, including a removed lazy chunk and the recovery path.

For bug reports, include the Node version, operating system, browser engine, scenario and a minimal pair of static builds or steps to construct them. A small redacted request timeline is helpful. Check path segments for private data before sharing logs. Please leave passwords, cookies, customer information and unpublished builds out of public issues.

A useful regression test proves the old and new builds separately, then exercises the exact action that fails across the swap. Use observable page state instead of fixed sleeps.
