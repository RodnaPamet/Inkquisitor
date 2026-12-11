import type { Metadata } from 'next';
import { LegalPageView, legalMetadata } from '../legal-page';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Promise<Metadata> {
    return legalMetadata('subProcessors');
}

/** `/sub-processors` (Phase 7.4): public and signed out; see `src/components/legal/LegalDocument.tsx`. */
export default function SubProcessorsPage() {
    return <LegalPageView page="subProcessors" />;
}
