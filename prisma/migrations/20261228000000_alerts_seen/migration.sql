-- AlterTable
ALTER TABLE "User" ADD COLUMN     "alertsSeenAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Activity_type_createdAt_idx" ON "Activity"("type", "createdAt");

