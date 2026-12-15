-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "recurringId" TEXT;

-- CreateTable
CREATE TABLE "RecurringJob" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "firstOn" TEXT NOT NULL,
    "endsOn" TEXT,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "leadDays" INTEGER NOT NULL DEFAULT 14,
    "nextIndex" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecurringJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecurringJob_active_idx" ON "RecurringJob"("active");

-- CreateIndex
CREATE INDEX "Job_recurringId_idx" ON "Job"("recurringId");

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_recurringId_fkey" FOREIGN KEY ("recurringId") REFERENCES "RecurringJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringJob" ADD CONSTRAINT "RecurringJob_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
