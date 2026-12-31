-- Subphase 10.4: validate the two CHECKs the previous migration added NOT VALID. VALIDATE CONSTRAINT takes SHARE UPDATE
-- EXCLUSIVE, which blocks no read or write of the call log while it scans.
ALTER TABLE "AiCallLog" VALIDATE CONSTRAINT "AiCallLog_provider_shape";
ALTER TABLE "AiCallLog" VALIDATE CONSTRAINT "AiCallLog_model_shape";
