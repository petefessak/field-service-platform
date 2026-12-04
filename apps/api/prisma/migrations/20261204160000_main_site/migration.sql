-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "isMain" BOOLEAN NOT NULL DEFAULT false;


-- Give every existing account without a site a Main site from its address.
INSERT INTO "Site" ("id", "accountId", "name", "isMain", "address1", "address2", "city", "state", "zip", "updatedAt")
SELECT gen_random_uuid()::text, a."id", 'Main', true, a."address1", a."address2", a."city", a."state", a."zip", CURRENT_TIMESTAMP
FROM "Account" a
WHERE NOT EXISTS (SELECT 1 FROM "Site" s WHERE s."accountId" = a."id");
