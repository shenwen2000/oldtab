# OldTab

[简体中文](README.zh-CN.md) · [CI](https://github.com/shenwen2000/oldtab/actions/workflows/ci.yml) · [MIT](LICENSE)

**Test the user who opened your app before you deployed.**

A writer starts a draft in release A. You ship B. The writer clicks **Preview** for the first time, and the old JavaScript file is gone. Reloading may bring the app back while losing the draft or the click.

OldTab serves two static builds on one loopback origin. Call `await deploy.swap()` between two Playwright steps. The browser keeps its open document, history and storage. Your assertions check what the user actually sees.

![A real OldTab run. An old preview module returns 404, then B restores the draft and opens the preview.](docs/oldtab.png)

## Try it in a minute

With Node.js **22.12+**, try it directly from GitHub. This downloads and runs the current main branch.

```sh
npx https://github.com/shenwen2000/oldtab/archive/refs/heads/main.tar.gz demo
```

Or run from a checkout. The demo needs no dependency install or account.

```sh
git clone https://github.com/shenwen2000/oldtab.git
cd oldtab
node bin/oldtab.js demo
```

Open the printed local URL, edit the sample, click **Deploy B**, then **Preview draft**. Switch strategies to start a fresh run. The example loads a real lazy module from a second loopback origin shared by the two builds.

| Example strategy | A’s preview module | Draft | First click |
| --- | --- | --- | --- |
| Reload only | 404 | Lost | Lost |
| Save draft | 404 | Kept | Lost |
| Resume preview | 404 | Kept | Opens preview from B |
| Keep old assets | 200 | Kept | Opens preview from A |

The example app owns its recovery logic. OldTab changes which files are available. It never retries an action in your application.

## Add a test to your app

Install the package from GitHub in your test project. If your project already uses Playwright Test, keep your existing compatible version.

```sh
npm install -D @playwright/test https://github.com/shenwen2000/oldtab/archive/refs/heads/main.tar.gz
npx playwright install chromium
```

For reproducible installs, replace `refs/heads/main` with a commit SHA in the archive URL and commit your lockfile.

1. Put the last release in `dist-a/` and the candidate in `dist-b/`. Each directory needs an `index.html`. Keep both intact for the duration of the test.
2. Choose a route or component that loads on demand and whose asset filename changed. Avoid visiting or preloading it before the swap.
3. Adapt the selectors below to a real user interaction. Save this as `tests/deploy.spec.ts` in your Playwright project.

```ts
import { test, expect } from 'oldtab/playwright'

test.use({ oldtab: { from: 'dist-a', to: 'dist-b', spa: true } })

test('a draft survives a deploy and one click still opens preview', async ({ page, deploy }) => {
  const note = 'Ship the editor on Friday'
  await page.goto(deploy.url)
  await page.getByLabel('Note').fill(note)

  await deploy.swap()
  await page.getByRole('button', { name: 'Preview' }).click()

  await expect(page.getByTestId('preview')).toHaveText(note)
  await expect(page.getByLabel('Note')).toHaveValue(note)
})
```

Run `npx playwright test tests/deploy.spec.ts`. For a complete working example that builds two Vite releases, see [the Vite integration test](tests/vite.spec.ts). The [fixture tests](tests/deployment.spec.ts) also show how to extend an existing custom Playwright test with `oldtabFixtures`.

### Compare the controls

Set `scenario` inside `oldtab` to run an identical test against different deployment policies.

| Scenario | Before swap | After swap | What it checks |
| --- | --- | --- | --- |
| `before` | A | A | Can the previous release complete this flow? |
| `after` | B | B | Can a fresh visit to the candidate complete it? |
| `replace` (default) | A | B | What breaks if B removes A’s files? |
| `retain` | A | B, with missing assets served from A | Would temporarily keeping old assets help? |

A failure specific to `replace` is a strong reason to inspect the removed files. A retained file is used only for a missing non-document, non-HTML request. B wins on every path present in both builds.

### Read the evidence

`deploy.report()` returns a snapshot. Each request includes its path, phase, HTTP status, active build, source build and outcome. The timeline marks the swap. The Playwright fixture also attaches **oldtab.json** at teardown, including observed same-origin document navigations and reload count on the fixture page. A fast navigation that cannot be inspected is marked `unknown`.

```ts
const { removed, retained, missing } = deploy.report()
// removed  = ['/assets/preview-OLD.js']   present in A, absent in B, returned 404
// retained = []                           served from A after the swap
// missing  = []                           other in-scope 404s
```

On an unexpected failure the fixture prints a short summary, for example `[OldTab] replace · swap completed · reloads: 1 · removed: /assets/preview-OLD.js`.

Use page assertions for recovery. Add `expect(deploy.report().removed).toEqual([])` only when your policy forbids an old-asset 404. The server log omits query strings, fragments, headers, bodies and field values. Paths are visible. Review them before sharing a report.

## Run outside Playwright

To try your own builds by hand, run the CLI from the checkout. Deploy B with **Enter** in the terminal. Press **Enter** again for a summary. Stop with **Ctrl+C**.

```sh
node bin/oldtab.js serve ./dist-a ./dist-b --spa --port 4173
```

After installing the package you can use `npx oldtab serve ./dist-a ./dist-b`. Add `--retain` to keep old assets or `--base /app/` for builds generated with that public path.

The core uses only Node's standard library. Both entry points support ESM `import` and CommonJS `require`.

```js
import { createDeployment } from 'oldtab'

const deploy = await createDeployment({ from: 'dist-a', to: 'dist-b' })
try {
  // Open deploy.url in the browser or driver of your choice.
  await deploy.swap()
  // Interact with the existing tab, then inspect the timeline.
  console.log(deploy.report())
} finally {
  await deploy.close()
}
```

| Option | Default | Behavior |
| --- | --- | --- |
| `from`, `to` | required | Static directories, absolute or relative to the working directory |
| `scenario` | `replace` | One of the four scenarios above |
| `basePath` | `/` | Mount prefix, e.g. `/app/`. Does not rewrite the bundles. |
| `spa` | `false` | Fall back to index.html for extensionless document navigations only |
| `assetMaxAge` | `0` | Seconds to cache non-HTML assets. Zero sends `no-store`. HTML always uses `no-store`. |
| `port` | `0` | An isolated OS-assigned port on 127.0.0.1. Leave unset for parallel tests. |

The handle exposes `origin`, `url` (including the mount), `activeBuild`, one `swap()`, `report()` and idempotent `close()`. The fixture closes automatically. In-flight requests finish on the release that accepted them.

## Scope

- Use trusted, immutable static build outputs. OldTab skips hidden files and symlinks. It has no backend, CDN, proxy, SSR or service-worker simulator.
- Browser caches, service workers, prefetching and Playwright routing can prevent requests from reaching the server. Check the log before drawing conclusions. A missing request is different from a returned 404.
- Recovery belongs to the app. The demo resumes a read-only preview. Never blindly replay a purchase or another write.
- This is a local test server. It supports GET and HEAD, and does not implement HTTP ranges, production redirects or response compression.

[Development and contribution guide](CONTRIBUTING.md) · [Vite lazy-load failure example](https://github.com/vitejs/vite/issues/11804) · [Vite loading-error handling](https://vite.dev/guide/build.html#load-error-handling)
