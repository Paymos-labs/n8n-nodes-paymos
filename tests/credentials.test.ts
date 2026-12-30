/* eslint-disable @n8n/community-nodes/no-restricted-imports */
import type { ICredentialsDecrypted, ICredentialTestFunctions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { PaymosApi } from '../credentials/PaymosApi.credentials';
import { Paymos } from '../nodes/Paymos/Paymos.node';
import { PaymosTrigger } from '../nodes/PaymosTrigger/PaymosTrigger.node';
import { signRequest } from '../src/crypto/signing';
import {
	normalizeBaseUrl,
	validatePaymentApiCredentials,
	validateWebhookSecret,
} from '../src/transport/PaymosTransport';

describe('PaymosApi credential & programmatic paymosApiTest', () => {
	it('defines the PaymosApi credential contract strictly per n8n naming conventions', () => {
		const credential = new PaymosApi();
		expect(credential.name).toBe('paymosApi');
		expect(credential.displayName).toBe('Paymos API');
		expect(credential.documentationUrl).toBe('https://paymos.io/docs/n8n');

		const fields = new Map(credential.properties.map((prop) => [prop.name, prop]));
		expect(fields.get('publicKey')?.required).toBe(true);
		expect(fields.get('secretKey')?.required).toBe(true);
		expect(fields.get('secretKey')?.typeOptions).toEqual({ password: true });
		expect(fields.get('webhookSecret')?.required).toBe(false);
		expect(fields.get('webhookSecret')?.typeOptions).toEqual({ password: true });
		expect(fields.get('baseUrl')?.default).toBe('https://api.paymos.io');

		// Declarative credential test & HMAC authenticate function for n8n Creator Portal scanner
		expect(credential.test).toEqual({
			request: {
				baseURL: '={{$credentials.baseUrl}}',
				url: '/v1/invoices',
				method: 'GET',
				qs: {
					limit: 1,
				},
			},
		});
		expect(typeof credential.authenticate).toBe('function');
	});

	it('signs declarative test requests via PaymosApi.authenticate and rejects rk_ keys', async () => {
		const credential = new PaymosApi();
		if (typeof credential.authenticate !== 'function') {
			throw new Error('Expected functional authenticate');
		}
		const signed = await credential.authenticate(
			{
				publicKey: 'pk_test_decl',
				secretKey: 'sk_test_secret',
				baseUrl: 'https://api.paymos.io',
			},
			{
				baseURL: 'https://api.paymos.io',
				url: '/v1/invoices',
				method: 'GET',
				qs: { limit: 1 },
			},
		);
		expect(signed.baseURL).toBe('https://api.paymos.io');
		expect(signed.url).toBe('/v1/invoices?limit=1');
		expect(signed.qs).toBeUndefined();
		expect(signed.disableFollowRedirect).toBe(true);
		expect(signed.sendCredentialsOnCrossOriginRedirect).toBe(false);
		expect((signed.headers as Record<string, string>).Authorization).toMatch(
			/^HMAC-SHA256 pk_test_decl:[A-Za-z0-9+/=]+$/,
		);
		expect((signed.headers as Record<string, string>)['X-Request-Timestamp']).toMatch(/^\d+$/);

		// Multi-param unsorted qs must be rewritten onto url in canonical order with qs cleared
		const callerStatus = ['paid'];
		const signedMulti = await credential.authenticate(
			{
				publicKey: 'pk_test_decl',
				secretKey: 'sk_test_secret',
				baseUrl: 'https://api.paymos.io',
			},
			{
				url: '/v1/invoices?status=paid_over#section',
				method: 'GET',
				qs: { status: callerStatus, limit: 10 },
			},
		);
		expect(signedMulti.baseURL).toBe('https://api.paymos.io');
		expect(signedMulti.url).toBe('/v1/invoices?limit=10&status=paid&status=paid_over');
		expect(signedMulti.qs).toBeUndefined();
		// Caller's qs array must not be mutated
		expect(callerStatus).toEqual(['paid']);
		// Signature must match the exact wire URL/query that n8n will send
		const multiHeaders = signedMulti.headers as Record<string, string>;
		const expectedMulti = signRequest({
			method: 'GET',
			path: '/v1/invoices',
			query: '?limit=10&status=paid&status=paid_over',
			body: '',
			publicKey: 'pk_test_decl',
			secretKey: 'sk_test_secret',
			timestamp: Number(multiHeaders['X-Request-Timestamp']),
		});
		expect(multiHeaders.Authorization).toBe(expectedMulti.Authorization);

		const signedAbsolute = await credential.authenticate(
			{
				publicKey: 'pk_test_decl',
				secretKey: 'sk_test_secret',
				baseUrl: 'https://api.paymos.io',
			},
			{
				url: 'https://api.paymos.io/v1/invoices?status=paid&limit=1',
				method: 'GET',
			},
		);
		expect(signedAbsolute.url).toBe('https://api.paymos.io/v1/invoices?limit=1&status=paid');
		expect(signedAbsolute.qs).toBeUndefined();
		expect((signedAbsolute.headers as Record<string, string>).Authorization).toMatch(
			/^HMAC-SHA256 pk_test_decl:[A-Za-z0-9+/=]+$/,
		);

		// Object body is serialized identically to the signed string with json=false
		const signedPost = await credential.authenticate(
			{
				publicKey: 'pk_test_decl',
				secretKey: 'sk_test_secret',
				baseUrl: 'https://api.paymos.io',
			},
			{
				url: '/v1/invoices',
				method: 'POST',
				body: { amount: '10.00', currency: 'USD' },
			},
		);
		expect(signedPost.body).toBe('{"amount":"10.00","currency":"USD"}');
		expect(signedPost.json).toBe(false);
		expect((signedPost.headers as Record<string, string>)['Content-Type']).toBe('application/json');

		await expect(
			credential.authenticate(
				{
					publicKey: 'rk_live_payout',
					secretKey: 'sk_live_secret',
				},
				{ url: '/v1/invoices', method: 'GET' },
			),
		).rejects.toThrow(/Payout API keys \(rk_\) are not supported/);
	});

	it('accepts pk_live_ (production) and pk_test_ (sandbox) and rejects rk_ and invalid prefixes', () => {
		const prod = validatePaymentApiCredentials({
			publicKey: 'pk_live_abc',
			secretKey: 'sk_live_secret',
		});
		expect(prod.environment).toBe('production');
		expect(prod.baseUrl).toBe('https://api.paymos.io');

		const sandbox = validatePaymentApiCredentials({
			publicKey: 'pk_test_xyz',
			secretKey: 'sk_test_secret',
			baseUrl: 'https://api.paymos.io/',
		});
		expect(sandbox.environment).toBe('sandbox');
		expect(sandbox.baseUrl).toBe('https://api.paymos.io');

		expect(() =>
			validatePaymentApiCredentials({
				publicKey: 'rk_live_payout',
				secretKey: 'sk_live_secret',
			}),
		).toThrow(/Payout API keys \(rk_\) are not supported/);

		expect(() =>
			validatePaymentApiCredentials({
				publicKey: 'rk_test_payout',
				secretKey: 'sk_test_secret',
			}),
		).toThrow(/Payout API keys \(rk_\) are not supported/);

		expect(() =>
			validatePaymentApiCredentials({
				publicKey: 'bad_prefix_123',
				secretKey: 'sk_test_secret',
			}),
		).toThrow(/Invalid Paymos Public Key prefix/);

		expect(() =>
			validatePaymentApiCredentials({
				publicKey: 'pk_test_xyz',
				secretKey: '',
			}),
		).toThrow(/Secret Key is required/);

		expect(() =>
			validatePaymentApiCredentials({
				publicKey: 'pk_test_xyz',
				secretKey: 'sk_test_secret',
				baseUrl: 'http://api.paymos.io',
			}),
		).toThrow(/must use HTTPS/);

		// R8-A3-01: loopback HTTP is rejected by default in production credentials
		expect(() =>
			validatePaymentApiCredentials({
				publicKey: 'pk_test_xyz',
				secretKey: 'sk_test_secret',
				baseUrl: 'http://127.0.0.1:5000',
			}),
		).toThrow(/must use HTTPS/);

		// R8-A3-01: injected allowLoopbackHttp on credentials object is ignored
		expect(() =>
			validatePaymentApiCredentials({
				publicKey: 'pk_test_xyz',
				secretKey: 'sk_test_secret',
				baseUrl: 'http://127.0.0.1:5000',
				...({ allowLoopbackHttp: true } as Record<string, unknown>),
			}),
		).toThrow(/must use HTTPS/);

		// R8-A3-01: loopback HTTP is allowed ONLY via explicit non-credential test-only option
		const local = validatePaymentApiCredentials(
			{
				publicKey: 'pk_test_xyz',
				secretKey: 'sk_test_secret',
				baseUrl: 'http://127.0.0.1:5000/',
			},
			{ allowLoopbackHttp: true },
		);
		expect(local.baseUrl).toBe('http://127.0.0.1:5000');

		expect(normalizeBaseUrl('http://localhost:8080/', { allowLoopbackHttp: true })).toBe(
			'http://localhost:8080',
		);
		expect(normalizeBaseUrl('http://[::1]:5000', { allowLoopbackHttp: true })).toBe(
			'http://[::1]:5000',
		);
	});

	it('enforces strict https://paymos.io and https://<valid-label>.paymos.io allowlist and rejects SSRF/obfuscated URLs (R8-A3-01)', async () => {
		// Allowed Paymos origins normalize to parsed.origin
		expect(normalizeBaseUrl('https://paymos.io')).toBe('https://paymos.io');
		expect(normalizeBaseUrl('https://paymos.io/')).toBe('https://paymos.io');
		expect(normalizeBaseUrl('https://api.paymos.io')).toBe('https://api.paymos.io');
		expect(normalizeBaseUrl('https://api.paymos.io/')).toBe('https://api.paymos.io');
		expect(normalizeBaseUrl('https://staging.paymos.io')).toBe('https://staging.paymos.io');
		expect(normalizeBaseUrl('https://API.PAYMOS.IO/')).toBe('https://api.paymos.io');
		expect(normalizeBaseUrl('https://sandbox-1.paymos.io')).toBe('https://sandbox-1.paymos.io');

		// Rejected untrusted/VPC/loopback/malformed baseUrls
		const disallowedBaseUrls = [
			'https://evil.example',
			'https://169.254.169.254',
			'https://10.0.0.1',
			'https://127.0.0.1',
			'https://localhost',
			'https://evilpaymos.io',
			'https://paymos.io.evil.example',
			'https://api.paymos.io:8443',
			'https://api.paymos.io.',
			'https://paymos.io.',
			'https://-bad.paymos.io',
			'https://bad-.paymos.io',
			'https://.paymos.io',
			'https://a..paymos.io',
			'https://a.b.paymos.io',
			'https://api_1.paymos.io',
			`https://${'a'.repeat(64)}.paymos.io`,
			'https://user:pass@api.paymos.io',
			'https://user@api.paymos.io',
			'https://@api.paymos.io',
			'https://api.paymos.io@evil.example',
			'https://api.paymos.io/v1',
			'https://api.paymos.io//',
			'https://api.paymos.io/.',
			'https://api.paymos.io/..',
			'https://api.paymos.io?a=1',
			'https://api.paymos.io/?',
			'https://api.paymos.io#frag',
			'https://api.paymos.io/#',
			'https://api.paymos.io\\@evil.example',
			'https://api.paymos.io\\',
			'https://api.paymos.io\r\n',
			'https://api.paymos.io\t',
			'https://api.paymos.io\x00',
			'https://api. paymos.io',
			'https://api%2epaymos.io',
			'http://api.paymos.io',
			'http://127.0.0.1:5000',
			'http://localhost:8080',
			'http://[::1]:5000',
			'ftp://api.paymos.io',
		];

		for (const badUrl of disallowedBaseUrls) {
			expect(
				() =>
					validatePaymentApiCredentials({
						publicKey: 'pk_live_abc',
						secretKey: 'sk_live_secret',
						baseUrl: badUrl,
					}),
				badUrl,
			).toThrow();
		}

		// Even with allowLoopbackHttp: true, non-loopback HTTP, path, query, fragment, userinfo, trailing dot, and control chars are rejected
		const disallowedEvenInLoopbackTest = [
			'http://evil.example',
			'http://api.paymos.io',
			'http://127.0.0.1:5000/v1',
			'http://127.0.0.1:5000/..',
			'http://127.0.0.1:5000?a=1',
			'http://127.0.0.1:5000#frag',
			'http://user@127.0.0.1:5000',
			'http://localhost.:5000',
			'http://127.0.0.1:5000\\',
			'http://127.0.0.1:5000\r\n',
		];
		for (const badUrl of disallowedEvenInLoopbackTest) {
			expect(() => normalizeBaseUrl(badUrl, { allowLoopbackHttp: true }), badUrl).toThrow();
		}

		// PaymosApi.authenticate never accepts loopback HTTP or arbitrary HTTPS hosts
		const credential = new PaymosApi();
		if (typeof credential.authenticate !== 'function') {
			throw new Error('Expected functional authenticate');
		}
		for (const badBaseUrl of [
			'https://evil.example',
			'https://169.254.169.254',
			'http://127.0.0.1:5000',
			'http://localhost:8080',
			'https://api.paymos.io/v1',
			'https://api.paymos.io.',
			'https://api.paymos.io?x=1',
			'https://api.paymos.io#frag',
			'https://api.paymos.io\r\n',
			'https://api.paymos.io\\',
		]) {
			await expect(
				credential.authenticate(
					{
						publicKey: 'pk_test_decl',
						secretKey: 'sk_test_secret',
						baseUrl: badBaseUrl,
					},
					{ url: '/v1/invoices', method: 'GET' },
				),
				`authenticate baseUrl=${badBaseUrl}`,
			).rejects.toThrow();
		}

		// paymosApiTest rejects untrusted/loopback baseUrl BEFORE issuing any HTTP request
		const paymosNode = new Paymos();
		const httpRequest = vi.fn();
		const context = { helpers: { httpRequest } } as unknown as ICredentialTestFunctions;
		for (const badBaseUrl of ['https://evil.example', 'http://127.0.0.1:5000', 'https://api.paymos.io/v1']) {
			const res = await paymosNode.methods.credentialTest.paymosApiTest.call(context, {
				id: 'ssrf',
				name: 'Untrusted Base URL',
				type: 'paymosApi',
				data: {
					publicKey: 'pk_live_key',
					secretKey: 'sk_live_secret',
					baseUrl: badBaseUrl,
				},
			} as ICredentialsDecrypted);
			expect(res.status, badBaseUrl).toBe('Error');
		}
		expect(httpRequest).not.toHaveBeenCalled();
	});

	it('wires testedBy: paymosApiTest on both Paymos and PaymosTrigger and signs GET /v1/invoices?limit=1', async () => {
		const paymosNode = new Paymos();
		const triggerNode = new PaymosTrigger();

		expect(paymosNode.description.credentials).toEqual([
			{ name: 'paymosApi', required: true, testedBy: 'paymosApiTest' },
		]);
		expect(triggerNode.description.credentials).toEqual([
			{ name: 'paymosApi', required: true, testedBy: 'paymosApiTest' },
		]);

		const httpRequest = vi.fn().mockResolvedValue({
			statusCode: 200,
			headers: {},
			body: JSON.stringify({ items: [], next_cursor: null }),
		});
		const context = { helpers: { httpRequest } } as unknown as ICredentialTestFunctions;

		const okResult = await paymosNode.methods.credentialTest.paymosApiTest.call(context, {
			id: '1',
			name: 'Paymos Sandbox',
			type: 'paymosApi',
			data: {
				publicKey: 'pk_test_key',
				secretKey: 'sk_test_secret',
				baseUrl: 'https://api.paymos.io',
			},
		} as ICredentialsDecrypted);

		expect(okResult.status).toBe('OK');
		expect(okResult.message).toContain('sandbox');
		expect(httpRequest).toHaveBeenCalledTimes(1);
		const req = httpRequest.mock.calls[0]?.[0] as {
			method: string;
			url: string;
			headers: Record<string, string>;
		};
		expect(req.method).toBe('GET');
		expect(req.url).toBe('https://api.paymos.io/v1/invoices?limit=1');
		expect(req.headers.Authorization).toMatch(/^HMAC-SHA256 pk_test_key:[A-Za-z0-9+/=]+$/);
		expect(req.headers['X-Request-Timestamp']).toMatch(/^\d+$/);

		// rk_ payout key must fail BEFORE issuing any HTTP request
		httpRequest.mockClear();
		const rkResult = await triggerNode.methods.credentialTest.paymosApiTest.call(context, {
			id: '2',
			name: 'Wrong Key',
			type: 'paymosApi',
			data: {
				publicKey: 'rk_live_payout',
				secretKey: 'sk_live_secret',
				baseUrl: 'https://api.paymos.io',
			},
		} as ICredentialsDecrypted);

		expect(rkResult.status).toBe('Error');
		expect(rkResult.message).toContain('rk_');
		expect(httpRequest).not.toHaveBeenCalled();

		// 401 from API surfaces as Error
		httpRequest.mockResolvedValueOnce({
			statusCode: 401,
			headers: {},
			body: JSON.stringify({
				type: 'about:blank',
				title: 'Unauthorized',
				status: 401,
				detail: 'Invalid HMAC signature.',
				code: 'invalid_signature',
			}),
		});
		const failResult = await paymosNode.methods.credentialTest.paymosApiTest.call(context, {
			id: '3',
			name: 'Bad Secret',
			type: 'paymosApi',
			data: {
				publicKey: 'pk_live_key',
				secretKey: 'sk_wrong',
				baseUrl: 'https://api.paymos.io',
			},
		} as ICredentialsDecrypted);

		expect(failResult.status).toBe('Error');
		expect(failResult.message).toContain('401');

		// C8-03: legacy helpers.request fallback also disables redirects
		const legacyRequest = vi.fn().mockResolvedValue({
			statusCode: 200,
			headers: {},
			body: JSON.stringify({ items: [], next_cursor: null }),
		});
		const legacyCtx = { helpers: { request: legacyRequest } } as unknown as ICredentialTestFunctions;
		const legacyResult = await paymosNode.methods.credentialTest.paymosApiTest.call(legacyCtx, {
			id: '4',
			name: 'Legacy Helper',
			type: 'paymosApi',
			data: {
				publicKey: 'pk_test_key',
				secretKey: 'sk_test_secret',
				baseUrl: 'https://api.paymos.io',
			},
		} as ICredentialsDecrypted);
		expect(legacyResult.status).toBe('OK');
		expect(legacyRequest.mock.calls[0]?.[0]).toMatchObject({
			followRedirect: false,
			followAllRedirects: false,
			sendCredentialsOnCrossOriginRedirect: false,
		});
	});

	it('enforces webhook secret environment parity against pk_live_/pk_test_ (C8-01)', () => {
		expect(
			validateWebhookSecret({
				publicKey: 'pk_live_1',
				secretKey: 'sk_live_1',
				webhookSecret: 'whsec_live_abc',
			}),
		).toBe('whsec_live_abc');
		expect(
			validateWebhookSecret({
				publicKey: 'pk_test_1',
				secretKey: 'sk_test_1',
				webhookSecret: 'whsec_test_xyz',
			}),
		).toBe('whsec_test_xyz');

		expect(() =>
			validateWebhookSecret({
				publicKey: 'pk_live_1',
				secretKey: 'sk_live_1',
				webhookSecret: 'whsec_test_xyz',
			}),
		).toThrow(/whsec_live_/);
		expect(() =>
			validateWebhookSecret({
				publicKey: 'pk_test_1',
				secretKey: 'sk_test_1',
				webhookSecret: 'whsec_live_abc',
			}),
		).toThrow(/whsec_test_/);
		expect(() =>
			validateWebhookSecret({
				publicKey: 'pk_live_1',
				secretKey: 'sk_live_1',
				webhookSecret: 'whsec_generic',
			}),
		).toThrow(/whsec_live_/);
		expect(() =>
			validateWebhookSecret({
				publicKey: 'pk_test_1',
				secretKey: 'sk_test_1',
				webhookSecret: 'whsec_test_',
			}),
		).toThrow(/whsec_test_/);
	});

	it('rejects protocol-relative, non-http(s), cross-origin, and userinfo URLs in PaymosApi.authenticate (C8-04)', async () => {
		const credential = new PaymosApi();
		if (typeof credential.authenticate !== 'function') {
			throw new Error('Expected functional authenticate');
		}
		const validCreds = {
			publicKey: 'pk_test_decl',
			secretKey: 'sk_test_secret',
			baseUrl: 'https://api.paymos.io',
		};

		const badUrls = [
			'//evil.example/v1/invoices',
			'///evil.example/v1/invoices',
			'/\\evil.example/v1/invoices',
			'\\\\evil.example/v1/invoices',
			'ftp://api.paymos.io/v1/invoices',
			'javascript:alert(1)',
			'file:///etc/passwd',
			'http://api.paymos.io/v1/invoices',
			'https://evil.example/v1/invoices',
			'https://api.paymos.io:8443/v1/invoices',
			'https://user:pass@api.paymos.io/v1/invoices',
			'https://user@api.paymos.io/v1/invoices',
			'https://@api.paymos.io/v1/invoices',
			'https://api.paymos.io@evil.example/v1/invoices',
		];
		for (const url of badUrls) {
			await expect(credential.authenticate(validCreds, { url, method: 'GET' }), url).rejects.toThrow();
		}

		// Foreign or userinfo requestOptions.baseURL must also be rejected
		await expect(
			credential.authenticate(validCreds, {
				baseURL: 'https://evil.example',
				url: '/v1/invoices',
				method: 'GET',
			}),
		).rejects.toThrow(/origin/);
		await expect(
			credential.authenticate(validCreds, {
				baseURL: '//evil.example',
				url: '/v1/invoices',
				method: 'GET',
			}),
		).rejects.toThrow(/Protocol-relative/);
		await expect(
			credential.authenticate(
				{
					publicKey: 'pk_test_decl',
					secretKey: 'sk_test_secret',
					baseUrl: 'https://user:pass@api.paymos.io',
				},
				{ url: '/v1/invoices', method: 'GET' },
			),
		).rejects.toThrow(/userinfo/);
	});
});
