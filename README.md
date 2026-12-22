# Papermill for n8n

This n8n node turns invoice data into a PDF invoice with [Papermill](https://papermill.io). Send it the invoice as JSON and you get the PDF back as a file, ready to email, store or upload in the next step of your workflow.

You don't need an account to start: by default the node renders without an API key, with the limits described under [Authentication](#authentication). That mode is for trying Papermill out; for real invoices, create an account and use your own API key.

## Install

Papermill is a verified community node, so you can add it from the canvas on n8n Cloud and on self-hosted n8n:

1. On the canvas, open the nodes panel with **+** or by pressing <kbd>N</kbd>.
2. Search for `Papermill`. The node appears under **More from the community**.
3. Select **Papermill**, then select **Install**.

Only the instance owner or an admin can install it. If the search finds nothing, check that verified community nodes are turned on: on n8n Cloud, the owner turns on **Verified community nodes** under **Instance settings** in the [Cloud console](https://app.n8n.cloud), then saves and restarts the instance. On self-hosted n8n, make sure neither `N8N_COMMUNITY_PACKAGES_ENABLED` nor `N8N_VERIFIED_PACKAGES_ENABLED` is set to `false`.

You can also install the npm package `@papermill/n8n-nodes-papermill` by name. n8n's [community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/) has the details.

## Create an invoice

1. Add the **Papermill** node to a workflow and choose **Invoice → Create**.
2. Put your invoice in **Invoice Data**. You can type it in, or map values from earlier nodes with expressions.
3. Run the node. The PDF comes out in the item's binary field `data`, as `invoice.pdf`. You can change the field name with **Put Output File in Field**.

To get a link instead of the file, set **Output** to **Download Link**. The item's JSON then holds `url`, which downloads the PDF, and `expiresAt`, the time the link stops working (an hour after the render by default). Anyone with the link can download the PDF until then, so save the file somewhere of your own if you need it for longer. A link needs a Papermill API key.

A minimal invoice:

```json
{
	"company": "Acme Co",
	"date": "10 December 2026",
	"recipient": { "name": "Sam Lee", "address": "2 Market Square, Leeds, LS1 1AA" },
	"currency": "£",
	"taxRate": 0.2,
	"items": [
		{ "name": "Website design", "price": 1200, "quantity": 1 },
		{ "name": "Hosting", "price": 25, "quantity": 12 }
	]
}
```

Each item's total, the subtotal, the tax and the amount due are worked out for you. Text fields you leave out print empty; `currency` defaults to £ and `taxRate` to 0.

## Example workflow

[`examples/invoice-to-email.json`](examples/invoice-to-email.json) renders an invoice and emails it. To try it, copy the file's contents and paste them onto an n8n canvas, or use **Import from File** in the workflow menu. It has three nodes:

1. **Manual Trigger** starts the workflow.
2. **Papermill**, set to **Invoice → Create** with no authentication, renders the invoice into the binary field `data`.
3. **Send Email** attaches that file: its **Attachments (File)** option is set to `data`. Choose your SMTP credential and the addresses before you run it.

## Authentication

Choose a mode with the node's **Authentication** setting.

**None** is the default. It needs no account and no credential. Each page carries a small "Created with Papermill" mark, and you can render **3 invoices per minute** from each IP address. Each render can have up to 100 items and 64 KB of invoice data. On n8n Cloud, many workflows can share one IP address, so you may reach the rate limit sooner. If you do, wait a minute or switch to an API key.

The node renders its input items one after another, so a run of more than 3 items can't finish without an API key: the first 3 invoices render and the 4th is refused. For a longer run, use an API key, or put the node inside a **Loop Over Items** node with a batch size of 3, followed by a **Wait** of 60 seconds or more.

**Papermill API Key** renders with your own Papermill account, without that limit. Your plan decides whether the mark appears. Create a key on the API Keys page of your [Papermill account](https://papermill.io), then add it to a **Papermill API** credential in n8n.

## Use from an AI Agent

An n8n AI Agent can call the node as a tool. An agent never receives files from its tools, so as a tool the node's **Output** defaults to **Download Link**: the agent gets a link it can give the user, and when it expires. The agent is told every invoice field, so Invoice Data is filled in by the model without the ✨ button.

A link needs a Papermill API key. Without one, the tool call fails with a message asking for it; set **Output** to **PDF File** to render without a key, in which case the agent gets only the file's name, type and size. Each call spends a render.

## Invoice fields

| Field                                  | Type                           | Notes                                                            |
| -------------------------------------- | ------------------------------ | ---------------------------------------------------------------- |
| `company`                              | text, up to 50 characters      | Your company, under From                                         |
| `contactName`                          | text, up to 22 characters      | Your name, above your company                                    |
| `phone`                                | text, up to 30 characters      | In the footer of every page                                      |
| `email`                                | text, up to 60 characters      | In the footer of every page                                      |
| `url`                                  | text, up to 50 characters      | Your website, under From                                         |
| `address`                              | text, up to 120 characters     | Your address, at the foot of every page                          |
| `date`                                 | text, up to 30 characters      | Printed exactly as typed                                         |
| `recipient.name`, `recipient.position` | text, up to 50 characters each | Bill to                                                          |
| `recipient.address`                    | text, up to 100 characters     | Bill to                                                          |
| `account.name`                         | text, up to 50 characters      | Payment details                                                  |
| `account.sortcode`                     | text, up to 20 characters      | Sort code or routing number                                      |
| `account.accountnumber`                | text, up to 34 characters      | Account number or IBAN                                           |
| `currency`                             | text, up to 3 characters       | The symbol before every amount; `£` if left out                  |
| `taxRate`                              | number from 0 to 1             | `0.2` means 20%; `0` if left out                                 |
| `terms`                                | text, up to 500 characters     | Small print in the footer                                        |
| `items`                                | list of items                  | The rows of the items table; long lists continue onto more pages |
| `subtotal`, `tax`, `total`             | number                         | Calculated for you; set one only to print your own figure        |

Each item has:

| Field         | Type                       | Notes                        |
| ------------- | -------------------------- | ---------------------------- |
| `name`        | text, 1 to 80 characters   | Required                     |
| `description` | text, up to 300 characters | Printed under the name       |
| `price`       | number                     | Required; the unit price     |
| `quantity`    | number                     | Required                     |
| `total`       | number                     | Price × quantity if left out |

The number fields (`price`, `quantity`, `total`, `taxRate`, `subtotal` and `tax`) also accept a plain decimal string such as `"12.50"`, which is sent as a number. Other text, such as `"£5"` or `"1,200"`, is sent unchanged, and Papermill rejects it.

When a value breaks one of these rules, Papermill rejects the invoice and the node shows Papermill's message. For example: `Schema validation failed: An item name cannot be empty.` If you turn on the node's **Continue On Fail** setting, the message goes into the item's `error` field instead and the workflow continues.

## Help

- Bugs and feature requests: [GitHub Issues](https://github.com/papermillio/n8n-papermill/issues).
- Security vulnerabilities: follow [SECURITY.md](.github/SECURITY.md). Don't open a public issue.
- Your Papermill account, plan or API keys: email [support@papermill.io](mailto:support@papermill.io).

## Compatibility

The node uses n8n's community node API version 1 (`n8nNodesApiVersion: 1`) and needs Node.js 20.19 or later.

## Development

[CONTRIBUTING.md](CONTRIBUTING.md) covers setting up, running the checks and releasing. The code is in `nodes/Papermill/`:

- `Papermill.node.ts` is the node itself.
- `parameters.ts` holds the settings shown in n8n.
- `invoicePayload.ts` builds the invoice that is sent.
- `request.ts` builds the API request.
- `errors.ts` turns a failed response into the message the user sees.

The credential is in `credentials/PapermillApi.credentials.ts`.

## License

[MIT](LICENSE.md)
