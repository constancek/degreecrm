-- CreateEnum
CREATE TYPE "PlanBilling" AS ENUM ('yearly', 'monthly');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('active', 'cancelled');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "billTo" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "doNotService" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "doNotServiceReason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "referredBy" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "CustomerContact" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipment" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "make" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "serial" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "installedOn" TEXT,
    "lastServicedOn" TEXT,
    "warrantyUntil" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "removed" BOOLEAN NOT NULL DEFAULT false,
    "addedByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "trade" "Trade" NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "billing" "PlanBilling" NOT NULL,
    "visitsPerYear" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerPlan" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "templateId" TEXT,
    "name" TEXT NOT NULL,
    "trade" "Trade" NOT NULL,
    "priceCents" INTEGER NOT NULL,
    "billing" "PlanBilling" NOT NULL,
    "visitsPerYear" INTEGER NOT NULL,
    "status" "PlanStatus" NOT NULL DEFAULT 'active',
    "startsOn" TEXT NOT NULL,
    "renewsOn" TEXT NOT NULL,
    "cancelledOn" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanVisit" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "dueOn" TEXT NOT NULL,
    "leadId" TEXT,
    "doneOn" TEXT,

    CONSTRAINT "PlanVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanBill" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "dueOn" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "paidOn" TEXT,
    "method" "InvoicePayMethod",
    "reference" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "PlanBill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerContact_customerId_idx" ON "CustomerContact"("customerId");

-- CreateIndex
CREATE INDEX "Equipment_propertyId_idx" ON "Equipment"("propertyId");

-- CreateIndex
CREATE INDEX "CustomerPlan_customerId_idx" ON "CustomerPlan"("customerId");

-- CreateIndex
CREATE INDEX "CustomerPlan_status_renewsOn_idx" ON "CustomerPlan"("status", "renewsOn");

-- CreateIndex
CREATE INDEX "PlanVisit_planId_idx" ON "PlanVisit"("planId");

-- CreateIndex
CREATE INDEX "PlanVisit_doneOn_dueOn_idx" ON "PlanVisit"("doneOn", "dueOn");

-- CreateIndex
CREATE INDEX "PlanBill_planId_idx" ON "PlanBill"("planId");

-- CreateIndex
CREATE INDEX "PlanBill_paidOn_dueOn_idx" ON "PlanBill"("paidOn", "dueOn");

-- AddForeignKey
ALTER TABLE "CustomerContact" ADD CONSTRAINT "CustomerContact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPlan" ADD CONSTRAINT "CustomerPlan_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPlan" ADD CONSTRAINT "CustomerPlan_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPlan" ADD CONSTRAINT "CustomerPlan_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "PlanTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVisit" ADD CONSTRAINT "PlanVisit_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CustomerPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVisit" ADD CONSTRAINT "PlanVisit_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanBill" ADD CONSTRAINT "PlanBill_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CustomerPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
