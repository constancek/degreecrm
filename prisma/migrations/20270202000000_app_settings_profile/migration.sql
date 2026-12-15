-- Settings -> Calendar and App defaults (lib/app-settings.ts), internal lead sources, what each person does, and My profile.
ALTER TABLE "Company" ADD COLUMN "appSettings" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "LeadSourceName" ADD COLUMN "internal" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "User" ADD COLUMN "duties" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "address" TEXT NOT NULL DEFAULT '',
ADD COLUMN "emailSignature" TEXT NOT NULL DEFAULT '',
ADD COLUMN "calendarView" TEXT NOT NULL DEFAULT 'month',
ADD COLUMN "googleAppointments" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "googleJobs" BOOLEAN NOT NULL DEFAULT true;
