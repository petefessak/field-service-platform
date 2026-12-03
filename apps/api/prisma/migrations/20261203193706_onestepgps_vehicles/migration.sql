-- CreateEnum
CREATE TYPE "LocationSource" AS ENUM ('PHONE', 'VEHICLE');

-- AlterEnum
ALTER TYPE "IntegrationSystem" ADD VALUE 'ONESTEPGPS';

-- AlterTable
ALTER TABLE "TimeSegment" ADD COLUMN     "startLocationSource" "LocationSource";

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "provider" VARCHAR(20) NOT NULL DEFAULT 'ONESTEPGPS',
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "workerId" TEXT,
    "lastLatitude" DOUBLE PRECISION,
    "lastLongitude" DOUBLE PRECISION,
    "lastSpeed" DOUBLE PRECISION,
    "lastHeading" INTEGER,
    "lastReportedAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehiclePoint" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "reportedAt" TIMESTAMP(3) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "speed" DOUBLE PRECISION,

    CONSTRAINT "VehiclePoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_externalId_key" ON "Vehicle"("externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_workerId_key" ON "Vehicle"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "VehiclePoint_vehicleId_reportedAt_key" ON "VehiclePoint"("vehicleId", "reportedAt");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehiclePoint" ADD CONSTRAINT "VehiclePoint_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
