import type {
	IBinaryData,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	INode,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';
import { PapermillApi } from '../credentials/PapermillApi.credentials';
import { Papermill } from '../nodes/Papermill/Papermill.node';
import { papermillParameters } from '../nodes/Papermill/parameters';
import { PAPERMILL_PUBLIC_ACCESS, PAPERMILL_API, USER_AGENT } from '../nodes/Papermill/request';
import packageJson from '../package.json';

const PDF = Buffer.from('%PDF-1.7 test');
const INVOICE = { company: 'Acme Co', items: [{ name: 'Design', price: 25, quantity: 3 }] };
const OUTPUT_FIELD = 'invoicePdf';
/** Papermill's 429 for public-key renders over the limit, as its API sends it. */
const PUBLIC_KEY_RATE_LIMIT_BODY = {
	statusCode: 429,
	error: 'Too Many Requests',
	message:
		'Renders with a public API key are limited to 3 requests per minute. Provide a personal API key to remove this limit. Sign up for a free account to get a personal API key.',
	data: { code: 'ERR_RATE_LIMITED' },
};
const RETRY_AFTER_SECONDS = '60';
const SCHEMA_REJECTION_MESSAGE = 'Schema validation failed: An item name cannot be empty.';
/** Papermill's 400 for an invoice its template schema rejects, as its API sends it. */
const SCHEMA_REJECTION_BODY = {
	statusCode: 400,
	message: SCHEMA_REJECTION_MESSAGE,
	timestamp: '2026-12-11T10:00:00.000Z',
};

interface InputItem {
	invoiceData: string;
	/** What the request for this item returns, or the network error it fails with. */
	response: IN8nHttpFullResponse | Error;
}

/** Papermill's answer to `output=link`, as its API sends it. */
const PDF_LINK = {
	url: 'https://api.papermill.io/v2/documents/doc-id/doc-token?download=1',
	expiresAt: '2026-12-16T17:00:00.000Z',
};

interface Setup {
	authentication?: string;
	/** Absent as in a workflow saved before the Output option existed. */
	output?: string;
	invoiceData?: string;
	response?: IN8nHttpFullResponse | Error;
	/** Several input items; replaces `invoiceData` and `response`. */
	inputItems?: InputItem[];
	continueOnFail?: boolean;
}

const authenticationField = papermillParameters.find(({ name }) => name === 'authentication');

function pdfResponse(): IN8nHttpFullResponse {
	return { statusCode: 200, headers: { 'content-type': 'application/pdf' }, body: PDF };
}

function linkResponse(): IN8nHttpFullResponse {
	return {
		statusCode: 200,
		headers: { 'content-type': 'application/json; charset=utf-8' },
		body: Buffer.from(JSON.stringify(PDF_LINK)),
	};
}

function errorResponse(statusCode: number, body: IDataObject, headers: IDataObject = {}) {
	return { statusCode, headers, body: Buffer.from(JSON.stringify(body)) };
}

function setUp({
	authentication = String(authenticationField?.default),
	output,
	invoiceData = JSON.stringify(INVOICE),
	response = pdfResponse(),
	inputItems = [{ invoiceData, response }],
	continueOnFail = false,
}: Setup = {}) {
	const parameters: Record<string, string> = {
		authentication,
		binaryPropertyName: OUTPUT_FIELD,
	};
	if (output !== undefined) parameters.output = output;
	let requestCount = 0;
	const send = async (): Promise<IN8nHttpFullResponse> => {
		const itemResponse = inputItems[requestCount].response;
		requestCount++;
		if (itemResponse instanceof Error) throw itemResponse;
		return itemResponse;
	};
	const httpRequest = vi.fn<(request: IHttpRequestOptions) => Promise<IN8nHttpFullResponse>>(() =>
		send(),
	);
	const httpRequestWithAuthentication =
		vi.fn<(credentialsType: string, request: IHttpRequestOptions) => Promise<IN8nHttpFullResponse>>(
			send,
		);
	const prepareBinaryData = vi.fn(
		async (data: Buffer, fileName?: string, mimeType?: string): Promise<IBinaryData> => ({
			data: data.toString('base64'),
			fileName,
			mimeType: mimeType ?? '',
			fileSize: `${data.length} B`,
		}),
	);
	const context = mock<IExecuteFunctions>({
		getInputData: () => inputItems.map(() => ({ json: {} })),
		getNode: () =>
			mock<INode>({ name: 'Papermill', type: '@papermill/n8n-nodes-papermill.papermill' }),
		continueOnFail: () => continueOnFail,
		helpers: { httpRequest, httpRequestWithAuthentication, prepareBinaryData },
	});
	context.getNodeParameter.mockImplementation(
		(name: string, itemIndex: number, fallback?: unknown) =>
			name === 'invoiceData' ? inputItems[itemIndex].invoiceData : (parameters[name] ?? fallback),
	);
	return { context, httpRequest, httpRequestWithAuthentication, prepareBinaryData };
}

async function run(context: IExecuteFunctions) {
	return await new Papermill().execute.call(context);
}

async function runExpectingError(context: IExecuteFunctions): Promise<unknown> {
	try {
		await run(context);
	} catch (error) {
		return error;
	}
	throw new Error('Expected the node to throw');
}

describe('Papermill node, Invoice: Create', () => {
	it('renders with the public key and no credential by default', async () => {
		const { context, httpRequest, httpRequestWithAuthentication } = setUp();

		await run(context);

		expect(httpRequest).toHaveBeenCalledTimes(1);
		const [request] = httpRequest.mock.calls[0];
		expect(request.method).toBe('POST');
		expect(request.url).toBe(`${PAPERMILL_API}/v2/pdf`);
		expect(request.qs).toStrictEqual({
			template: 'papermill-modern-invoice',
			key: PAPERMILL_PUBLIC_ACCESS,
		});
		expect(request.headers).not.toHaveProperty('x-api-key');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('asks n8n for the full response as bytes, without throwing on errors or following redirects', async () => {
		const { context, httpRequest } = setUp();

		await run(context);

		expect(httpRequest.mock.calls[0][0]).toMatchObject({
			encoding: 'arraybuffer',
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
			disableFollowRedirect: true,
			headers: { Accept: 'application/pdf, application/json', 'User-Agent': USER_AGENT },
		});
	});

	it('renders a workflow saved with the legacy publicKey value with the public key', async () => {
		const { context, httpRequest, httpRequestWithAuthentication } = setUp({
			authentication: 'publicKey',
		});

		await run(context);

		const [request] = httpRequest.mock.calls[0];
		expect(request.qs).toMatchObject({ key: PAPERMILL_PUBLIC_ACCESS });
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	// n8n's editor hides a field named `authentication` unless one of its options has the value `none`.
	it('offers the public key as the "none" option, so the n8n editor shows the Authentication field', () => {
		const optionValues = authenticationField?.options?.map((option) =>
			'value' in option ? option.value : undefined,
		);

		expect(authenticationField?.default).toBe('none');
		expect(optionValues).toContain('none');
	});

	it('names the package and its version in the User-Agent', () => {
		expect(USER_AGENT).toBe(`${packageJson.name}/${packageJson.version}`);
	});

	it('is offered to AI Agents', () => {
		expect(new Papermill().description.usableAsTool).toBe(true);
	});

	it("outputs the PDF's details as JSON, since an AI Agent rejects a result with only binary data", async () => {
		const { context } = setUp();

		const [[item]] = await run(context);

		expect(item.json).toStrictEqual({
			fileName: 'invoice.pdf',
			mimeType: 'application/pdf',
			fileSize: `${PDF.length} B`,
		});
	});

	it('sends the filled invoice as a JSON body', async () => {
		const { context, httpRequest } = setUp();

		await run(context);

		const [request] = httpRequest.mock.calls[0];
		expect(request.headers).toMatchObject({ 'Content-Type': 'application/json' });
		expect(typeof request.body).toBe('string');
		const body: unknown = JSON.parse(String(request.body));
		expect(body).toMatchObject({
			company: 'Acme Co',
			account: { name: '', sortcode: '', accountnumber: '' },
			items: [{ name: 'Design', price: 25, quantity: 3, total: 75 }],
		});
	});

	it('renders with the Papermill API credential and no public key in API key mode', async () => {
		const { context, httpRequest, httpRequestWithAuthentication } = setUp({
			authentication: 'apiKey',
		});

		await run(context);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		const [credentialsType, request] = httpRequestWithAuthentication.mock.calls[0];
		expect(credentialsType).toBe('papermillApi');
		expect(request.qs).toStrictEqual({ template: 'papermill-modern-invoice' });
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('outputs the PDF in the chosen binary field', async () => {
		const { context, prepareBinaryData } = setUp();

		const [[item]] = await run(context);

		expect(prepareBinaryData).toHaveBeenCalledWith(PDF, 'invoice.pdf', 'application/pdf');
		expect(item.binary?.[OUTPUT_FIELD]).toStrictEqual({
			data: PDF.toString('base64'),
			fileName: 'invoice.pdf',
			mimeType: 'application/pdf',
			fileSize: `${PDF.length} B`,
		});
		expect(item.pairedItem).toStrictEqual({ item: 0 });
	});

	it("raises Papermill's message for a rejected invoice", async () => {
		const { context } = setUp({ response: errorResponse(400, SCHEMA_REJECTION_BODY) });

		const error = await runExpectingError(context);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error).toMatchObject({ message: SCHEMA_REJECTION_MESSAGE, httpCode: '400' });
	});

	it('tells the user to wait or switch to an API key when rate limited', async () => {
		const { context } = setUp({
			response: errorResponse(429, PUBLIC_KEY_RATE_LIMIT_BODY, {
				'retry-after': RETRY_AFTER_SECONDS,
			}),
		});

		const error = await runExpectingError(context);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error).toMatchObject({
			message: PUBLIC_KEY_RATE_LIMIT_BODY.message,
			httpCode: '429',
			description: `Wait ${RETRY_AFTER_SECONDS} seconds and run the node again, or set 'Authentication' to 'Papermill API Key' to render without the public key's limit.`,
		});
	});

	it('explains that a run of more items than the public key allows per minute cannot finish', async () => {
		const rendered = { invoiceData: JSON.stringify(INVOICE), response: pdfResponse() };
		const { context } = setUp({
			inputItems: [
				rendered,
				rendered,
				rendered,
				{
					invoiceData: JSON.stringify(INVOICE),
					response: errorResponse(429, PUBLIC_KEY_RATE_LIMIT_BODY, {
						'retry-after': RETRY_AFTER_SECONDS,
					}),
				},
			],
		});

		const error = await runExpectingError(context);

		expect(error).toMatchObject({
			context: { itemIndex: 3 },
			description:
				"The public key renders at most 3 invoices per minute, so a run of 4 items can't finish with it. Set 'Authentication' to 'Papermill API Key', or put this node inside a Loop Over Items with a batch size of 3, followed by a Wait of 60 seconds or more.",
		});
	});

	it('does not suggest an API key when an API key render is rate limited', async () => {
		const { context } = setUp({
			authentication: 'apiKey',
			response: errorResponse(429, { message: 'Too many requests' }),
		});

		const error = await runExpectingError(context);

		expect(error).toMatchObject({ description: 'Wait a minute and run the node again.' });
	});

	it('tells the user to check the credential when Papermill rejects the API key', async () => {
		const { context } = setUp({
			authentication: 'apiKey',
			response: errorResponse(401, { statusCode: 401, message: 'Invalid API key' }),
		});

		const error = await runExpectingError(context);

		expect(error).toMatchObject({
			message: 'Invalid API key',
			httpCode: '401',
			description:
				"Check the API key in the node's 'Papermill API' credential, or create a new key on the API Keys page of your Papermill account.",
		});
	});

	it('does not point at a credential when a public-key render is unauthorized', async () => {
		const { context } = setUp({
			response: errorResponse(401, { statusCode: 401, message: 'Invalid API key' }),
		});

		const error = await runExpectingError(context);

		expect(error).toMatchObject({ httpCode: '401', description: undefined });
	});

	it('reports the HTTP status when the error response is not JSON', async () => {
		const { context } = setUp({
			response: { statusCode: 502, headers: {}, body: Buffer.from('<html>Bad Gateway</html>') },
		});

		const error = await runExpectingError(context);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error).toMatchObject({ message: 'Papermill responded with HTTP 502', httpCode: '502' });
	});

	it.each([302, 307])(
		'reports a redirect (HTTP %s) as an error without following it',
		async (statusCode) => {
			const { context, httpRequest } = setUp({
				response: {
					statusCode,
					headers: { location: 'https://elsewhere.example' },
					body: Buffer.from(''),
				},
			});

			const error = await runExpectingError(context);

			expect(error).toBeInstanceOf(NodeApiError);
			expect(error).toMatchObject({
				message: `Papermill redirected the request (HTTP ${statusCode}), which this node does not follow`,
				httpCode: String(statusCode),
			});
			expect(httpRequest).toHaveBeenCalledTimes(1);
		},
	);

	it('reports an informational status as an error', async () => {
		const { context } = setUp({ response: { statusCode: 102, headers: {}, body: PDF } });

		const error = await runExpectingError(context);

		expect(error).toMatchObject({ message: 'Papermill responded with HTTP 102', httpCode: '102' });
	});

	it('rejects a successful response whose body is not a PDF', async () => {
		const { context } = setUp({
			response: {
				statusCode: 200,
				headers: { 'content-type': 'application/json' },
				body: Buffer.from(JSON.stringify({ message: 'ok' })),
			},
		});

		const error = await runExpectingError(context);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error).toMatchObject({ message: 'Papermill returned a response that is not a PDF' });
	});

	it('rejects an unknown authentication value', async () => {
		const { context, httpRequest } = setUp({ authentication: 'basic' });

		const error = await runExpectingError(context);

		expect(error).toMatchObject({ message: 'Unknown authentication "basic"' });
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it.each([
		[
			'a rejected invoice',
			{ invoiceData: JSON.stringify(INVOICE), response: errorResponse(400, SCHEMA_REJECTION_BODY) },
		],
		['invalid Invoice Data', { invoiceData: '{company', response: pdfResponse() }],
		[
			'a network failure',
			{ invoiceData: JSON.stringify(INVOICE), response: new Error('connect ECONNREFUSED') },
		],
	])('points the error at the failing item for %s', async (_case, failingItem) => {
		const { context } = setUp({
			inputItems: [{ invoiceData: JSON.stringify(INVOICE), response: pdfResponse() }, failingItem],
		});

		const error = await runExpectingError(context);

		expect(error).toMatchObject({ context: { itemIndex: 1 } });
	});

	it('reports a network failure as an API error', async () => {
		const { context } = setUp({ response: new Error('connect ECONNREFUSED') });

		const error = await runExpectingError(context);

		expect(error).toBeInstanceOf(NodeApiError);
	});

	it('rejects Invoice Data that is not JSON before calling Papermill', async () => {
		const { context, httpRequest } = setUp({ invoiceData: '{company' });

		const error = await runExpectingError(context);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('outputs the error on the item when continue on fail is on', async () => {
		const { context } = setUp({
			response: errorResponse(400, SCHEMA_REJECTION_BODY),
			continueOnFail: true,
		});

		const [[item]] = await run(context);

		expect(item).toStrictEqual({
			json: { error: SCHEMA_REJECTION_MESSAGE },
			pairedItem: { item: 0 },
		});
	});

	it('renders each input item and keeps going after one fails', async () => {
		const firstInvoice = { company: 'First Co' };
		const secondInvoice = { company: 'Second Co', items: [{ name: '', price: 1, quantity: 1 }] };
		const thirdInvoice = { company: 'Third Co' };
		const { context, httpRequest } = setUp({
			inputItems: [
				{ invoiceData: JSON.stringify(firstInvoice), response: pdfResponse() },
				{
					invoiceData: JSON.stringify(secondInvoice),
					response: errorResponse(400, SCHEMA_REJECTION_BODY),
				},
				{ invoiceData: JSON.stringify(thirdInvoice), response: pdfResponse() },
			],
			continueOnFail: true,
		});

		const [output] = await run(context);

		const sentBodies = httpRequest.mock.calls.map(([request]) => JSON.parse(String(request.body)));
		expect(sentBodies).toMatchObject([firstInvoice, secondInvoice, thirdInvoice]);
		expect(output.map((item) => item.pairedItem)).toStrictEqual([
			{ item: 0 },
			{ item: 1 },
			{ item: 2 },
		]);
		expect(output[0].binary?.[OUTPUT_FIELD]).toMatchObject({ fileName: 'invoice.pdf' });
		expect(output[1].json).toStrictEqual({ error: SCHEMA_REJECTION_MESSAGE });
		expect(output[2].binary?.[OUTPUT_FIELD]).toMatchObject({ fileName: 'invoice.pdf' });
	});
});

describe('Papermill node, Invoice: Create with a download link', () => {
	it('asks Papermill for a link with the API credential', async () => {
		const { context, httpRequestWithAuthentication } = setUp({
			authentication: 'apiKey',
			output: 'link',
			response: linkResponse(),
		});

		await run(context);

		const [, request] = httpRequestWithAuthentication.mock.calls[0];
		expect(request.qs).toStrictEqual({ template: 'papermill-modern-invoice', output: 'link' });
	});

	it('outputs the link and its expiry as JSON, with no binary data', async () => {
		const { context, prepareBinaryData } = setUp({
			authentication: 'apiKey',
			output: 'link',
			response: linkResponse(),
		});

		const [[item]] = await run(context);

		expect(item.json).toStrictEqual({ fileName: 'invoice.pdf', ...PDF_LINK });
		expect(item.binary).toBeUndefined();
		expect(prepareBinaryData).not.toHaveBeenCalled();
		expect(item.pairedItem).toStrictEqual({ item: 0 });
	});

	it('explains that a link needs an API key, without calling Papermill, when using the public key', async () => {
		const { context, httpRequest } = setUp({ output: 'link', response: linkResponse() });

		const error = await runExpectingError(context);

		expect(error).toBeInstanceOf(NodeOperationError);
		expect(error).toMatchObject({
			message: 'A download link needs a Papermill API key',
			description:
				"Set 'Authentication' to 'Papermill API Key', or set 'Output' to 'PDF File' to render with the public key.",
		});
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('rejects a successful response that is not a link', async () => {
		const { context } = setUp({
			authentication: 'apiKey',
			output: 'link',
			response: pdfResponse(),
		});

		const error = await runExpectingError(context);

		expect(error).toMatchObject({
			message: 'Papermill returned a response that is not a download link',
		});
	});

	it('renders a PDF file for a workflow saved before the Output option existed', async () => {
		const { context, httpRequest } = setUp();

		const [[item]] = await run(context);

		const [request] = httpRequest.mock.calls[0];
		expect(request.qs).not.toHaveProperty('output');
		expect(item.binary?.[OUTPUT_FIELD]).toBeDefined();
	});

	it('rejects an unknown output value', async () => {
		const { context, httpRequest } = setUp({ output: 'url' });

		const error = await runExpectingError(context);

		expect(error).toMatchObject({ message: 'Unknown output "url"' });
		expect(httpRequest).not.toHaveBeenCalled();
	});
});

describe('Papermill API credential', () => {
	it('sends the API key in the x-api-key header', () => {
		const credential = new PapermillApi();

		expect(credential.authenticate).toStrictEqual({
			type: 'generic',
			properties: { headers: { 'x-api-key': '={{$credentials.apiKey}}' } },
		});
	});
});
