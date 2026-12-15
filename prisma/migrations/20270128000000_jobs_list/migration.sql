-- Phase 7 part 2 (Jobs List): when the job reached its stage, when work started, archive.
ALTER TABLE "Job" ADD COLUMN "archivedAt" TIMESTAMP(3),
ADD COLUMN "stageAt" TIMESTAMP(3),
ADD COLUMN "stageKey" TEXT,
ADD COLUMN "startedAt" TIMESTAMP(3);

-- Remodel jobs already here: the stage they're in, since their last recorded status change (else since they were made).
UPDATE "Job" j SET
  "stageKey" = CASE j."status"::text
    WHEN 'in_progress' THEN 'in_progress' WHEN 'completed' THEN 'complete' WHEN 'on_hold' THEN 'on_hold'
    WHEN 'estimating' THEN 'estimating' WHEN 'cancelled' THEN 'cancelled'
    ELSE COALESCE(j."jobStage", CASE WHEN j."startDate" IS NULL THEN 'accepted' ELSE 'scheduled' END) END,
  "stageAt" = COALESCE((SELECT max(a."createdAt") FROM "Activity" a WHERE a."jobId" = j."id" AND a."type" = 'job_status'), j."completedAt", j."createdAt"),
  "startedAt" = (SELECT min(a."createdAt") FROM "Activity" a WHERE a."jobId" = j."id" AND a."type" = 'job_status' AND a."body" IN ('Status changed to In progress', 'Moved to Project In Progress'))
WHERE j."leadId" IS NULL;
