/**
 * The Research page's scope picker is honest about its first page (A-32's residual, the 1.H rule that a capped read
 * says it was cut): with nothing typed it offers the first page of the book's entries by name, and the page says when
 * the book holds more than that page, so the picker can say "type to search them all"; a book that fits says nothing.
 */
import { prisma } from '@/lib/db';
import { createBook } from '@/app-layer/usecases/books';
import { createElement } from '@/app-layer/usecases/bible-elements';
import { loadResearchPage } from '@/app-layer/usecases/research-pages';
import { seedLoadBook } from '../helpers/bible-load';
import { createAccount, workspaceCtx } from '../helpers/workspaces';

afterAll(async () => {
    await prisma.$disconnect();
});

it('says the first page of entries is cut when the book holds more, and not when it does not', async () => {
    const ctx = workspaceCtx(await createAccount());
    const small = (await createBook(ctx, { title: 'Three entries' })).id;
    for (const name of ['Ada', 'Bram', 'Cass']) await createElement(ctx, small, { kind: 'CHARACTER', name });
    const fits = await loadResearchPage(ctx, small);
    expect(fits.elements).toHaveLength(3);
    expect(fits.elementsTruncated).toBe(false);

    const large = await seedLoadBook(ctx, { elements: 101, versions: 1 });
    const cut = await loadResearchPage(ctx, large.bookId);
    expect(cut.elements).toHaveLength(100);
    expect(cut.elementsTruncated).toBe(true);
});
