-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "bccOnReceipt" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "emailFrom" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "notifyOff" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "replyEmail" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "sendMode" TEXT NOT NULL DEFAULT 'test',
ADD COLUMN     "testEmails" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "testPhones" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "MessageTemplate" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboundMessage" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "jobId" TEXT,
    "channel" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "cc" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "attachPdf" BOOLEAN NOT NULL DEFAULT false,
    "sendAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboundMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotifyPref" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "inApp" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT false,
    "text" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "NotifyPref_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MessageTemplate_companyId_key_key" ON "MessageTemplate"("companyId", "key");

-- CreateIndex
CREATE INDEX "OutboundMessage_status_sendAt_idx" ON "OutboundMessage"("status", "sendAt");

-- CreateIndex
CREATE INDEX "OutboundMessage_kind_recordId_idx" ON "OutboundMessage"("kind", "recordId");

-- CreateIndex
CREATE UNIQUE INDEX "NotifyPref_userId_event_key" ON "NotifyPref"("userId", "event");

-- AddForeignKey
ALTER TABLE "MessageTemplate" ADD CONSTRAINT "MessageTemplate_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotifyPref" ADD CONSTRAINT "NotifyPref_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Degree of Comfort already texts and emails its customers: it stays live. Bulldog starts in test mode.
UPDATE "Company" SET "sendMode" = 'live' WHERE "kind" = 'service';
