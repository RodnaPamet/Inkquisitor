-- Phase 6.H-a (#86): the manuscript as plain Markdown. In its own migration: an enum value must commit before a
-- statement may use it. No production users yet, so the rolling-deploy rule for enum values (Phase 7) does not bind.

-- AlterEnum
ALTER TYPE "ExportKind" ADD VALUE 'MANUSCRIPT_MARKDOWN';
