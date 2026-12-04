-- CreateEnum
CREATE TYPE "ContactMethodLabel" AS ENUM ('MOBILE', 'OFFICE', 'HOME', 'FAX', 'OTHER');


-- CreateTable
CREATE TABLE "ContactPhone" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "label" "ContactMethodLabel" NOT NULL DEFAULT 'OFFICE',
    "number" VARCHAR(50) NOT NULL,
    "extension" VARCHAR(20),
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ContactPhone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactEmail" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "label" "ContactMethodLabel" NOT NULL DEFAULT 'OFFICE',
    "address" VARCHAR(320) NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ContactEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContactPhone_contactId_idx" ON "ContactPhone"("contactId");

-- CreateIndex
CREATE INDEX "ContactEmail_contactId_idx" ON "ContactEmail"("contactId");

-- CreateIndex
CREATE INDEX "ContactEmail_address_idx" ON "ContactEmail"("address");

-- AddForeignKey
ALTER TABLE "ContactPhone" ADD CONSTRAINT "ContactPhone_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactEmail" ADD CONSTRAINT "ContactEmail_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Move existing numbers and emails into the new lists.
INSERT INTO "ContactPhone" ("id", "contactId", "label", "number", "isPrimary", "position")
SELECT gen_random_uuid()::text, "id", 'OFFICE', "phone", true, 0 FROM "Contact" WHERE "phone" IS NOT NULL AND "phone" <> '';
INSERT INTO "ContactPhone" ("id", "contactId", "label", "number", "isPrimary", "position")
SELECT gen_random_uuid()::text, "id", 'MOBILE', "mobile", ("phone" IS NULL OR "phone" = ''), 1 FROM "Contact" WHERE "mobile" IS NOT NULL AND "mobile" <> '';
INSERT INTO "ContactEmail" ("id", "contactId", "label", "address", "isPrimary", "position")
SELECT gen_random_uuid()::text, "id", 'OFFICE', "email", true, 0 FROM "Contact" WHERE "email" IS NOT NULL AND "email" <> '';
UPDATE "Contact" SET "phone" = "mobile" WHERE ("phone" IS NULL OR "phone" = '') AND "mobile" IS NOT NULL;

-- AlterTable
ALTER TABLE "Contact" DROP COLUMN "mobile";
