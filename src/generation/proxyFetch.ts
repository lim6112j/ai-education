/**
 * 프록시 환경에서 동작하는 fetch.
 *
 * Node 22 의 내장 fetch(undici)는 http_proxy/https_proxy 환경변수를 지원하지 않는다.
 * 이 환경(그리고 많은 샌드박스/사내망)에서는 외부 API 호출이 프록시를 통해서만
 * 가능하므로, Node 내장 http/https 모듈로 CONNECT 터널을 맺는 fetch 대체 구현을
 * 제공한다.
 *
 * 프록시 환경변수가 없으면 전역 fetch 를 그대로 사용한다.
 */

import * as http from 'node:http';
import * as https from 'node:https';
import * as tls from 'node:tls';

export type FetchLike = typeof fetch;

interface ProxyInfo {
  host: string;
  port: number;
}

function parseProxy(value: string | undefined): ProxyInfo | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return { host: url.hostname, port: url.port ? Number(url.port) : 80 };
  } catch {
    return undefined;
  }
}

function proxyForUrl(target: string): ProxyInfo | undefined {
  const env = process.env;
  const noProxy = env['no_proxy'] ?? env['NO_PROXY'];
  if (noProxy) {
    try {
      const host = new URL(target).hostname;
      if (noProxy.split(',').some((p) => p.trim() === host || host.endsWith(`.${p.trim()}`))) {
        return undefined;
      }
    } catch {
      // ignore
    }
  }
  return parseProxy(env['https_proxy'] ?? env['HTTPS_PROXY'] ?? env['http_proxy'] ?? env['HTTP_PROXY']);
}

function toUrlString(input: Parameters<FetchLike>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

/** CONNECT 터널을 통해 대상 호스트로 연결한 원시 소켓을 만든다 (TLS 는 https 레이어가 수행) */
async function connectViaProxy(proxy: ProxyInfo, target: URL): Promise<import('node:net').Socket> {
  return new Promise((resolve, reject) => {
    const connectReq = http.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: `${target.hostname}:${target.port || 443}`,
    });
    connectReq.once('connect', (_res, socket) => {
      // CONNECT 성공: 원시 소켓을 그대로 넘긴다 (TLS 핸드셰이크는 https.request 가 수행)
      resolve(socket);
    });
    connectReq.once('error', reject);
    connectReq.end();
  });
}

/**
 * 프록시 CONNECT 터널 위에서 https.request 를 수행하는 fetch.
 * agent.createConnection 으로 터널 소켓을 공급하는 표준 방식.
 */
async function fetchViaProxy(
  proxy: ProxyInfo,
  input: Parameters<FetchLike>[0],
  init: RequestInit = {},
): Promise<Response> {
  const url = toUrlString(input);
  const target = new URL(url);

  const method = init.method ?? 'GET';
  const headers = new Headers(init.headers);
  if (!headers.has('accept')) headers.set('accept', 'application/json');

  let payload: Buffer | undefined;
  const body = init.body;
  if (typeof body === 'string') payload = Buffer.from(body);
  else if (body instanceof Uint8Array) payload = Buffer.from(body);
  if (payload) headers.set('content-length', String(payload.length));

  const tlsSocket = await connectViaProxy(proxy, target);
  const agent = new https.Agent({
    socket: tlsSocket,
    keepAlive: false,
    servername: target.hostname,
  } as https.AgentOptions);

  return new Promise<Response>((resolve, reject) => {
    const req = https.request(
      target,
      {
        method,
        headers: Object.fromEntries(headers.entries()),
        agent,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          resolve(
            new Response(buf, {
              status: res.statusCode ?? 0,
              statusText: res.statusMessage ?? '',
              headers: new Headers(
                Object.entries(res.headers).map(([k, v]) => [
                  k,
                  Array.isArray(v) ? v.join(', ') : String(v ?? ''),
                ]),
              ),
            }),
          );
        });
      },
    );
    req.once('error', reject);
    if (payload) req.write(payload);
    req.end();
  }).finally(() => {
    agent.destroy();
  });
}

/** 프록시를 인식하는 fetch (전역 fetch 와 동일한 시그니처) */
export function createProxyAwareFetch(): FetchLike {
  const probe = proxyForUrl('https://example.invalid');
  if (!probe) return ((input, init) => fetch(input, init)) as FetchLike;

  const proxied = ((input, init) =>
    fetchViaProxy(probe, input, init ?? {})) as FetchLike;
  return proxied;
}

export const proxyAwareFetch: FetchLike = createProxyAwareFetch();
