-- Phase 6.2 (D39): what an export builds, its life, and what its recorded version holds. In their own migration: an
-- enum type must commit before a statement may use it.

-- CreateEnum
CREATE TYPE "ExportKind" AS ENUM ('MANUSCRIPT_DOCX', 'EPUB', 'PRINT_PDF', 'BIBLE_PDF', 'BIBLE_MARKDOWN');

-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ExportSnapshotKind" AS ENUM ('MANUSCRIPT', 'BIBLE');
