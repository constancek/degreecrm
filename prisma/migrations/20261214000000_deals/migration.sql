-- Bulldog sales pipeline: deals, and activity rows that belong to a deal.
CREATE TYPE "DealStage" AS ENUM ('cold', 'warm', 'estimate_requested', 'estimate_scheduled', 'in_draft', 'proposal_sent', 'on_hold', 'rejected', 'won');

CREATE TABLE "Deal" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "title" TEXT NOT NULL,
    "stage" "DealStage" NOT NULL DEFAULT 'cold',
    "source" TEXT NOT NULL DEFAULT '',
    "valueCents" INTEGER NOT NULL DEFAULT 0,
    "appointmentAt" TIMESTAMP(3),
    "appointmentType" TEXT NOT NULL DEFAULT '',
    "appointmentWith" TEXT NOT NULL DEFAULT '',
    "jobId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "wonAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "importRef" TEXT,
    CONSTRAINT "Deal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Deal_jobId_key" ON "Deal"("jobId");
CREATE UNIQUE INDEX "Deal_importRef_key" ON "Deal"("importRef");
CREATE INDEX "Deal_companyId_stage_idx" ON "Deal"("companyId", "stage");
CREATE INDEX "Deal_customerId_idx" ON "Deal"("customerId");

ALTER TABLE "Deal" ADD CONSTRAINT "Deal_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Activity" ADD COLUMN "dealId" TEXT;
CREATE INDEX "Activity_dealId_createdAt_idx" ON "Activity"("dealId", "createdAt");
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
