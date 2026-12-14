-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "heardFrom" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "LeadSourceName" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadSourceName_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeadSourceName_companyId_name_key" ON "LeadSourceName"("companyId", "name");

-- AddForeignKey
ALTER TABLE "LeadSourceName" ADD CONSTRAINT "LeadSourceName_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

