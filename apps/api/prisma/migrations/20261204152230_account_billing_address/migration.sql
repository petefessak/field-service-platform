-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "billingAddress1" TEXT,
ADD COLUMN     "billingAddress2" TEXT,
ADD COLUMN     "billingCity" TEXT,
ADD COLUMN     "billingCountry" TEXT,
ADD COLUMN     "billingEmail" TEXT,
ADD COLUMN     "billingName" TEXT,
ADD COLUMN     "billingSameAsMain" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "billingState" TEXT,
ADD COLUMN     "billingZip" TEXT;
