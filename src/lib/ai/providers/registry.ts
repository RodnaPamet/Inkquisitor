/**
 * THE PROVIDER REGISTRY (subphase 10.4, decision D76): `PROVIDER_SEAMS`, the
 * closed list of model providers and the one file each may load its SDK in and
 * name its host from, and `providerForRun`, the ONLY way to get a provider.
 *
 * The seams live in `./seams.json` so that the ESLint rule
 * (`local/anthropic-client-single-seam`, CommonJS) and the host guard
 * (`tests/guards/model-provider-host-single-seam.test.ts`) read the very table
 * this module hands out: one file for each provider's SDK and hosts, every
 * other file refused. A provider in the list with no file, and a file in this
 * folder with no entry (but this one, `./types.ts` and `./seams.json`), each
 * fail that guard.
 *
 * `providerForRun` is ASYNC though nothing awaits yet: subphase 11.4 fetches
 * the author's own key for each call, in the process that makes it. A run keeps
 * the provider it was handed (and the model its tier resolved to) for every
 * request it sends; nothing falls back from one provider to another.
 */
import { anthropicProvider } from './anthropic';
import seams from './seams.json';
import { isProviderId, type ModelProvider, type ProviderId } from './types';

/** One provider's seam: its file, the SDK packages (a scope prefix) it alone may load, and the hosts it alone may name. */
export interface ProviderSeam {
    readonly file: string;
    readonly packages: readonly string[];
    readonly hosts: readonly string[];
}

/** Every provider's seam, by id. A `Record`, so a provider id without a seam fails `tsc`. */
export const PROVIDER_SEAMS: Readonly<Record<ProviderId, ProviderSeam>> = seams;

/** The providers themselves, by id. */
const PROVIDERS: Readonly<Record<ProviderId, ModelProvider>> = { anthropic: anthropicProvider };

/** The provider a run uses, by id. Today one: the deployment's tiers all name `anthropic` (`../tiers.ts`). */
export interface ProviderChoice {
    readonly provider: ProviderId;
}

/** An id that is not a provider of this release: a programming error, refused before anything is recorded or sent. */
export class UnknownProviderError extends Error {
    constructor() {
        super('not a model provider of this release');
        this.name = 'UnknownProviderError';
    }
}

/**
 * THE way to get a provider. Refuses an id not in `PROVIDER_IDS`
 * (`UnknownProviderError`, its message names no value). Never cached by its
 * callers: a call asks once, at its start, and keeps what it was given.
 */
export async function providerForRun(choice: ProviderChoice): Promise<ModelProvider> {
    const id: unknown = choice.provider;
    if (!isProviderId(id)) throw new UnknownProviderError();
    const provider = PROVIDERS[id];
    if (provider.id !== id) throw new UnknownProviderError();
    return provider;
}
