-- Subphase 10.4 (decision D76): every call record names the model PROVIDER it went to, and the model id's shape is
-- widened to the shapes other providers use (`src/lib/ai/model-id.ts`: an optional `org/` before the name, an optional
-- `:tag` after it, at most 100 characters).
--
-- `provider` carries the DEFAULT 'anthropic' for one release: the release before this one writes no provider while a
-- roll is under way, and its rows read as the one provider there was. A later forward migration drops the default once
-- no older release can run. Adding a column with a constant default rewrites nothing.
--
-- Both CHECKs go in NOT VALID, so this file takes its ACCESS EXCLUSIVE lock for no scan of the table; the next
-- migration validates them under SHARE UPDATE EXCLUSIVE, which blocks no read or write.

ALTER TABLE "AiCallLog" ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'anthropic';

ALTER TABLE "AiCallLog"
    ADD CONSTRAINT "AiCallLog_provider_shape" CHECK ("provider" ~ '^[a-z][a-z0-9-]{1,39}$') NOT VALID;

-- The model id: the pattern of `MODEL_ID_PATTERN_SOURCE` and the bound `MODEL_ID_MAX_LENGTH`, spelt alike
-- (`tests/integration/ai-call-log-provider.test.ts` compares them).
ALTER TABLE "AiCallLog" DROP CONSTRAINT "AiCallLog_model_shape";

ALTER TABLE "AiCallLog"
    ADD CONSTRAINT "AiCallLog_model_shape"
    CHECK ("model" ~ '^(?:[a-z0-9]+(?:[._-][a-z0-9]+)*/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?::[a-z0-9]+(?:[._-][a-z0-9]+)*)?$' AND char_length("model") <= 100) NOT VALID;
