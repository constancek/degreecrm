-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "autoOff" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "blastsOff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dripsOff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailOptOut" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailSuppressed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "remindersOff" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "OutboundMessage" ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "openedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "DripSequence" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "board" TEXT NOT NULL,
    "pipelineId" TEXT,
    "stageKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DripSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DripStep" (
    "id" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "waitMinutes" INTEGER NOT NULL DEFAULT 0,
    "method" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "smsBody" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DripStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DripEnrollment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "dealId" TEXT,
    "jobId" TEXT,
    "customerId" TEXT NOT NULL,
    "stageKey" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedBy" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'active',
    "stoppedReason" TEXT,
    "stoppedAt" TIMESTAMP(3),

    CONSTRAINT "DripEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DripSend" (
    "id" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DripSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DripSequence_companyId_board_stageKey_idx" ON "DripSequence"("companyId", "board", "stageKey");

-- CreateIndex
CREATE INDEX "DripStep_sequenceId_sortOrder_idx" ON "DripStep"("sequenceId", "sortOrder");

-- CreateIndex
CREATE INDEX "DripEnrollment_dealId_idx" ON "DripEnrollment"("dealId");

-- CreateIndex
CREATE INDEX "DripEnrollment_jobId_idx" ON "DripEnrollment"("jobId");

-- CreateIndex
CREATE INDEX "DripEnrollment_customerId_idx" ON "DripEnrollment"("customerId");

-- CreateIndex
CREATE INDEX "DripEnrollment_status_idx" ON "DripEnrollment"("status");

-- CreateIndex
CREATE INDEX "DripSend_status_dueAt_idx" ON "DripSend"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "DripSend_enrollmentId_stepId_key" ON "DripSend"("enrollmentId", "stepId");

-- CreateIndex
CREATE INDEX "OutboundMessage_customerId_idx" ON "OutboundMessage"("customerId");

-- AddForeignKey
ALTER TABLE "DripSequence" ADD CONSTRAINT "DripSequence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripStep" ADD CONSTRAINT "DripStep_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "DripSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripEnrollment" ADD CONSTRAINT "DripEnrollment_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "DripSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripEnrollment" ADD CONSTRAINT "DripEnrollment_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripEnrollment" ADD CONSTRAINT "DripEnrollment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripEnrollment" ADD CONSTRAINT "DripEnrollment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripSend" ADD CONSTRAINT "DripSend_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "DripEnrollment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripSend" ADD CONSTRAINT "DripSend_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "DripStep"("id") ON DELETE CASCADE ON UPDATE CASCADE;

