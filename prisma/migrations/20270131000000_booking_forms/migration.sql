-- CreateTable
CREATE TABLE "BookingForm" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "hideDetails" BOOLEAN NOT NULL DEFAULT false,
    "hideDates" BOOLEAN NOT NULL DEFAULT false,
    "allowPhotos" BOOLEAN NOT NULL DEFAULT true,
    "requirePhotos" BOOLEAN NOT NULL DEFAULT false,
    "photosLabel" TEXT NOT NULL DEFAULT '',
    "showSocials" BOOLEAN NOT NULL DEFAULT false,
    "showCompany" BOOLEAN NOT NULL DEFAULT false,
    "leadSource" TEXT NOT NULL DEFAULT '',
    "thankYouUrl" TEXT NOT NULL DEFAULT '',
    "dripSequenceId" TEXT,
    "days" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "questions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingForm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppointmentRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "formId" TEXT,
    "formName" TEXT NOT NULL,
    "dealId" TEXT,
    "customerId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "details" TEXT NOT NULL DEFAULT '',
    "preferredDate" TEXT NOT NULL DEFAULT '',
    "alternateDate" TEXT NOT NULL DEFAULT '',
    "times" TEXT[],
    "answers" JSONB NOT NULL DEFAULT '[]',
    "smsConsent" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppointmentRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingForm_slug_key" ON "BookingForm"("slug");

-- CreateIndex
CREATE INDEX "BookingForm_companyId_idx" ON "BookingForm"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentRequest_dealId_key" ON "AppointmentRequest"("dealId");

-- CreateIndex
CREATE UNIQUE INDEX "AppointmentRequest_clientId_key" ON "AppointmentRequest"("clientId");

-- CreateIndex
CREATE INDEX "AppointmentRequest_formId_idx" ON "AppointmentRequest"("formId");

-- CreateIndex
CREATE INDEX "AppointmentRequest_ip_createdAt_idx" ON "AppointmentRequest"("ip", "createdAt");

-- AddForeignKey
ALTER TABLE "BookingForm" ADD CONSTRAINT "BookingForm_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentRequest" ADD CONSTRAINT "AppointmentRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentRequest" ADD CONSTRAINT "AppointmentRequest_formId_fkey" FOREIGN KEY ("formId") REFERENCES "BookingForm"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentRequest" ADD CONSTRAINT "AppointmentRequest_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppointmentRequest" ADD CONSTRAINT "AppointmentRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

