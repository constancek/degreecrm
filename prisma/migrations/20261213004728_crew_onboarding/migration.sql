-- CreateEnum
CREATE TYPE "WorkerKind" AS ENUM ('sub', 'day_laborer');

-- CreateEnum
CREATE TYPE "WorkerStatus" AS ENUM ('invited', 'in_progress', 'submitted', 'needs_changes', 'approved', 'inactive');

-- CreateEnum
CREATE TYPE "PayType" AS ENUM ('day', 'hourly', 'job');

-- CreateEnum
CREATE TYPE "PayoutMethod" AS ENUM ('zelle', 'cashapp', 'check', 'cash', 'direct_deposit');

-- CreateEnum
CREATE TYPE "WorkerDocKind" AS ENUM ('id_front', 'id_back', 'coi', 'wc_cert', 'wc_exemption', 'license', 'other');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "agreementText" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "agreementVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "legalName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "textFrom" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "Worker" (
    "id" TEXT NOT NULL,
    "kind" "WorkerKind" NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "businessName" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "trade" TEXT NOT NULL DEFAULT '',
    "status" "WorkerStatus" NOT NULL DEFAULT 'invited',
    "payType" "PayType" NOT NULL DEFAULT 'day',
    "payRateCents" INTEGER NOT NULL DEFAULT 0,
    "companyIds" TEXT[],
    "street" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT '',
    "zip" TEXT NOT NULL DEFAULT '',
    "emergencyName" TEXT NOT NULL DEFAULT '',
    "emergencyPhone" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "reviewNote" TEXT NOT NULL DEFAULT '',
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkerInvite" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "openedAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "sendCount" INTEGER NOT NULL DEFAULT 0,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkerW9" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "businessName" TEXT NOT NULL DEFAULT '',
    "taxClass" TEXT NOT NULL,
    "llcClass" TEXT NOT NULL DEFAULT '',
    "otherClass" TEXT NOT NULL DEFAULT '',
    "exemptPayeeCode" TEXT NOT NULL DEFAULT '',
    "fatcaCode" TEXT NOT NULL DEFAULT '',
    "street" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "zip" TEXT NOT NULL,
    "tinType" TEXT NOT NULL,
    "tinEnc" TEXT NOT NULL,
    "tinLast4" TEXT NOT NULL,
    "backupWithholding" BOOLEAN NOT NULL DEFAULT false,
    "signatureName" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signedIp" TEXT NOT NULL DEFAULT '',
    "userAgent" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerW9_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkerPayout" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "method" "PayoutMethod" NOT NULL,
    "handle" TEXT NOT NULL DEFAULT '',
    "mailAddress" TEXT NOT NULL DEFAULT '',
    "bankName" TEXT NOT NULL DEFAULT '',
    "accountType" TEXT NOT NULL DEFAULT '',
    "routingEnc" TEXT NOT NULL DEFAULT '',
    "accountEnc" TEXT NOT NULL DEFAULT '',
    "accountLast4" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkerAgreement" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "textSnapshot" TEXT NOT NULL,
    "signatureName" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signedIp" TEXT NOT NULL DEFAULT '',
    "userAgent" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkerDocument" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "kind" "WorkerDocKind" NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "blobPath" TEXT NOT NULL,
    "expiresOn" TEXT,
    "info" JSONB NOT NULL DEFAULT '{}',
    "fromWorker" BOOLEAN NOT NULL DEFAULT true,
    "addedByName" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkerLog" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Worker_status_idx" ON "Worker"("status");

-- CreateIndex
CREATE INDEX "Worker_phone_idx" ON "Worker"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "WorkerInvite_token_key" ON "WorkerInvite"("token");

-- CreateIndex
CREATE INDEX "WorkerInvite_workerId_idx" ON "WorkerInvite"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkerW9_workerId_key" ON "WorkerW9"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkerPayout_workerId_key" ON "WorkerPayout"("workerId");

-- CreateIndex
CREATE INDEX "WorkerAgreement_workerId_idx" ON "WorkerAgreement"("workerId");

-- CreateIndex
CREATE INDEX "WorkerDocument_workerId_idx" ON "WorkerDocument"("workerId");

-- CreateIndex
CREATE INDEX "WorkerLog_workerId_createdAt_idx" ON "WorkerLog"("workerId", "createdAt");

-- AddForeignKey
ALTER TABLE "WorkerInvite" ADD CONSTRAINT "WorkerInvite_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkerW9" ADD CONSTRAINT "WorkerW9_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkerPayout" ADD CONSTRAINT "WorkerPayout_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkerAgreement" ADD CONSTRAINT "WorkerAgreement_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkerAgreement" ADD CONSTRAINT "WorkerAgreement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkerDocument" ADD CONSTRAINT "WorkerDocument_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkerLog" ADD CONSTRAINT "WorkerLog_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
