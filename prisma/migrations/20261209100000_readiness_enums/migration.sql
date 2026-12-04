-- Phase 6.1 (D38): a book's publishing path, the author's choice — traditional submission or self-publishing (NULL:
-- not chosen yet). In its own migration: an enum type must commit before a statement may use it.

-- CreateEnum
CREATE TYPE "PublishingPath" AS ENUM ('TRADITIONAL', 'SELF_PUBLISHING');
