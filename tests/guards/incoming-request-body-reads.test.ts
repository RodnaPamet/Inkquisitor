/**
 * A request's body is read by `readBoundedBytes` and nothing else (CLAUDE.md, "Request bodies"; the review of owner
 * decision 10). The routes that read a large body are outside the proxy, found by what they call
 * (tests/helpers/upload-routes.ts: `withSourceUpload`, `readBoundedBytes` past a JSON body's bound); a body read any
 * other way names no bound the scan can weigh, so its route would stay behind the proxy's copy of the body, which Next
 * cuts at 3 MiB: `req.formData()` then fails, and `req.arrayBuffer()` reads the cut copy as if it were whole.
 *
 * The reads are found by the TypeScript checker over the real program (tests/helpers/incoming-body-scan.mjs), so the
 * receiver's NAME decides nothing: a handler whose request is called `r`, or a helper in src/lib that takes it as a
 * parameter, is read like a route's own `req`. There is no allowlist: the one read outside the reader is a failure.
 *
 * The planted cases are the review's own (a helper reading multipart for a route that calls only the helper, and a
 * route whose request is `r`; and, in the final review, a helper taking the request through a type of its own or a
 * type parameter bounded by one, and a JavaScript helper, untyped, typed `object` or defaulted to `{}`; in the fs
 * review, a JavaScript identity helper whose return a TypeScript route reads, and a `JSON.parse` holder; in its repair
 * review, a computed key on an `any` holder, in an access and in a destructuring, `Reflect.get` and a property
 * descriptor of `Request.prototype`), and the other
 * ways to reach a request's body; they are compiled in the same program as the tree,
 * so what the scan makes of them is what it would make of them committed.
 *
 * WHAT THIS GUARD DEFENDS AGAINST (owner decision 14, 2026-12-23): honest mistakes, the ordinary code an honest
 * contributor or an assistant might write. A deliberate author with commit access, who could as well edit this guard,
 * is caught by review and the merge rules, not here: the shapes the audit's reviews built to get past it are listed in
 * issue #194, and the guard is not tightened against them. A form ordinary code takes that slips past it is a gap to
 * close.
 */
import { BODY_READER_FILE, bodyScanFiles, incomingBodyReadProblems, incomingBodyReads, type IncomingBodyScan } from '../helpers/incoming-body-reads';
import { repoRelativeFiles } from '../helpers/repo-files';

const ROUTE_HEAD = `import { NextResponse } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';
import { requirePermission } from '@/lib/security/permission-middleware';
import { importBibleBundle } from '@/app-layer/usecases/bible-import';
`;

/**
 * The plants' paths, each a path no file of the tree holds (asserted below): a plant is served in place of the file at
 * its path, so a plant at a real file's path would hide that file from the scan.
 */
/** The review's first plant: a helper reading multipart, and a route that calls only the helper. */
const HELPER = 'src/lib/bible/planted-read-archive-form.ts';
const HELPER_ROUTE = 'src/app/api/w/[workspaceSlug]/books/[bookId]/planted-archive/route.ts';
/** The review's second plant: a route whose request parameter is `r`, typed by inference alone. */
const RAW_ROUTE = 'src/app/api/w/[workspaceSlug]/books/[bookId]/planted-archive-raw/route.ts';
/** Every other way to reach a request's body, and what is not one. */
const VARIANTS = 'src/lib/bible/planted-read-request-variants.ts';
/** Final review, tests-3: a helper that takes the request through a type of its own, and a route that calls only it. */
const STRUCTURAL = 'src/lib/bible/planted-read-structural.ts';
const STRUCTURAL_ROUTE = 'src/app/api/w/[workspaceSlug]/books/[bookId]/planted-archive-structural/route.ts';
/** Final review, tests-3: a JavaScript helper (`allowJs`), whose parameter is `any`. */
const JS_HELPER = 'src/lib/bible/planted-read-upload.js';
/**
 * Fs review, tests-3: an `any` reached in TypeScript without writing one, so no-explicit-any never fires: a JavaScript
 * identity helper that launders the request, a route that reads the body of what it returns, and a `JSON.parse` holder
 * the request is put in.
 */
const LAUNDER_HELPER = 'src/lib/http/planted-same.js';
const LAUNDER_ROUTE = 'src/app/api/w/[workspaceSlug]/planted-laundered/route.ts';
const HOLDER = 'src/lib/bible/planted-read-holder.ts';
/**
 * Repair review of fs, tests-3: a computed key on an `any` receiver (a key whose TYPE names the member, in an element
 * access and in a destructuring), and a member read by name through a library function on a typed `NextRequest`:
 * `Reflect.get` and `Object.getOwnPropertyDescriptor(Request.prototype, …)`. Each was clean under tsc and ESLint and
 * reported by no rule of the scan.
 */
const COMPUTED_HOLDER_ROUTE = 'src/app/api/w/[workspaceSlug]/planted-computed-holder/route.ts';
const COMPUTED_BINDING_ROUTE = 'src/app/api/w/[workspaceSlug]/planted-computed-binding/route.ts';
const REFLECT_GET_ROUTE = 'src/app/api/w/[workspaceSlug]/planted-reflect-get/route.ts';
const DESCRIPTOR_ROUTE = 'src/app/api/w/[workspaceSlug]/planted-descriptor/route.ts';
/** The other ways a key or a library function reaches a member, and what is not one. */
const KEYED = 'src/lib/bible/planted-read-keyed.ts';

const PLANTS: Record<string, string> = {
    [HELPER]: `export async function readArchiveForm(req: Request): Promise<Uint8Array> {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return new Uint8Array(0);
    return new Uint8Array(await file.arrayBuffer());
}
`,
    [HELPER_ROUTE]: `${ROUTE_HEAD}import { readArchiveForm } from '@/lib/bible/planted-read-archive-form';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => {
        const report = await importBibleBundle(ctx, params.bookId, await readArchiveForm(req), {});
        return NextResponse.json({ report });
    }),
);
`,
    [RAW_ROUTE]: `${ROUTE_HEAD}
type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (r, { params }, ctx) => {
        const report = await importBibleBundle(ctx, params.bookId, new Uint8Array(await r.arrayBuffer()), {});
        return NextResponse.json({ report });
    }),
);
`,
    [VARIANTS]: `import type { NextRequest } from 'next/server';

export const viaNextRequest = (req: NextRequest) => req.text();
export const viaClone = (req: Request) => req.clone().json();
export const viaOptional = (req?: Request) => req?.blob();
export const viaElement = (req: Request) => req['bytes']();
export const viaMethodTaken = (req: Request) => req.arrayBuffer;
export const viaTypeParameter = <T extends Request>(req: T) => req.body;
export const viaUnion = (req: Request | URL | null) => (req instanceof Request ? req.body : null);
export const viaPickedView = (view: Pick<Request, 'json'>) => view.json();
export const viaComputed = (req: Request, key: 'url' | 'body') => req[key];
export const viaGenericKey = <K extends keyof Request>(req: Request, key: K) => req[key];
export function viaDestructuring(req: Request) {
    const { body } = req;
    return body;
}
export const viaParameterPattern = ({ formData }: Request) => formData;
export function viaRest(req: Request) {
    const { ...rest } = req;
    return rest;
}

export async function notARequest(file: File, blob: Blob, form: string, res: Response) {
    const fetched = await fetch('https://example.invalid/');
    const plain = { body: 'b', text: 't', json: 'j' };
    return [await fetched.json(), await res.text(), res.body, await new Response(form).formData(), await file.arrayBuffer(), await blob.text(), plain.body, plain.text, plain.json];
}
`,
    [STRUCTURAL]: `interface UploadRequest {
    headers: Headers;
    arrayBuffer(): Promise<ArrayBuffer>;
}
export async function readUpload(r: UploadRequest): Promise<Uint8Array> {
    return new Uint8Array(await r.arrayBuffer());
}
type FormSource = { formData(): Promise<FormData> };
export const readForm = (r: FormSource) => r.formData();
export const readBody = (r: { body: ReadableStream<Uint8Array> | null }) => r.body;
export const readPickedForm = ({ formData }: FormSource) => formData;
// a receiver behind a type parameter is judged by its constraint
export async function readUploadGeneric<R extends { arrayBuffer(): Promise<ArrayBuffer> }>(r: R): Promise<Uint8Array> {
    return new Uint8Array(await r.arrayBuffer()); // generic
}
export const readFormGeneric = <T extends { formData(): Promise<FormData> }>(r: T) => r.formData(); // generic
export const passesARequest = (req: Request) => [readUploadGeneric(req), readFormGeneric(req)];

// what a request could not be passed as, or a member it could not be: an argument's field, a string, a non-method
export const initBody = (init: RequestInit) => init.body;
export const named = (r: { text: string; json: number }) => [r.text, r.json];
export const wrongMethod = (r: { text(): number }) => r.text();
export const responseGeneric = <T extends Response>(r: T) => r.json();
export const wrongMethodGeneric = <T extends { text(): number }>(r: T) => r.text();
`,
    [STRUCTURAL_ROUTE]: `${ROUTE_HEAD}import { readUpload } from '@/lib/bible/planted-read-structural';

type Params = { workspaceSlug: string; bookId: string };

export const POST = withApiErrorHandling(
    requirePermission<Params>('bible.edit', async (req, { params }, ctx) => {
        const report = await importBibleBundle(ctx, params.bookId, await readUpload(req), {});
        return NextResponse.json({ report });
    }),
);
`,
    [JS_HELPER]: `export async function readUpload(r) {
    return new Uint8Array(await r.arrayBuffer());
}
export const readForm = (r) => r.formData();
export const notABody = (r) => r.headers;
/** @param {object} r */
export async function readObject(r) {
    return new Uint8Array(await r.arrayBuffer()); // object
}
export const readDefaulted = (r = {}) => r.formData(); // defaulted
// what declares the member is judged by its type: a fetch's answer and a Blob are not a request
export const fetchedJson = async (u) => (await fetch(u)).json();
export const blobText = () => new Blob(['x']).text();
`,
    [LAUNDER_HELPER]: `export function same(value) {
    return value;
}
`,
    [LAUNDER_ROUTE]: `import { withApiErrorHandling } from '@/lib/errors/api';
import { same } from '@/lib/http/planted-same';

export const POST = withApiErrorHandling(async (req) => {
    const r = same(req);
    return new Response(await r.arrayBuffer());
});
`,
    [HOLDER]: `export async function viaHolder(req: Request, s: string) {
    const holder = JSON.parse(s);
    holder.req = req;
    return holder.req.formData();
}
// a Response's and a File's own body members are still judged by their type, an any beside them or not
export const notThroughAny = async (res: Response, file: File, s: string) => [await res.json(), await file.text(), JSON.parse(s).headers];
`,
    [COMPUTED_HOLDER_ROUTE]: `import { withApiErrorHandling } from '@/lib/errors/api';

const READ = 'arrayBuffer' as const;

export const POST = withApiErrorHandling(async (req) => {
    const holder = JSON.parse('{}');
    holder.req = req;
    return new Response(await holder.req[READ]());
});
`,
    [COMPUTED_BINDING_ROUTE]: `import { withApiErrorHandling } from '@/lib/errors/api';

const READ = 'arrayBuffer' as const;

export const POST = withApiErrorHandling(async (req) => {
    const holder = JSON.parse('{}');
    holder.req = req;
    const { [READ]: read } = holder.req;
    return new Response(await read.call(req));
});
`,
    [REFLECT_GET_ROUTE]: `import type { NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';

export const POST = withApiErrorHandling(async (req: NextRequest) => new Response(await Reflect.get(req, 'arrayBuffer').call(req)));
`,
    [DESCRIPTOR_ROUTE]: `import type { NextRequest } from 'next/server';
import { withApiErrorHandling } from '@/lib/errors/api';

export const POST = withApiErrorHandling(async (req: NextRequest) => new Response(Object.getOwnPropertyDescriptor(Request.prototype, 'body')?.get?.call(req)));
`,
    [KEYED]: `type Member = 'json' | 'url';
enum Read {
    Form = 'formData',
}
export const viaLiteralUnion = (req: Request, key: Member) => req[key];
export const viaEnumMember = (req: Request) => req[Read.Form];
export const viaAnyString = (holder: { req: any }, key: string) => holder.req[key];
export const viaReflectUnknown = (value: unknown) => Reflect.get(value as object, 'text');
export const viaReflectKey = (req: Request, key: string) => Reflect.get(req, key);
export const viaDescriptors = (req: Request) => Object.getOwnPropertyDescriptors(Object.getPrototypeOf(req));
export const viaPrototype = (req: Request) => Reflect.apply(Request.prototype.arrayBuffer, req, []);
export const viaReflectTaken = (req: Request) => Reflect.get.call(null, req, 'json');
const { getOwnPropertyDescriptor } = Object;
export const viaDestructuredReflect = (req: Request) => getOwnPropertyDescriptor(req, 'body');

// what a key or a library function reads that is no Body member, or not a request's
export const notABodyKey = (req: Request) => [req[Read.Form === 'formData' ? 'url' : 'method'], Reflect.get(req, 'headers')];
export const numberAndSymbol = (list: any, i: number) => [list[i], list[Symbol.iterator]];
export const aResponse = (res: Response) => Reflect.get(res, 'json');
export const aRecord = (config: { text: string }) => Reflect.get(config, 'text');
export const ownKeys = (req: Request) => Reflect.ownKeys(req);
`,
};

const lineOf = (file: string, needle: string): number => {
    const lines = PLANTS[file].split('\n');
    const i = lines.findIndex((l) => l.includes(needle));
    if (i < 0) throw new Error(`${needle} is not in ${file}`);
    return i + 1;
};

let scan: IncomingBodyScan;

beforeAll(() => {
    // A real file at a plant's path would be hidden by the plant: refuse rather than scan around it.
    const tree = new Set(repoRelativeFiles());
    const taken = Object.keys(PLANTS).filter((p) => tree.has(p));
    if (taken.length > 0) throw new Error(`a plant's path is a file of the tree, which the plant would hide: ${taken.join(', ')}`);
    scan = incomingBodyReads(PLANTS);
}, 180_000);

const planted = (file: string) => scan.reads.filter((r) => r.file === file);
const tree = () => scan.reads.filter((r) => !(r.file in PLANTS));

describe('a request’s body is read by readBoundedBytes alone (the review of owner decision 10)', () => {
    it('is read nowhere else under src/, and the scan reaches the tree: it finds the reader’s own read', () => {
        // The positive control: with the Request type unresolved, or the program empty, nothing would be found anywhere.
        expect(scan.files).toBeGreaterThan(1000);
        expect(scan.candidates).toBeGreaterThan(100);
        expect(tree().filter((r) => r.file === BODY_READER_FILE).map((r) => [r.member, r.form])).toContainEqual(['body', 'member']);
        expect(incomingBodyReadProblems(tree())).toEqual([]);
    });

    it('scans every module src/ imports, in whatever tree, not src/ alone (repair review of fs)', () => {
        const population = bodyScanFiles();
        // packages/ui/src/ is imported by src/ through `@inkquisitor/ui/`; a relative import into scripts/ or a root module would be too
        expect(population.filter((f) => f.startsWith('packages/ui/src/')).length).toBeGreaterThan(10);
        expect(population).toContain(BODY_READER_FILE);
        expect(scan.files).toBeGreaterThanOrEqual(population.length);
    });

    it('finds a helper’s multipart read for a route that calls only the helper, and a route whose request is called r', () => {
        // Each plant is code that compiles in the tree, as the review's did.
        expect(scan.virtualDiagnostics).toEqual([]);
        expect(incomingBodyReadProblems([...planted(HELPER), ...planted(HELPER_ROUTE), ...planted(RAW_ROUTE)]).map((p) => p.split(' (')[0])).toEqual([
            `${HELPER}:${lineOf(HELPER, 'req.formData()')} formData`,
            `${RAW_ROUTE}:${lineOf(RAW_ROUTE, 'r.arrayBuffer()')} arrayBuffer`,
        ]);
        // The File's own arrayBuffer() in the helper is not a request's body.
        expect(planted(HELPER).map((r) => r.text)).toEqual(['req.formData']);
    });

    it('finds every other way to reach it, whatever the request is called, and nothing that is not a request', () => {
        const at = (needle: string) => lineOf(VARIANTS, needle);
        expect(planted(VARIANTS).map((r) => [r.line, r.member, r.form])).toEqual([
            [at('viaNextRequest'), 'text', 'member'],
            [at('viaClone'), 'json', 'member'],
            [at('viaOptional'), 'blob', 'member'],
            [at('viaElement'), 'bytes', 'element'],
            [at('viaMethodTaken'), 'arrayBuffer', 'member'],
            [at('viaTypeParameter'), 'body', 'member'],
            [at('viaUnion'), 'body', 'member'],
            [at('viaPickedView'), 'json', 'member'],
            // a key whose type is a union of literals is judged by the members it names; one the checker cannot narrow is reported
            [at('viaComputed'), 'body', 'element'],
            [at('viaGenericKey'), '<computed>', 'computed'],
            [at('const { body } = req'), 'body', 'destructured'],
            [at('viaParameterPattern'), 'formData', 'destructured'],
            [at('const { ...rest } = req'), '<rest>', 'computed'],
        ]);
    });

    it('finds a read through a type of the code’s own that a request is passed as, and a JavaScript helper’s (final review, tests-3)', () => {
        const at = (file: string, needle: string) => lineOf(file, needle);
        expect(planted(STRUCTURAL).map((r) => [r.line, r.member, r.form])).toEqual([
            [at(STRUCTURAL, 'r.arrayBuffer()'), 'arrayBuffer', 'member'],
            [at(STRUCTURAL, 'r.formData()'), 'formData', 'member'],
            [at(STRUCTURAL, 'r.body'), 'body', 'member'],
            [at(STRUCTURAL, '({ formData }: FormSource)'), 'formData', 'destructured'],
            [at(STRUCTURAL, 'r.arrayBuffer()); // generic'), 'arrayBuffer', 'member'],
            [at(STRUCTURAL, 'r.formData(); // generic'), 'formData', 'member'],
        ]);
        // the route calls only the helper, which is where the read is
        expect(planted(STRUCTURAL_ROUTE)).toEqual([]);
        expect(planted(JS_HELPER).map((r) => [r.line, r.member, r.form])).toEqual([
            [at(JS_HELPER, 'r.arrayBuffer()'), 'arrayBuffer', 'untyped'],
            [at(JS_HELPER, 'r.formData()'), 'formData', 'untyped'],
            [at(JS_HELPER, 'r.arrayBuffer()); // object'), 'arrayBuffer', 'untyped'],
            [at(JS_HELPER, 'r.formData(); // defaulted'), 'formData', 'untyped'],
        ]);
        expect(incomingBodyReadProblems([...planted(STRUCTURAL), ...planted(JS_HELPER)])).toHaveLength(10);
    });

    it('finds a read on an any reached in TypeScript without writing one: a JavaScript identity helper’s return, a JSON.parse holder (fs review, tests-3)', () => {
        const at = (file: string, needle: string) => lineOf(file, needle);
        // the helper reads nothing; the route reads the body of what it returns, which is the request, typed any
        expect(planted(LAUNDER_HELPER)).toEqual([]);
        expect(planted(LAUNDER_ROUTE).map((r) => [r.line, r.member, r.form])).toEqual([[at(LAUNDER_ROUTE, 'r.arrayBuffer()'), 'arrayBuffer', 'untyped']]);
        expect(planted(HOLDER).map((r) => [r.line, r.member, r.form])).toEqual([[at(HOLDER, 'holder.req.formData()'), 'formData', 'untyped']]);
        expect(incomingBodyReadProblems([...planted(LAUNDER_ROUTE), ...planted(HOLDER)])).toHaveLength(2);
    });

    it('finds a computed key by the member its type names on an any receiver, and a member read by name through Reflect or a property descriptor (repair review of fs, tests-3)', () => {
        const at = (file: string, needle: string) => lineOf(file, needle);
        // the review's four routes, each compiling with no type error (the first test asserts it for every plant)
        expect(planted(COMPUTED_HOLDER_ROUTE).map((r) => [r.line, r.member, r.form])).toEqual([[at(COMPUTED_HOLDER_ROUTE, 'holder.req[READ]()'), 'arrayBuffer', 'untyped']]);
        expect(planted(COMPUTED_BINDING_ROUTE).map((r) => [r.line, r.member, r.form])).toEqual([[at(COMPUTED_BINDING_ROUTE, '{ [READ]: read }'), 'arrayBuffer', 'untyped']]);
        expect(planted(REFLECT_GET_ROUTE).map((r) => [r.line, r.member, r.form])).toEqual([[at(REFLECT_GET_ROUTE, 'Reflect.get'), 'arrayBuffer', 'reflect']]);
        expect(planted(DESCRIPTOR_ROUTE).map((r) => [r.line, r.member, r.form])).toEqual([[at(DESCRIPTOR_ROUTE, 'getOwnPropertyDescriptor'), 'body', 'reflect']]);
        expect(incomingBodyReadProblems([COMPUTED_HOLDER_ROUTE, COMPUTED_BINDING_ROUTE, REFLECT_GET_ROUTE, DESCRIPTOR_ROUTE].flatMap(planted))).toHaveLength(4);
        expect(planted(KEYED).map((r) => [r.line, r.member, r.form])).toEqual([
            [at(KEYED, 'viaLiteralUnion'), 'json', 'element'],
            [at(KEYED, 'viaEnumMember'), 'formData', 'element'],
            [at(KEYED, 'viaAnyString'), '<computed>', 'untyped'],
            [at(KEYED, 'viaReflectUnknown'), 'text', 'untyped'],
            [at(KEYED, 'viaReflectKey'), '<computed>', 'computed'],
            [at(KEYED, 'viaDescriptors'), '<computed>', 'untyped'],
            [at(KEYED, 'viaPrototype'), 'arrayBuffer', 'member'],
            [at(KEYED, 'viaReflectTaken'), '<reflective>', 'computed'],
            [at(KEYED, '= Object;'), '<reflective>', 'computed'],
            [at(KEYED, 'viaDestructuredReflect'), 'body', 'reflect'],
        ]);
    });
});
