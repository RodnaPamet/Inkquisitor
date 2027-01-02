/**
 * The recombination plan API's request shapes (Phase 8.3; D55, D63). Strict: an unknown member is a 400. Every change
 * names `expectedVersion`, the plan's version the page read (409 VERSION_CONFLICT otherwise). Raw text is bounded
 * before it is sanitised (`RAW_INPUT_FACTOR`).
 */
import { z } from 'zod';
import { RAW_INPUT_FACTOR } from '@/lib/bible/field-values';
import { PLAN_OPERATORS } from '@/lib/patterns/plans/compose';

export const PLAN_TITLE_MAX = 120;
export const PLAN_NOTES_MAX = 4_000;

const ExpectedVersion = z.number().int().min(1).max(2_147_483_647);
const Id = z.string().min(1).max(64);
const Part = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
const PlanPart = z.string().regex(/^p[1-6]:[a-z][a-z0-9_]{0,31}$/);

export const CreatePlanInput = z
    .object({
        title: z.string().max(PLAN_TITLE_MAX * RAW_INPUT_FACTOR),
        notes: z.string().max(PLAN_NOTES_MAX * RAW_INPUT_FACTOR).nullish(),
    })
    .strict();

export const UpdatePlanInput = z
    .object({
        expectedVersion: ExpectedVersion,
        title: z.string().max(PLAN_TITLE_MAX * RAW_INPUT_FACTOR).optional(),
        notes: z.string().max(PLAN_NOTES_MAX * RAW_INPUT_FACTOR).nullish(),
    })
    .strict();

export const DeletePlanInput = z.object({ expectedVersion: ExpectedVersion }).strict();

export const AddPatternInput = z
    .object({
        expectedVersion: ExpectedVersion,
        patternKey: z.string().regex(/^[A-Z][A-Za-z0-9]{0,47}$/),
        /** How it joins the pattern before it; omitted for the first. */
        operator: z.enum(PLAN_OPERATORS).nullish(),
        /** OVERLAY only: which of its roles an earlier plan role plays. */
        shares: z.array(z.object({ role: Part, planRole: PlanPart }).strict()).max(4).optional(),
    })
    .strict();

export const RepinInput = z.object({ expectedVersion: ExpectedVersion, position: z.number().int().min(1).max(6) }).strict();

export const BindRoleInput = z.object({ expectedVersion: ExpectedVersion, roleKey: PlanPart, elementId: Id.nullable() }).strict();

export const SetStepInput = z.object({ expectedVersion: ExpectedVersion, stepKey: PlanPart, beatId: Id.nullable(), skipped: z.boolean().optional() }).strict();
