-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "regionId" TEXT;

-- CreateTable
CREATE TABLE "Region" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Region_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Region_name_key" ON "Region"("name");

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "Region"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Starting regions; the office can rename, add or turn these off.
INSERT INTO "Region" ("id", "name", "sortOrder") VALUES
  (gen_random_uuid()::text, 'East Coast', 1),
  (gen_random_uuid()::text, 'Midwest', 2),
  (gen_random_uuid()::text, 'South', 3),
  (gen_random_uuid()::text, 'West Coast', 4);
