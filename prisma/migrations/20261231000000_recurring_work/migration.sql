-- CreateTable
CREATE TABLE "RecurringWork" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "title" TEXT NOT NULL,
    "trade" "Trade" NOT NULL,
    "rule" TEXT NOT NULL,
    "startsOn" TEXT NOT NULL,
    "endsOn" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringWork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringVisit" (
    "id" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "dueOn" TEXT NOT NULL,
    "leadId" TEXT,
    "doneOn" TEXT,
    "skipped" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "RecurringVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecurringWork_customerId_idx" ON "RecurringWork"("customerId");

-- CreateIndex
CREATE INDEX "RecurringWork_active_endsOn_idx" ON "RecurringWork"("active", "endsOn");

-- CreateIndex
CREATE INDEX "RecurringVisit_doneOn_dueOn_idx" ON "RecurringVisit"("doneOn", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringVisit_workId_dueOn_key" ON "RecurringVisit"("workId", "dueOn");

-- AddForeignKey
ALTER TABLE "RecurringWork" ADD CONSTRAINT "RecurringWork_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringWork" ADD CONSTRAINT "RecurringWork_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringVisit" ADD CONSTRAINT "RecurringVisit_workId_fkey" FOREIGN KEY ("workId") REFERENCES "RecurringWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringVisit" ADD CONSTRAINT "RecurringVisit_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

