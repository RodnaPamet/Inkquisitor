/**
 * The sub-processor list as a table (Phase 7.4). Its rows are `SUB_PROCESSORS` and its words the catalogue's, the same
 * pair `renderSubProcessorsMarkdown` writes into `docs/sub-processors.md`, so the page and the doc say the same thing.
 * A plain HTML table, not `<DataTable>`: a short, fixed legal list with no sorting, filtering or paging.
 */
import { useTranslations } from 'next-intl';
import { SUB_PROCESSOR_COLUMNS, SUB_PROCESSOR_FIELDS, SUB_PROCESSORS, isPrivacyLink } from '@/lib/legal/sub-processors';

export function SubProcessorTable() {
    const t = useTranslations('legal.subProcessors');
    return (
        <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm" id="sub-processors-table">
                <thead>
                    <tr className="border-b border-border-default">
                        {SUB_PROCESSOR_COLUMNS.map((c) => (
                            <th key={c} scope="col" className="p-2 font-semibold text-content-emphasis">
                                {t(`columns.${c}`)}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {SUB_PROCESSORS.map((p) => (
                        <tr key={p.id} className="border-b border-border-subtle align-top" data-party={p.id}>
                            {SUB_PROCESSOR_FIELDS.map((f) =>
                                f === 'name' ? (
                                    <th key={f} scope="row" className="p-2 font-medium text-content-emphasis">
                                        {t(`parties.${p.id}.${f}`)}
                                    </th>
                                ) : (
                                    <td key={f} className="p-2 text-content-default">
                                        {f === 'privacy' && isPrivacyLink(t(`parties.${p.id}.${f}`)) ? (
                                            <a href={t(`parties.${p.id}.${f}`)} className="break-all underline" rel="noopener noreferrer">
                                                {t(`parties.${p.id}.${f}`)}
                                            </a>
                                        ) : (
                                            t(`parties.${p.id}.${f}`)
                                        )}
                                    </td>
                                ),
                            )}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
