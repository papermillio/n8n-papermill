import { FROM_AI_AUTO_GENERATED_MARKER, type INodeProperties } from 'n8n-workflow';
import { defaultInvoice } from './invoicePayload';
import {
	API_KEY_AUTH,
	LINK_OUTPUT,
	PDF_OUTPUT,
	PUBLIC_KEY_AUTH,
	PUBLIC_RENDERS_PER_MINUTE,
} from './request';

const EXAMPLE_INVOICE_DATA = {
	...defaultInvoice(),
	items: [{ name: 'Item', description: '', price: 0, quantity: 1 }],
};

const showForCreateInvoice = { show: { resource: ['invoice'], operation: ['create'] } };

/**
 * What an AI Agent is told about Invoice Data when the node is its tool. The model sees no other
 * description of the fields, so this must name every one.
 */
export const AI_INVOICE_DATA_DESCRIPTION =
	'An invoice as a JSON object. Use only these field names: company, contactName, phone, email, url, address, date (as text, e.g. "14 December 2026"), recipient {name, position, address}, account {name, sortcode, accountnumber}, currency (a symbol, e.g. "£"), taxRate (a fraction, e.g. 0.2 for 20%), terms, and items: an array of {name, description, price, quantity}. Leave out subtotal, tax and total: Papermill calculates them.';

const OUTPUT_OPTIONS = [
	{
		name: 'PDF File',
		value: PDF_OUTPUT,
		description: 'Output the PDF as binary data for the next node',
	},
	{
		name: 'Download Link',
		value: LINK_OUTPUT,
		description:
			'Output a link that downloads the PDF for a limited time. Needs a Papermill API key. Use it when the next step cannot take a file, such as an AI Agent.',
	},
];

const INVOICE_DATA_HINT =
	'The invoice as JSON. Text fields left out print empty; currency defaults to £ and taxRate to 0. Each item needs a name, price and quantity; its total defaults to price × quantity. Subtotal, tax and total are calculated unless you set them.';

export const papermillParameters: INodeProperties[] = [
	{
		displayName: 'Authentication',
		name: 'authentication',
		type: 'options',
		options: [
			{
				name: 'Public Key',
				value: PUBLIC_KEY_AUTH,
				description: `No account needed. Each PDF carries a small "Created with Papermill" mark, and renders are limited to ${PUBLIC_RENDERS_PER_MINUTE} per minute.`,
			},
			{
				name: 'Papermill API Key',
				value: API_KEY_AUTH,
				description: 'Render with your own Papermill account; your plan decides the mark',
			},
		],
		default: PUBLIC_KEY_AUTH,
	},
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [{ name: 'Invoice', value: 'invoice' }],
		default: 'invoice',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['invoice'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Create invoice',
				description: 'Render an invoice PDF from invoice data',
			},
		],
		default: 'create',
	},
	{
		displayName: 'Invoice Data',
		name: 'invoiceData',
		type: 'json',
		default: JSON.stringify(EXAMPLE_INVOICE_DATA, null, 2),
		required: true,
		description: INVOICE_DATA_HINT,
		displayOptions: { show: { ...showForCreateInvoice.show, '@tool': [false] } },
	},
	{
		displayName: 'Invoice Data',
		name: 'invoiceData',
		type: 'json',
		default: `={{ ${FROM_AI_AUTO_GENERATED_MARKER} $fromAI('Invoice_Data', \`${AI_INVOICE_DATA_DESCRIPTION}\`, 'json') }}`,
		required: true,
		description: INVOICE_DATA_HINT,
		displayOptions: { show: { ...showForCreateInvoice.show, '@tool': [true] } },
	},
	// An AI Agent never receives binary data, so a tool defaults to the link.
	{
		displayName: 'Output',
		name: 'output',
		type: 'options',
		options: OUTPUT_OPTIONS,
		default: PDF_OUTPUT,
		displayOptions: { show: { ...showForCreateInvoice.show, '@tool': [false] } },
	},
	{
		displayName: 'Output',
		name: 'output',
		type: 'options',
		options: OUTPUT_OPTIONS,
		default: LINK_OUTPUT,
		displayOptions: { show: { ...showForCreateInvoice.show, '@tool': [true] } },
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: { show: { ...showForCreateInvoice.show, output: [PDF_OUTPUT] } },
		hint: 'The name of the output binary field to put the PDF in',
	},
];
