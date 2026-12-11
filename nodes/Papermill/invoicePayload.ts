import type { IDataObject } from 'n8n-workflow';

/**
 * Every field of the papermill-modern-invoice template's schema, with the value sent when the
 * user leaves it out.
 *
 * Papermill fills any field the request leaves out from the template's sample invoice,
 * so a missing field would print the sample's values (its bank details, its customer)
 * on the user's invoice. Sending every field prevents that.
 *
 * `subtotal`, `tax` and `total` are left out on purpose: the template calculates them,
 * and a value sent for one is printed instead of the calculated figure.
 */
export function defaultInvoice(): IDataObject {
	return {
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
	};
}

const NUMBER_FIELDS = ['taxRate', 'subtotal', 'tax'];
const ITEM_NUMBER_FIELDS = ['price', 'quantity', 'total'];

// Number() would also accept '', ' 12 ' and '0x10', and parseFloat misreads '£5' and '1,200'.
const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/;

function withDecimalStringsAsNumbers(object: IDataObject, fields: string[]): IDataObject {
	const result = { ...object };
	for (const field of fields) {
		const value = object[field];
		if (typeof value === 'string' && PLAIN_DECIMAL.test(value)) result[field] = Number(value);
	}
	return result;
}

function isObject(value: unknown): value is IDataObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// An n8n expression can produce a field whose value is undefined; JSON drops it, which would
// let the template's sample value print, so it counts as unset like null.
// Object.fromEntries keeps a field named "__proto__" as an ordinary field. Assigning it
// with result[key] = value would replace the object's prototype instead, and the fields
// inside it would be read as present but never sent.
function removeUnsetFields(object: IDataObject): IDataObject {
	return Object.fromEntries(
		Object.entries(object).filter(([, value]) => value !== null && value !== undefined),
	);
}

function fillItem(item: unknown): unknown {
	if (!isObject(item)) return item;

	const filled = withDecimalStringsAsNumbers(
		{ description: '', ...removeUnsetFields(item) },
		ITEM_NUMBER_FIELDS,
	);
	const { price, quantity } = filled;
	if (filled.total === undefined && typeof price === 'number' && typeof quantity === 'number') {
		filled.total = price * quantity;
	}
	return filled;
}

/**
 * Returns the invoice to send: the user's data with every template field present.
 *
 * A `null` or `undefined` field counts as unset: a template field gets its default, and any
 * other field is dropped. `recipient` and `account` are filled field by field, and each item
 * gets an empty description and a total of price × quantity when it has none. A number field
 * given as a plain decimal string, such as "12.50", is sent as a number. Every other value is
 * sent unchanged, so that Papermill can report what it rejects.
 */
export function buildInvoicePayload(invoiceData: IDataObject): IDataObject {
	const given = removeUnsetFields(invoiceData);
	const payload = withDecimalStringsAsNumbers(given, NUMBER_FIELDS);

	for (const [field, defaultValue] of Object.entries(defaultInvoice())) {
		const givenValue = given[field];
		if (givenValue === undefined) {
			payload[field] = defaultValue;
		} else if (isObject(defaultValue) && isObject(givenValue)) {
			payload[field] = { ...defaultValue, ...removeUnsetFields(givenValue) };
		}
	}

	if (Array.isArray(payload.items)) {
		payload.items = payload.items.map(fillItem);
	}
	return payload;
}

/** Reads the Invoice Data parameter, which n8n gives as a JSON string or an object. */
export function parseInvoiceData(rawValue: unknown): IDataObject {
	let value = rawValue;
	let jsonError: string | undefined;

	if (typeof rawValue === 'string') {
		try {
			value = JSON.parse(rawValue);
		} catch (error) {
			jsonError = error.message;
		}
	}

	// Thrown outside the catch, which the require-node-api-error lint rule reserves for n8n's
	// error types; execute() wraps this error in a NodeOperationError.
	if (jsonError !== undefined) {
		throw new Error(`'Invoice Data' is not valid JSON: ${jsonError}`);
	}
	if (!isObject(value)) {
		throw new Error(`'Invoice Data' must be a JSON object, such as {"company": "Acme Co"}`);
	}
	return value;
}
