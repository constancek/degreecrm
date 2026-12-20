-- AlterTable
ALTER TABLE "Company" ADD COLUMN "costsFromBooks" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Job" ADD COLUMN "booksCostsAt" TIMESTAMP(3),
ADD COLUMN "booksJobId" INTEGER;

-- CreateTable
CREATE TABLE "BooksCost" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "account" TEXT NOT NULL DEFAULT '',
    "type" TEXT,
    "code" TEXT NOT NULL DEFAULT '',
    "amountCents" INTEGER NOT NULL,

    CONSTRAINT "BooksCost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BooksCost_companyId_date_idx" ON "BooksCost"("companyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "BooksCost_jobId_key_key" ON "BooksCost"("jobId", "key");

-- AddForeignKey
ALTER TABLE "BooksCost" ADD CONSTRAINT "BooksCost_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BooksCost" ADD CONSTRAINT "BooksCost_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Companies already connected to Kathy take their costs from there.
UPDATE "Company" SET "costsFromBooks" = true WHERE "id" IN (SELECT substr("key", 11) FROM "Setting" WHERE "key" LIKE 'kathy\_key:%');
