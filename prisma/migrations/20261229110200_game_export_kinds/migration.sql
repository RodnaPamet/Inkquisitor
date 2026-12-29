-- Subphase 12.2 (D74, D77): what a GAME exports beside its bible and its script, and the recorded versions those files are
-- built from. In a file of its own for the reason 20261229110000_game_element_kinds gives; nothing is written with one
-- of these values before 12.4 (the spec) and 12.9 (the design document and the ink).
--
-- A BIBLE snapshot holds slugs and no ids or versions, so the spec cannot be built from it: GAME is the design with
-- both, and GAME_SCRIPT the design with the scenes the dialogue uses.
ALTER TYPE "ExportKind" ADD VALUE 'GAME_SPEC_JSON';
ALTER TYPE "ExportKind" ADD VALUE 'GAME_SPEC_MARKDOWN';
ALTER TYPE "ExportKind" ADD VALUE 'GDD_MARKDOWN';
ALTER TYPE "ExportKind" ADD VALUE 'GDD_DOCX';
ALTER TYPE "ExportKind" ADD VALUE 'GDD_PDF';
ALTER TYPE "ExportKind" ADD VALUE 'INK_SOURCE';
ALTER TYPE "ExportSnapshotKind" ADD VALUE 'GAME';
ALTER TYPE "ExportSnapshotKind" ADD VALUE 'GAME_SCRIPT';
