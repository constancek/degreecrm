-- AlterTable
ALTER TABLE "Deal" ADD COLUMN     "appointmentCalendarId" TEXT,
ADD COLUMN     "appointmentEnd" TIMESTAMP(3),
ADD COLUMN     "appointmentUserId" TEXT,
ADD COLUMN     "googleEventId" TEXT,
ADD COLUMN     "googleEventOwnerId" TEXT,
ADD COLUMN     "syncError" TEXT,
ADD COLUMN     "syncState" TEXT NOT NULL DEFAULT 'none';

-- AlterTable
ALTER TABLE "JobEvent" ADD COLUMN     "calendarId" TEXT,
ADD COLUMN     "googleEventId" TEXT,
ADD COLUMN     "googleEventOwnerId" TEXT,
ADD COLUMN     "syncError" TEXT,
ADD COLUMN     "syncState" TEXT NOT NULL DEFAULT 'none';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "googleCalendarIds" TEXT[];

-- CreateTable
CREATE TABLE "CompanyCalendar" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'blue',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyCalendar_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CompanyCalendar_companyId_name_key" ON "CompanyCalendar"("companyId", "name");

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_appointmentUserId_fkey" FOREIGN KEY ("appointmentUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_appointmentCalendarId_fkey" FOREIGN KEY ("appointmentCalendarId") REFERENCES "CompanyCalendar"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobEvent" ADD CONSTRAINT "JobEvent_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "CompanyCalendar"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyCalendar" ADD CONSTRAINT "CompanyCalendar_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

