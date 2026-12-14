-- Remember where a record came from when it's copied in from another system (DripJobs), so an import can't run twice.
ALTER TABLE "Customer" ADD COLUMN "importRef" TEXT;
ALTER TABLE "Job" ADD COLUMN "importRef" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "importRef" TEXT;
ALTER TABLE "InvoicePayment" ADD COLUMN "importRef" TEXT;
ALTER TABLE "Activity" ADD COLUMN "importRef" TEXT;

CREATE UNIQUE INDEX "Customer_importRef_key" ON "Customer"("importRef");
CREATE UNIQUE INDEX "Job_importRef_key" ON "Job"("importRef");
CREATE UNIQUE INDEX "Invoice_importRef_key" ON "Invoice"("importRef");
CREATE UNIQUE INDEX "InvoicePayment_importRef_key" ON "InvoicePayment"("importRef");
CREATE UNIQUE INDEX "Activity_importRef_key" ON "Activity"("importRef");
