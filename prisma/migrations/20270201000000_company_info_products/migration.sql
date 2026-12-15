-- Company information (license, tax registration number, billing address) and product category / SKU / manufacturer.
ALTER TABLE "Company" ADD COLUMN "businessType" TEXT NOT NULL DEFAULT '',
ADD COLUMN "licenseNumber" TEXT NOT NULL DEFAULT '',
ADD COLUMN "taxRegNumber" TEXT NOT NULL DEFAULT '',
ADD COLUMN "showTaxReg" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "billingName" TEXT NOT NULL DEFAULT '',
ADD COLUMN "billingAddress" TEXT NOT NULL DEFAULT '';

ALTER TABLE "CatalogItem" ADD COLUMN "category" TEXT NOT NULL DEFAULT '',
ADD COLUMN "sku" TEXT NOT NULL DEFAULT '',
ADD COLUMN "manufacturer" TEXT NOT NULL DEFAULT '';
