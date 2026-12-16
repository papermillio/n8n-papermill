import type {
	IExecuteFunctions,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { papermillParameters } from './parameters';
import { papermillError } from './errors';
import { buildInvoicePayload, parseInvoiceData } from './invoicePayload';
import {
	API_KEY_AUTH,
	type AuthMode,
	buildRenderRequest,
	LEGACY_PUBLIC_KEY_AUTH,
	LINK_OUTPUT,
	type Output,
	PDF_OUTPUT,
	PUBLIC_KEY_AUTH,
	readPdf,
	readPdfLink,
} from './request';

const PDF_FILE_NAME = 'invoice.pdf';
const PDF_MIME_TYPE = 'application/pdf';

export class Papermill implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Papermill',
		name: 'papermill',
		icon: { light: 'file:../../icons/papermill.svg', dark: 'file:../../icons/papermill.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Create PDF documents with Papermill',
		defaults: {
			name: 'Papermill',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'papermillApi',
				required: true,
				displayOptions: { show: { authentication: [API_KEY_AUTH] } },
			},
		],
		properties: papermillParameters,
		usableAsTool: true,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const results: INodeExecutionData[] = [];
		const itemCount = this.getInputData().length;

		for (let itemIndex = 0; itemIndex < itemCount; itemIndex++) {
			try {
				results.push(await createInvoice(this, itemIndex));
			} catch (error) {
				if (this.continueOnFail()) {
					results.push({ json: { error: error.message }, pairedItem: { item: itemIndex } });
					continue;
				}
				throw error instanceof NodeApiError
					? error
					: new NodeOperationError(this.getNode(), error, { itemIndex });
			}
		}

		return [results];
	}
}

async function createInvoice(
	context: IExecuteFunctions,
	itemIndex: number,
): Promise<INodeExecutionData> {
	const authMode = readAuthMode(context, itemIndex);
	const output = readOutput(context, itemIndex);
	if (output === LINK_OUTPUT && authMode === PUBLIC_KEY_AUTH) {
		throw new NodeOperationError(context.getNode(), 'A download link needs a Papermill API key', {
			itemIndex,
			description:
				"Set 'Authentication' to 'Papermill API Key', or set 'Output' to 'PDF File' to render with the public key.",
		});
	}
	const invoice = buildInvoicePayload(
		parseInvoiceData(context.getNodeParameter('invoiceData', itemIndex)),
	);
	const request = buildRenderRequest(invoice, authMode, output);

	const response = await send(context, request, authMode, itemIndex);
	const isSuccess = response.statusCode >= 200 && response.statusCode < 300;
	if (!isSuccess) {
		throw papermillError(context.getNode(), response, {
			authMode,
			itemIndex,
			itemCount: context.getInputData().length,
		});
	}

	if (output === LINK_OUTPUT) {
		const { url, expiresAt } = readPdfLink(response.body);
		return { json: { fileName: PDF_FILE_NAME, url, expiresAt }, pairedItem: { item: itemIndex } };
	}

	const outputField = String(context.getNodeParameter('binaryPropertyName', itemIndex));
	const pdf = await context.helpers.prepareBinaryData(
		readPdf(response.body),
		PDF_FILE_NAME,
		PDF_MIME_TYPE,
	);
	// An AI Agent receives only the json, and n8n reports a tool result with binary and empty json as an error.
	const { fileName, mimeType, fileSize } = pdf;
	return {
		json: { fileName, mimeType, fileSize },
		binary: { [outputField]: pdf },
		pairedItem: { item: itemIndex },
	};
}

async function send(
	context: IExecuteFunctions,
	request: IHttpRequestOptions,
	authMode: AuthMode,
	itemIndex: number,
): Promise<IN8nHttpFullResponse> {
	try {
		if (authMode === API_KEY_AUTH) {
			return await context.helpers.httpRequestWithAuthentication.call(
				context,
				'papermillApi',
				request,
			);
		}
		return await context.helpers.httpRequest(request);
	} catch (error) {
		throw new NodeApiError(context.getNode(), error, { itemIndex });
	}
}

function readAuthMode(context: IExecuteFunctions, itemIndex: number): AuthMode {
	const value = context.getNodeParameter('authentication', itemIndex);
	if (value === PUBLIC_KEY_AUTH || value === API_KEY_AUTH) return value;
	if (value === LEGACY_PUBLIC_KEY_AUTH) return PUBLIC_KEY_AUTH;
	throw new NodeOperationError(context.getNode(), `Unknown authentication "${String(value)}"`, {
		itemIndex,
	});
}

/** Workflows saved before the Output option existed have no value for it and render a PDF file. */
function readOutput(context: IExecuteFunctions, itemIndex: number): Output {
	const value = context.getNodeParameter('output', itemIndex, PDF_OUTPUT);
	if (value === PDF_OUTPUT || value === LINK_OUTPUT) return value;
	throw new NodeOperationError(context.getNode(), `Unknown output "${String(value)}"`, {
		itemIndex,
	});
}
