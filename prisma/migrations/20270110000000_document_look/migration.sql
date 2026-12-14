-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "address" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "logoPath" TEXT,
ADD COLUMN     "logoVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "InvoiceItem" ADD COLUMN     "details" TEXT NOT NULL DEFAULT '';
