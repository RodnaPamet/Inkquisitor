-- Subphase 12.2 (D74): the sixteen kinds of entry a GAME holds beside a story's. Nothing writes one yet: a kind is written
-- once its template ships (12.4 on), so this release reads what the next one writes.
--
-- ON ITS OWN, as 20261120500000_plot_beat_kind is: a value `ALTER TYPE … ADD VALUE` adds cannot be used in the
-- transaction that adds it, and Prisma applies a file as one transaction.
--
-- EACH 'BEFORE PREMISE', IN A FINAL ORDER. The enum's order is `STORED_KINDS` (src/lib/bible/kinds.ts). A relation is
-- declared on the earlier of its two kinds and targets its own kind or a later one, so the order decides which template
-- owns every link; before the story kinds, no book template changes for a game.
--
-- ROLLING-DEPLOY SAFETY. Additive: no row holds a value until 12.4 writes one, and by then the release before it is this
-- one, whose client knows them all.
ALTER TYPE "BibleElementKind" ADD VALUE 'ENGINE_TARGET' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'TECH_BUDGET' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'UI_SCREEN' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'AUDIO_CUE' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'ART_STYLE' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'CORE_LOOP' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'SYSTEM' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'MECHANIC' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'RESOURCE' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'ABILITY' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'ITEM' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'ENEMY' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'LEVEL' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'ENCOUNTER' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'QUEST' BEFORE 'PREMISE';
ALTER TYPE "BibleElementKind" ADD VALUE 'ASSET' BEFORE 'PREMISE';
