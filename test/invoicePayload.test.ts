import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import { papermillParameters } from '../nodes/Papermill/parameters';
import { buildInvoicePayload, parseInvoiceData } from '../nodes/Papermill/invoicePayload';
import invoiceSchema from './fixtures/papermill-modern-invoice.schema.json';

/**
 * Every field of the papermill-modern-invoice template's schema except the calculated totals.
 * `fixtures/papermill-modern-invoice.schema.json` is a copy of that schema. When the template's
 * schema changes, update the copy and this list together: a field the node does not send is
 * filled from the template's sample invoice.
 */
const INVOICE_KEY_PATHS = [
	'account',
	'account.accountnumber',
	'account.name',
	'account.sortcode',
	'address',
	'company',
	'contactName',
	'currency',
	'date',
	'email',
	'items',
	'phone',
	'recipient',
	'recipient.address',
	'recipient.name',
	'recipient.position',
	'taxRate',
	'terms',
	'url',
];

/** Every field of a line item in the template's schema. */
const ITEM_KEY_PATHS = ['description', 'name', 'price', 'quantity', 'total'];

const COMPUTED_TOTALS = ['subtotal', 'tax', 'total'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keyPaths(value: unknown, prefix = ''): string[] {
	if (!isPlainObject(value)) return [];
	return Object.entries(value)
		.flatMap(([key, child]) => [`${prefix}${key}`, ...keyPaths(child, `${prefix}${key}.`)])
		.sort();
}

function schemaKeyPaths(schema: unknown, prefix = ''): string[] {
	if (!isPlainObject(schema) || !isPlainObject(schema.properties)) return [];
	return Object.entries(schema.properties)
		.flatMap(([key, child]) => [`${prefix}${key}`, ...schemaKeyPaths(child, `${prefix}${key}.`)])
		.sort();
}

function validatorForInvoiceSchema() {
	const ajv = new Ajv({ allErrors: true });
	ajv.addKeyword('errorMessage');
	return ajv.compile(invoiceSchema);
}

describe('buildInvoicePayload', () => {
	it('fills every schema field except the totals, including nested ones', () => {
		const partial = { company: 'Acme Co', recipient: { name: 'Sam Lee' } };

		const payload = buildInvoicePayload(partial);

		expect(keyPaths(payload)).toStrictEqual(INVOICE_KEY_PATHS);
	});

	it('matches the pinned template schema less the computed totals', () => {
		const schemaPaths = schemaKeyPaths(invoiceSchema).filter(
			(path) => !COMPUTED_TOTALS.includes(path),
		);

		expect(schemaPaths).toStrictEqual(INVOICE_KEY_PATHS);
	});

	it('sends exactly the item fields of the pinned template schema', () => {
		const fullItem = { name: 'Design', description: 'Logo', price: 25, quantity: 3, total: 75 };

		const { items } = buildInvoicePayload({ items: [fullItem] });

		expect(Array.isArray(items) && keyPaths(items[0])).toStrictEqual(ITEM_KEY_PATHS);
		expect(schemaKeyPaths(invoiceSchema.properties.items.items)).toStrictEqual(ITEM_KEY_PATHS);
	});

	it('sends these defaults for an empty invoice', () => {
		const payload = buildInvoicePayload({});

		expect(payload).toStrictEqual({
			company: '',
			contactName: '',
			phone: '',
			email: '',
			url: '',
			address: '',
			date: '',
			recipient: { name: '', position: '', address: '' },
			account: { name: '', sortcode: '', accountnumber: '' },
			currency: '£',
			taxRate: 0,
			terms: '',
			items: [],
		});
	});

	it('keeps given values and fills the missing ones in nested objects', () => {
		const partial = { company: 'Acme Co', recipient: { name: 'Sam Lee' } };

		const payload = buildInvoicePayload(partial);

		expect(payload.company).toBe('Acme Co');
		expect(payload.recipient).toStrictEqual({ name: 'Sam Lee', position: '', address: '' });
		expect(payload.account).toStrictEqual({ name: '', sortcode: '', accountnumber: '' });
	});

	it('defaults to no items', () => {
		const payload = buildInvoicePayload({});

		expect(payload.items).toStrictEqual([]);
	});

	it('leaves the totals out unless they are set', () => {
		const payload = buildInvoicePayload({ company: 'Acme Co' });

		for (const key of COMPUTED_TOTALS) expect(payload).not.toHaveProperty(key);
	});

	it('passes set totals through, including zero', () => {
		const totals = { subtotal: 100, tax: 0, total: 100 };

		const payload = buildInvoicePayload(totals);

		expect(payload).toMatchObject(totals);
	});

	it('still sends every default when the data has a __proto__ field', () => {
		const data = parseInvoiceData(
			'{"__proto__": {"company": "x", "account": "x", "items": [{ "name": "x" }]}}',
		);

		const sent = JSON.parse(JSON.stringify(buildInvoicePayload(data)));

		expect(sent).toMatchObject({
			company: '',
			account: { name: '', sortcode: '', accountnumber: '' },
			items: [],
		});
	});

	it('fills an item that has a __proto__ field', () => {
		const item = JSON.parse(
			'{"name": "Design", "price": 2, "quantity": 3, "__proto__": {"total": 1}}',
		);

		const sent = JSON.parse(JSON.stringify(buildInvoicePayload({ items: [item] })));

		expect(sent.items[0]).toMatchObject({ description: '', total: 6 });
	});

	it('treats null as not set', () => {
		const payload = buildInvoicePayload({ phone: null, account: { name: null }, total: null });

		expect(payload.phone).toBe('');
		expect(payload.account).toStrictEqual({ name: '', sortcode: '', accountnumber: '' });
		expect(payload).not.toHaveProperty('total');
	});

	it('defaults an item total to price times quantity and its description to empty', () => {
		const payload = buildInvoicePayload({ items: [{ name: 'Design', price: 25, quantity: 3 }] });

		expect(payload.items).toStrictEqual([
			{ name: 'Design', description: '', price: 25, quantity: 3, total: 75 },
		]);
	});

	it('keeps an item total that is set', () => {
		const item = { name: 'Design', description: 'Logo', price: 25, quantity: 3, total: 60 };

		const payload = buildInvoicePayload({ items: [item] });

		expect(payload.items).toStrictEqual([item]);
	});

	it('does not default an item name', () => {
		const payload = buildInvoicePayload({ items: [{ price: 1, quantity: 1 }] });

		expect(payload.items).toStrictEqual([{ description: '', price: 1, quantity: 1, total: 1 }]);
	});

	it('treats an undefined field from an expression as not set', () => {
		const payload = buildInvoicePayload({ account: { name: 'A', accountnumber: undefined } });

		const sent = JSON.parse(JSON.stringify(payload));

		expect(sent.account).toStrictEqual({ name: 'A', sortcode: '', accountnumber: '' });
	});

	it('calculates an item total that is null', () => {
		const payload = buildInvoicePayload({
			items: [{ name: 'Design', price: 2, quantity: 3, total: null }],
		});

		expect(payload.items).toStrictEqual([
			{ name: 'Design', description: '', price: 2, quantity: 3, total: 6 },
		]);
	});

	it('keeps an item total of zero', () => {
		const item = { name: 'Gift', description: '', price: 5, quantity: 1, total: 0 };

		const payload = buildInvoicePayload({ items: [item] });

		expect(payload.items).toStrictEqual([item]);
	});

	it('reads plain decimal strings in item number fields as numbers', () => {
		const payload = buildInvoicePayload({
			items: [{ name: 'Design', price: '12.50', quantity: '2' }],
		});

		expect(payload.items).toStrictEqual([
			{ name: 'Design', description: '', price: 12.5, quantity: 2, total: 25 },
		]);
	});

	it('reads a plain decimal string item total as a number', () => {
		const payload = buildInvoicePayload({
			items: [{ name: 'Design', price: 1, quantity: 1, total: '-3' }],
		});

		expect(payload.items).toStrictEqual([
			{ name: 'Design', description: '', price: 1, quantity: 1, total: -3 },
		]);
	});

	it('reads plain decimal strings in invoice number fields as numbers', () => {
		const payload = buildInvoicePayload({ taxRate: '0.2', subtotal: '100', tax: '20' });

		expect(payload).toMatchObject({ taxRate: 0.2, subtotal: 100, tax: 20 });
	});

	it.each(['', '1,200', '0x10', ' 12 ', '£5'])(
		'sends the string %j unchanged and calculates no total from it',
		(price) => {
			const item = { name: 'Design', description: '', price, quantity: 3 };

			const payload = buildInvoicePayload({ items: [item], taxRate: price });

			expect(payload.items).toStrictEqual([item]);
			expect(payload.taxRate).toBe(price);
		},
	);

	it('sends numbers in number fields unchanged', () => {
		const item = { name: 'Design', description: '', price: 12.5, quantity: 2, total: 25 };

		const payload = buildInvoicePayload({ items: [item], taxRate: 0.2, subtotal: 25, tax: 5 });

		expect(payload.items).toStrictEqual([item]);
		expect(payload).toMatchObject({ taxRate: 0.2, subtotal: 25, tax: 5 });
	});

	it('defaults the currency to £', () => {
		expect(buildInvoicePayload({}).currency).toBe('£');
	});

	it('sends values of the wrong shape unchanged so that Papermill can report them', () => {
		const data = { recipient: 'Sam', items: ['Design'] };

		const payload = buildInvoicePayload(data);

		expect(payload).toMatchObject(data);
	});

	it('sends a non-list items value unchanged', () => {
		expect(buildInvoicePayload({ items: 'Design' }).items).toBe('Design');
	});

	it('produces data the template schema accepts', () => {
		const validate = validatorForInvoiceSchema();

		const payload = buildInvoicePayload({ items: [{ name: 'Design', price: 25, quantity: 3 }] });

		expect(validate(payload), JSON.stringify(validate.errors)).toBe(true);
	});

	it("accepts the node's default Invoice Data", () => {
		const validate = validatorForInvoiceSchema();
		const invoiceData = papermillParameters.find(
			(property) => property.name === 'invoiceData',
		)?.default;

		const payload = buildInvoicePayload(parseInvoiceData(invoiceData));

		expect(validate(payload), JSON.stringify(validate.errors)).toBe(true);
	});

	it('is checked by a schema validator that rejects a nameless item', () => {
		const validate = validatorForInvoiceSchema();

		const payload = buildInvoicePayload({ items: [{ price: 25, quantity: 3 }] });

		expect(validate(payload)).toBe(false);
	});
});

describe('parseInvoiceData', () => {
	it('parses a JSON string', () => {
		expect(parseInvoiceData('{"company": "Acme Co"}')).toStrictEqual({ company: 'Acme Co' });
	});

	it('accepts an object', () => {
		expect(parseInvoiceData({ company: 'Acme Co' })).toStrictEqual({ company: 'Acme Co' });
	});

	it('rejects invalid JSON', () => {
		expect(() => parseInvoiceData('{company')).toThrow(/^'Invoice Data' is not valid JSON: /);
	});

	it('rejects JSON that is not an object', () => {
		expect(() => parseInvoiceData('[]')).toThrow("'Invoice Data' must be a JSON object");
	});
});
