import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';
import { name, version } from '../../package.json';

export const PAPERMILL_API = 'https://api.papermill.io';

/** Identifies this node and its version in Papermill's request logs. */
export const USER_AGENT = `${name}/${version}`;

export const INVOICE_TEMPLATE = 'papermill-modern-invoice';

/**
 * Papermill's public API key. It is not a secret: anyone may use it, its renders are
 * rate-limited per IP address, and every page carries a "Created with Papermill" mark.
 */
export const PAPERMILL_PUBLIC_ACCESS = 'AIzaSyBxlC4yMSJorWVw_zOUqMFCn7UxOXh9zmE';

/** Papermill's limit on public-key renders from one IP address, per {@link RATE_LIMIT_WINDOW_SECONDS}. */
export const PUBLIC_RENDERS_PER_MINUTE = 3;
export const RATE_LIMIT_WINDOW_SECONDS = 60;

export type AuthMode = 'none' | 'apiKey';

/** `none` is n8n's value for "no credential"; without an option of that value, n8n's editor hides an `authentication` field. */
export const PUBLIC_KEY_AUTH: AuthMode = 'none';
/** The public key's value in workflows saved by 0.1.2 and earlier. */
export const LEGACY_PUBLIC_KEY_AUTH = 'publicKey';
export const API_KEY_AUTH: AuthMode = 'apiKey';

/** What the node outputs: the PDF as binary data, or a link that downloads it. */
export type Output = 'pdf' | 'link';
export const PDF_OUTPUT: Output = 'pdf';
export const LINK_OUTPUT: Output = 'link';

/**
 * Builds the request that renders `invoice` as a PDF, or with {@link LINK_OUTPUT}, as a link to one.
 *
 * With the public key, the key goes in the `key` query parameter. With an API key,
 * n8n adds the `x-api-key` header from the Papermill API credential.
 * Error responses are returned rather than thrown, so their message can be shown to the user.
 * Redirects are not followed, because n8n would forward the `x-api-key` header to the new host.
 */
export function buildRenderRequest(
	invoice: IDataObject,
	authMode: AuthMode,
	output: Output,
): IHttpRequestOptions {
	const query: IDataObject = { template: INVOICE_TEMPLATE };
	if (authMode === PUBLIC_KEY_AUTH) {
		query.key = PAPERMILL_PUBLIC_ACCESS;
	}
	if (output === LINK_OUTPUT) {
		query.output = LINK_OUTPUT;
	}

	return {
		method: 'POST',
		url: `${PAPERMILL_API}/v2/pdf`,
		qs: query,
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/pdf, application/json',
			'User-Agent': USER_AGENT,
		},
		body: JSON.stringify(invoice),
		encoding: 'arraybuffer',
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		disableFollowRedirect: true,
	};
}

const PDF_SIGNATURE = Buffer.from('%PDF-');

/** The PDF bytes from a successful response to {@link buildRenderRequest}. */
export function readPdf(responseBody: unknown): Buffer {
	const isPdf =
		Buffer.isBuffer(responseBody) &&
		responseBody.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE);
	if (isPdf) return responseBody;
	throw new Error('Papermill returned a response that is not a PDF');
}

/** A link that downloads the rendered PDF until `expiresAt`, an ISO 8601 time. */
export interface PdfLink {
	url: string;
	expiresAt: string;
}

/** The link from a successful response to {@link buildRenderRequest} with {@link LINK_OUTPUT}. */
export function readPdfLink(responseBody: unknown): PdfLink {
	let parsed: unknown;
	try {
		parsed = JSON.parse(Buffer.isBuffer(responseBody) ? responseBody.toString('utf8') : '');
	} catch {
		parsed = undefined;
	}
	if (
		typeof parsed === 'object' &&
		parsed !== null &&
		'url' in parsed &&
		'expiresAt' in parsed &&
		typeof parsed.url === 'string' &&
		typeof parsed.expiresAt === 'string'
	) {
		return { url: parsed.url, expiresAt: parsed.expiresAt };
	}
	throw new Error('Papermill returned a response that is not a download link');
}
