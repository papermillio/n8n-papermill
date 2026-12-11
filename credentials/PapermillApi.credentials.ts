import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';
import { PAPERMILL_API } from '../nodes/Papermill/request';

export class PapermillApi implements ICredentialType {
	name = 'papermillApi';

	displayName = 'Papermill API';

	icon: Icon = { light: 'file:../icons/papermill.svg', dark: 'file:../icons/papermill.dark.svg' };

	documentationUrl = 'https://docs.papermill.io/api/';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description: 'Your Papermill API key, from the API Keys page of your Papermill account',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'x-api-key': '={{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: PAPERMILL_API,
			url: '/v2/authcheck',
			method: 'GET',
		},
	};
}
