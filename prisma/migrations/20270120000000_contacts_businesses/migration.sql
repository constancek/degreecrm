-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "businessId" TEXT,
ADD COLUMN     "contactKind" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "emailLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "fax" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "leadSource" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "phoneLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "website" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "label" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "CustomerChannel" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Business" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "dba" TEXT NOT NULL DEFAULT '',
    "showDba" BOOLEAN NOT NULL DEFAULT false,
    "industry" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "phone" TEXT,
    "street" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT '',
    "zip" TEXT NOT NULL DEFAULT '',
    "billingSame" BOOLEAN NOT NULL DEFAULT true,
    "billStreet" TEXT NOT NULL DEFAULT '',
    "billUnit" TEXT NOT NULL DEFAULT '',
    "billCity" TEXT NOT NULL DEFAULT '',
    "billState" TEXT NOT NULL DEFAULT '',
    "billZip" TEXT NOT NULL DEFAULT '',
    "primaryContactId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "archivedAt" TIMESTAMP(3),
    "createdByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Business_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerChannel_customerId_idx" ON "CustomerChannel"("customerId");

-- CreateIndex
CREATE INDEX "CustomerChannel_value_idx" ON "CustomerChannel"("value");

-- CreateIndex
CREATE INDEX "Business_companyId_idx" ON "Business"("companyId");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerChannel" ADD CONSTRAINT "CustomerChannel_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Business" ADD CONSTRAINT "Business_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Business" ADD CONSTRAINT "Business_primaryContactId_fkey" FOREIGN KEY ("primaryContactId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Imports kept the lead source as a "Lead source: X" line in the notes; copy it into its own column (notes stay as they are).
UPDATE "Customer" SET "leadSource" = left(btrim(substring("notes" from '(?n)^Lead source: (.+)$')), 200)
WHERE "notes" ~ '(?n)^Lead source: .+$';
