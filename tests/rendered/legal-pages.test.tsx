/**
 * The four public pages (Phase 7.4): each renders every section of its spec, carries the draft marker while
 * `LEGAL_PAGES_DRAFT` is on, states the model provider's retention as configured (never zero retention during the
 * beta), links the other pages and passes axe. The sub-processor page shows every party.
 */
import { render, screen, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { PublicFooter } from '@/components/legal/PublicFooter';
import { LEGAL_DOCUMENTS, LEGAL_PAGES, legalValues } from '@/lib/legal/documents';
import { SUB_PROCESSORS } from '@/lib/legal/sub-processors';
import { OPERATOR } from '@/lib/legal/operator';
import { LEGAL_PAGES_DRAFT } from '@/lib/legal/status';

jest.mock('next/link', () => ({
    __esModule: true,
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

const values = legalValues(400);

describe('the public pages', () => {
    it.each(LEGAL_PAGES)('%s renders every section of its spec, with no raw placeholder', (page) => {
        const { container } = render(<LegalDocument page={page} values={values} retention="STANDARD_BETA" />);
        expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(LEGAL_DOCUMENTS[page].length);
        expect(container.textContent).not.toMatch(/\{[a-zA-Z]+\}/);
        expect(container.textContent).toContain(OPERATOR.name);
    });

    it.each(LEGAL_PAGES)('%s has no axe violations', async (page) => {
        const { container } = render(<LegalDocument page={page} values={values} retention="ZERO_RETENTION" />);
        expect(await axe(container, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).toHaveNoViolations();
    });

    it('carries the draft marker while the pages are drafts, and not once the owner turns it off', () => {
        const { unmount } = render(<LegalDocument page="privacy" values={values} retention="STANDARD_BETA" />);
        expect(LEGAL_PAGES_DRAFT).toBe(true);
        expect(screen.getByRole('note')).toHaveTextContent('Draft — pending legal review');
        unmount();
        render(<LegalDocument page="privacy" values={values} retention="STANDARD_BETA" draft={false} />);
        expect(screen.queryByRole('note')).toBeNull();
    });

    it('states zero retention only when the configuration declares it', () => {
        const { unmount } = render(<LegalDocument page="privacy" values={values} retention="STANDARD_BETA" />);
        const beta = screen.getByTestId('retention-statement');
        expect(beta).toHaveTextContent(/closed beta/);
        expect(beta).toHaveTextContent(/not yet under zero data retention/);
        unmount();
        render(<LegalDocument page="privacy" values={values} retention="ZERO_RETENTION" />);
        expect(screen.getByTestId('retention-statement')).toHaveTextContent(/under a zero data retention arrangement/);
    });

    it('the sub-processor page lists every party', () => {
        render(<LegalDocument page="subProcessors" values={values} retention="STANDARD_BETA" />);
        const table = screen.getByRole('table');
        expect(within(table).getAllByRole('row')).toHaveLength(SUB_PROCESSORS.length + 1);
        expect(within(table).getByRole('rowheader', { name: 'Anthropic, PBC' })).toBeInTheDocument();
    });

    it('the sub-processor page says research search runs through Anthropic and links Anthropic\'s terms (owner decision 2026-12-12)', () => {
        render(<LegalDocument page="subProcessors" values={values} retention="STANDARD_BETA" />);
        const section = screen.getByRole('heading', { level: 2, name: 'Web searches for research' }).closest('section')!;
        const link = within(section).getByRole('link', { name: /Anthropic.s commercial terms/ });
        expect(link.getAttribute('href')).toMatch(/^https:\/\/www\.anthropic\.com\/legal\//);
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('the footer links the four pages and the help site', () => {
        render(<PublicFooter />);
        const nav = screen.getByRole('navigation', { name: 'Legal and help' });
        const hrefs = within(nav).getAllByRole('link').map((a) => a.getAttribute('href'));
        expect(hrefs).toEqual(['/privacy', '/terms', '/sub-processors', '/ai-use', 'https://rodnapamet.github.io/Inkquisitor/']);
    });
});
