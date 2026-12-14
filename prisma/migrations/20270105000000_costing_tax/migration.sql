-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "costingIncludesTax" BOOLEAN NOT NULL DEFAULT false;

-- Keep each company measuring as before: Bulldog counted tax in the price, Degree did not.
UPDATE "Company" SET "costingIncludesTax" = true WHERE "kind" = 'remodel';
