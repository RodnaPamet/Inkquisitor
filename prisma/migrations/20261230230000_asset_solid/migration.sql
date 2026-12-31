-- Phase 14.4 (D77): the author says of an asset whether it is one solid thing. Only then may its surface have no open edge:
-- a flag or a leaf has some. False for every asset there is, as nobody has said it of any.

-- AlterTable
ALTER TABLE "GameAsset" ADD COLUMN     "solid" BOOLEAN NOT NULL DEFAULT false;
