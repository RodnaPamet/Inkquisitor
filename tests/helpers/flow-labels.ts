/** How each link that moves a resource reads, as the structure page words it from the templates (12.7). */
import { getRelationType } from '@/lib/bible/templates';
import type { EconomyFlowType } from '@/lib/game/economy/vocabulary';

const says = (kind: 'MECHANIC' | 'CORE_LOOP' | 'RESOURCE', type: EconomyFlowType) => getRelationType(kind, type)!.label;
export const flowLabels: Record<EconomyFlowType, string> = {
    produces: says('MECHANIC', 'produces'),
    consumes: says('MECHANIC', 'consumes'),
    pays_out: says('CORE_LOOP', 'pays_out'),
    converts_to: says('RESOURCE', 'converts_to'),
    pays_for: says('RESOURCE', 'pays_for'),
    earned_from: says('RESOURCE', 'earned_from'),
};
