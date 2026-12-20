# Contributing to Selfmade

Thanks for helping. Selfmade is used by one person or a small studio to run their whole client side. Changes that keep each client's portal clear, and the money exactly right, are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install from npm: Selfmade uses only what comes with Node.

```bash
npm run dev     # the app at http://localhost:8080
npm test        # run the tests (they use a pretend Stripe)
npm run build   # after changing anything in src/ that the app uses, update site/shared/engine.js
```

How it fits together:

| Path | What it does |
| --- | --- |
| `server.mjs` | The HTTP routes: the app, its API, files and the client portal. |
| `src/store.js` | Clients, proposals, projects, time, invoices and settings, kept in the data folder. |
| `src/api.js` | The app's API calls. The server and the demo both use it. |
| `src/money.js` | Totals, tax and rounding in whole cents. Also used by the app. |
| `src/portal.js` | The client portal pages. |
| `src/stripe.js` | Card payments through your own Stripe account. |
| `src/reports.js` | Income by month, what's owed and hours by project. |
| `site/app/` | The app. Also the demo. |
| `site/shared/engine.js` | `src/` joined for the browser by `scripts/build-engine.mjs`. Don't edit it by hand. |
| `test/` | Tests using Node's built-in test runner and a pretend Stripe. |

## Guidelines

- **Clients see only what you share.** The portal shows a client their own proposals, invoices and the tasks and files you choose. A change here needs a test.
- **The money is exact.** Amounts are whole cents. Totals, tax and rounding changes need a test.
- **Your Stripe, your money.** Card payments go straight to your Stripe account. Selfmade never holds money or card details.
- **No dependencies.** The server uses only Node; the pages use only the browser.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [GNU Affero General Public Licence, version 3](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
