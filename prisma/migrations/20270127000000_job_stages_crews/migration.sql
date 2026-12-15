-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "crewId" TEXT,
ADD COLUMN     "jobStage" TEXT;

-- CreateTable
CREATE TABLE "Crew" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'purple',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Crew_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Crew_companyId_idx" ON "Crew"("companyId");

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_crewId_fkey" FOREIGN KEY ("crewId") REFERENCES "Crew"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Crew" ADD CONSTRAINT "Crew_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Jobs drips now use the Jobs Pipeline columns (lib/job-stages.ts): "completed" is "complete".
UPDATE "DripSequence" SET "stageKey" = 'complete' WHERE "board" = 'job' AND "stageKey" = 'completed';
UPDATE "DripEnrollment" SET "stageKey" = 'complete' WHERE "jobId" IS NOT NULL AND "stageKey" = 'completed';
