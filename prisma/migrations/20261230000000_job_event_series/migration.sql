-- AlterTable
ALTER TABLE "JobEvent" ADD COLUMN     "seriesId" TEXT;

-- CreateIndex
CREATE INDEX "JobEvent_seriesId_idx" ON "JobEvent"("seriesId");

