-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "autoConfig" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "AutoMessageLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AutoMessageLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutoMessageLog_companyId_kind_idx" ON "AutoMessageLog"("companyId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "AutoMessageLog_kind_recordId_key_key" ON "AutoMessageLog"("kind", "recordId", "key");

