/**
 * THE MODEL PROVIDER INTERFACE (subphase 10.4, decision D76).
 *
 * Roadmap rule 3 as D76 amended it: one file per provider loads that
 * provider's SDK or speaks to its address. They live in `src/lib/ai/providers/`
 * and nowhere else, and only `providerForRun` (`./registry.ts`) hands one out.
 * Everything above the interface is the product's own policy and stays as it
 * was: `callStructured` (the guard, the ceiling, one repair, one ledger row) and
 * the server-tool loop speak to a `ModelProvider` and to nothing under it.
 *
 * There is ONE provider today, `anthropic` (`./anthropic.ts`). The request this
 * layer builds is that provider's Messages request (`../prompt.ts`), so the
 * interface names the request and the answer in its types; a second provider is
 * added only by a decision of its own (D76), and brings its own translation.
 *
 * Pure: types and a closed list of ids. Nothing here loads an SDK.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import type { ModelCapabilities } from '../model-capabilities';
import type { ModelPrice } from '../pricing';
import type { AiUnavailableReason } from '../errors';

/**
 * Every provider this release can hand out, a closed list. A provider here with
 * no file, and a file in `src/lib/ai/providers/` with no entry, each fail
 * `tests/guards/model-provider-host-single-seam.test.ts`.
 */
export const PROVIDER_IDS = ['anthropic'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** What a provider id may look like: what `AiCallLog_provider_shape` holds the column to. */
export const PROVIDER_ID_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;

/** Whether `value` names a provider of this release. */
export function isProviderId(value: unknown): value is ProviderId {
    return typeof value === 'string' && (PROVIDER_IDS as readonly string[]).includes(value);
}

/** One outbound request, as the provider's request check reads it. */
export interface InspectableRequest {
    readonly method?: string;
    readonly url: string;
    readonly body?: unknown;
    readonly headers?: Headers | Record<string, string>;
}

/**
 * What one outbound request carried, as the log records it: the method, the
 * path and the body's top-level member NAMES. Never a value, so no author
 * text, model output or key reaches the log.
 */
export interface RequestShape {
    readonly method: string;
    readonly path: string;
    /** The JSON body's top-level member names, sorted. Empty when the body is not a JSON object. */
    readonly bodyKeys: readonly string[];
}

/** What an error thrown by a provider's call was, without reading its message (which may quote the request). */
export type ProviderErrorKind =
    | { kind: 'aborted' }
    | { kind: 'connection' }
    | { kind: 'api'; status: number | null; type: string | null }
    | { kind: 'refused'; refusal: string }
    | { kind: 'other' };

/** The request a call sends, and the answer it gets: the hosted provider's Messages shapes (see the header). */
export type ProviderRequest = Anthropic.MessageStreamParams;
export type ProviderMessage = Anthropic.Message;
export type ProviderContentBlock = Anthropic.ContentBlock;

/** One streamed call in flight. */
export interface ProviderStream {
    /** The whole answer once the stream ends; rejects as the call fails. */
    finalMessage(): Promise<ProviderMessage>;
    /** What the stream had assembled when it stopped (its usage, its blocks), if anything. */
    readonly currentMessage: ProviderMessage | undefined;
    /** Each content block as soon as it is complete (the server-tool loop's tripwire). */
    on(event: 'contentBlock', listener: (block: ProviderContentBlock) => void): unknown;
}

export interface ConnectOptions {
    /** Correlates the provider's request log lines with the call record. */
    readonly callId?: string;
    /** Server tool types this connection may send, each one the provider offers. None unless named. */
    readonly serverTools?: readonly string[];
    /** The SDK's own per-request timeout; the caller's deadline signal is the real bound. */
    readonly timeoutMs?: number;
    /** TEST SEAM: replaces the network. No production caller passes it. */
    readonly fetch?: typeof fetch;
}

/** A connection for one call (never cached, never shared), or the configuration's reason there is none. */
export type ConnectChoice =
    | { readonly ok: true; readonly stream: (request: ProviderRequest, options: { readonly signal: AbortSignal }) => ProviderStream }
    | { readonly ok: false; readonly reason: AiUnavailableReason };

/** What a provider keeps of what it is sent, as this layer may rely on it. */
export interface ProviderRetention {
    /** Whether `model` may be called under a zero-data-retention arrangement (D5): a model that requires retention may not. */
    zdrEligible(model: string): boolean;
}

/** ONE model provider. Built in its own file under `src/lib/ai/providers/`; handed out by `providerForRun` alone. */
export interface ModelProvider {
    readonly id: ProviderId;
    /** Refuses a request it may not send (`refusal`), from one reading of its body. Pure. */
    inspectRequest(request: InspectableRequest, allowedServerTools?: readonly string[]): { refusal: string | null; shape: RequestShape };
    /** The request parameters `model` accepts: its row, or what every model of the provider accepts. */
    capabilities(model: string): ModelCapabilities;
    /** The JSON schema the provider's structured output is given for `schema` (refused as a programming error when it cannot take it). */
    schemaFor(schema: z.ZodType): Record<string, unknown>;
    /** An upper bound on a request's input tokens. */
    countBound(request: ProviderRequest): number;
    /** What `model` costs. An unknown model is priced at the provider's dearest row; a model that is free is priced by an explicit zero row. */
    price(model: string): ModelPrice;
    readonly retention: ProviderRetention;
    /** What an error the call threw was. */
    classifyError(err: unknown): ProviderErrorKind;
    /** The server tool types (tools the provider runs itself) this provider offers; empty when it has none. */
    readonly serverTools: readonly string[];
    /** The streamed call itself: a new connection for one call. */
    connect(options: ConnectOptions): ConnectChoice;
}
