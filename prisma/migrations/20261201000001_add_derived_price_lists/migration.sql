-- CreateTable
CREATE TABLE "DerivedPriceList" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "targetPriceListId" TEXT NOT NULL,
    "basePriceListId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "baseSnapshot" TEXT NOT NULL DEFAULT '{}',
    "seededAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastResult" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DerivedPriceList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceListOverride" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "targetPriceListId" TEXT NOT NULL,
    "variantGid" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'seed',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriceListOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DerivedPriceList_targetPriceListId_key" ON "DerivedPriceList"("targetPriceListId");

-- CreateIndex
CREATE UNIQUE INDEX "PriceListOverride_targetPriceListId_variantGid_key" ON "PriceListOverride"("targetPriceListId", "variantGid");

-- CreateIndex
CREATE INDEX "PriceListOverride_shop_idx" ON "PriceListOverride"("shop");
