-- AlterTable
ALTER TABLE "CatalogItem" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'service';

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "workOrderToken" TEXT;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "depositCents" INTEGER,
ADD COLUMN     "propertyId" TEXT;

-- AlterTable
ALTER TABLE "QuoteItem" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'service',
ADD COLUMN     "measurements" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "QuoteMilestone" ADD COLUMN     "cents" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Job_workOrderToken_key" ON "Job"("workOrderToken");

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

