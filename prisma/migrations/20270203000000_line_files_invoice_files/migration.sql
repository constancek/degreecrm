-- Attachments per proposal line, invoice attachments, company note and quantity-only on invoices.
ALTER TABLE "QuoteItem" ADD COLUMN "fileIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Invoice" ADD COLUMN "companyNote" TEXT NOT NULL DEFAULT '',
ADD COLUMN "quantityOnly" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "InvoiceFile" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "blobPath" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvoiceFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InvoiceFile_invoiceId_idx" ON "InvoiceFile"("invoiceId");
ALTER TABLE "InvoiceFile" ADD CONSTRAINT "InvoiceFile_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
