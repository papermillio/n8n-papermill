import type { IN8nHttpFullResponse, INode, JsonObject } from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import {
	API_KEY_AUTH,
	PUBLIC_KEY_AUTH,
	PUBLIC_RENDERS_PER_MINUTE,
	RATE_LIMIT_WINDOW_SECONDS,
	type AuthMode,
} from './request';

const UNAUTHORIZED = 401;
const TOO_MANY_REQUESTS = 429;
const FIRST_REDIRECT_STATUS = 300;
const FIRST_ERROR_STATUS = 400;

interface FailedRender {
	authMode: AuthMode;
	itemIndex: number;
	/** How many items the node is rendering in this run. */
	itemCount: number;
}

/**
 * The error to show for a non-2xx response.
 * Its message is Papermill's own message when the response carries one.
 */
export function papermillError(
	node: INode,
	response: IN8nHttpFullResponse,
	render: FailedRender,
): NodeApiError {
	const errorBody = readErrorBody(response.body);
	const message =
		typeof errorBody?.message === 'string' ? errorBody.message : statusMessage(response.statusCode);

	return new NodeApiError(node, errorBody ?? { message }, {
		message,
		description: rateLimitAdvice(response, render) ?? apiKeyAdvice(response, render),
		httpCode: String(response.statusCode),
		itemIndex: render.itemIndex,
	});
}

function statusMessage(statusCode: number): string {
	const isRedirect = statusCode >= FIRST_REDIRECT_STATUS && statusCode < FIRST_ERROR_STATUS;
	if (isRedirect) {
		return `Papermill redirected the request (HTTP ${statusCode}), which this node does not follow`;
	}
	return `Papermill responded with HTTP ${statusCode}`;
}

function rateLimitAdvice(
	response: IN8nHttpFullResponse,
	{ authMode, itemCount }: FailedRender,
): string | undefined {
	if (response.statusCode !== TOO_MANY_REQUESTS) return undefined;

	const retryAfter = response.headers['retry-after'];
	const wait = retryAfter === undefined ? 'Wait a minute' : `Wait ${String(retryAfter)} seconds`;
	if (authMode !== PUBLIC_KEY_AUTH) return `${wait} and run the node again.`;

	// A rerun of a longer run hits the limit again, so waiting cannot help.
	if (itemCount > PUBLIC_RENDERS_PER_MINUTE) {
		return (
			`The public key renders at most ${PUBLIC_RENDERS_PER_MINUTE} invoices per minute, so a run of ${itemCount} items can't finish with it. ` +
			`Set 'Authentication' to 'Papermill API Key', or put this node inside a Loop Over Items with a batch size of ${PUBLIC_RENDERS_PER_MINUTE}, ` +
			`followed by a Wait of ${RATE_LIMIT_WINDOW_SECONDS} seconds or more.`
		);
	}
	return `${wait} and run the node again, or set 'Authentication' to 'Papermill API Key' to render without the public key's limit.`;
}

function apiKeyAdvice(
	response: IN8nHttpFullResponse,
	{ authMode }: FailedRender,
): string | undefined {
	if (response.statusCode !== UNAUTHORIZED || authMode !== API_KEY_AUTH) return undefined;
	return "Check the API key in the node's 'Papermill API' credential, or create a new key on the API Keys page of your Papermill account.";
}

function readErrorBody(body: unknown): JsonObject | undefined {
	let text = '';
	if (Buffer.isBuffer(body)) text = body.toString('utf8');
	if (typeof body === 'string') text = body;

	try {
		const parsed: unknown = JSON.parse(text);
		return isJsonObject(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

function isJsonObject(value: unknown): value is JsonObject {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
