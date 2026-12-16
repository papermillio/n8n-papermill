import {
	NodeHelpers,
	traverseNodeParameters,
	type FromAIArgument,
	type INode,
	type INodeParameters,
} from 'n8n-workflow';
import { describe, expect, it } from 'vitest';
import { Papermill } from '../nodes/Papermill/Papermill.node';
import { defaultInvoice } from '../nodes/Papermill/invoicePayload';
import { AI_INVOICE_DATA_DESCRIPTION } from '../nodes/Papermill/parameters';

const ITEM_FIELDS = ['name', 'description', 'price', 'quantity'];

// n8n registers a node usable as a tool a second time, under its name plus "Tool".
function parametersAsSaved(asTool: boolean): INodeParameters {
	const base = new Papermill().description;
	const description = { ...base, name: asTool ? `${base.name}Tool` : base.name };
	const node: INode = {
		id: 'node',
		name: 'Papermill',
		type: description.name,
		typeVersion: 1,
		position: [0, 0],
		parameters: {},
	};
	return (
		NodeHelpers.getNodeParameters(description.properties, {}, true, false, node, description) ?? {}
	);
}

function fromAiArguments(parameters: INodeParameters): FromAIArgument[] {
	const collected: FromAIArgument[] = [];
	traverseNodeParameters(parameters, collected);
	return collected;
}

function fieldNames(value: unknown): string[] {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
	return Object.entries(value).flatMap(([key, child]) => [key, ...fieldNames(child)]);
}

describe('Papermill node as an AI Agent tool', () => {
	it('asks the model for Invoice Data with the field list, without the ✨ button', () => {
		const parameters = parametersAsSaved(true);

		expect(fromAiArguments(parameters)).toStrictEqual([
			{
				key: 'Invoice_Data',
				description: AI_INVOICE_DATA_DESCRIPTION,
				type: 'json',
				defaultValue: undefined,
			},
		]);
	});

	it('keeps the example invoice in Invoice Data outside tool mode', () => {
		const parameters = parametersAsSaved(false);

		expect(fromAiArguments(parameters)).toStrictEqual([]);
		expect(JSON.parse(String(parameters.invoiceData))).toMatchObject({
			company: '',
			items: [{ name: 'Item' }],
		});
	});

	it('names every invoice and item field in what the model is told', () => {
		const fields = [...fieldNames(defaultInvoice()), ...ITEM_FIELDS];

		const missing = fields.filter((field) => !AI_INVOICE_DATA_DESCRIPTION.includes(field));

		expect(missing).toStrictEqual([]);
	});

	it('outputs a download link by default, since an AI Agent never receives binary data', () => {
		const parameters = parametersAsSaved(true);

		expect(parameters.output).toBe('link');
		expect(parameters).not.toHaveProperty('binaryPropertyName');
	});

	it('outputs the PDF file by default outside tool mode', () => {
		const parameters = parametersAsSaved(false);

		expect(parameters.output).toBe('pdf');
		expect(parameters.binaryPropertyName).toBe('data');
	});
});
