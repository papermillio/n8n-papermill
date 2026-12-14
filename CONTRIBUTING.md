# Contributing

Thanks for helping improve the Papermill node for n8n. Bug reports go in [GitHub Issues](https://github.com/papermillio/n8n-papermill/issues). Security problems go through [SECURITY.md](.github/SECURITY.md), never a public issue.

## Before you start

For anything beyond a small fix, open an issue first so we can agree the approach before you write code. Pull requests go to the `main` branch.

## Set up

You need Node.js 24. CI pins it because `isolated-vm`, a dependency of the dev tooling, doesn't build on newer Node releases.

```bash
npm ci
npm run build
npm run lint
npm run typecheck
npm run test
npx --yes @n8n/scan-community-package@1.6.1 .
```

The last command runs n8n's community package scanner, which n8n uses to verify community nodes. It lints the source with inline lint suppressions ignored, so an `eslint-disable` comment won't get a rule past it. CI runs it after the build, and it must pass.

`npm run dev` starts n8n with the node loaded. It needs Docker.

## When the template gains a field

The node sends every field of the `papermill-modern-invoice` template, because Papermill fills a missing field from the template's sample invoice. `test/fixtures/papermill-modern-invoice.schema.json` is a copy of that template's schema. Papermill maintainers refresh it when the template changes. When it gains a field:

1. Update the fixture from the template's schema.
2. For an invoice field, add it and its default to `defaultInvoice()` in `nodes/Papermill/invoicePayload.ts`. The Invoice Data example in `parameters.ts` is built from it. An item field needs no default, because Papermill replaces the sample's item list whole.
3. In `test/invoicePayload.test.ts`, add its key path to `INVOICE_KEY_PATHS` or `ITEM_KEY_PATHS`, and an invoice field's default to the expected defaults.
4. Add it to the field tables in `README.md`.

A field the template calculates, like `subtotal`, stays out of `defaultInvoice()`, since a value sent for it is printed instead of the calculated figure.

## Releases (maintainers)

Releases are cut by maintainers. `.github/workflows/publish.yaml` publishes from the `stable` branch over npm trusted publishing (OIDC), with no stored npm token. It publishes only a version that isn't on npm yet.

To release a new version, bump `version` in `package.json` in a pull request to `main`, then merge `main` into `stable`.

npm trusted publishing can't create a package, so the first release is a one-time, maintainer-run bootstrap:

1. With npm ≥ 11.15.0, Node ≥ 22.14.0 and 2FA on your npm account, run `npm login`, then `npm ci`, `npm run build` and `npm stage publish --ignore-scripts --access public` from a clean checkout of `stable`. `--ignore-scripts` is needed because `prepublishOnly` refuses a local publish, and `--access public` because npm makes a scoped package private by default.
2. Approve the staged version with `npm stage approve <id>`, or on npmjs.com. The package now exists.
3. Register the trusted publisher with direct publishing allowed: `npm trust github @papermill/n8n-nodes-papermill --repo papermillio/n8n-papermill --file publish.yaml --allow-publish`. Without `--allow-publish` the configuration can only stage, and the workflow's `npm publish` fails.
4. Within 48 hours, release the next version through `stable`. An unvalidated trusted publisher configuration expires after 48 hours.
5. In the package's npm settings, require two-factor authentication and disallow tokens. This does not affect OIDC.

The bootstrap version has no provenance. Submit a version published by CI to n8n for verification.
