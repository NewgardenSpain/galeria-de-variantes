-- CreateTable
CREATE TABLE "ShopInstallation" (
    "shop" TEXT NOT NULL,
    "tenant" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopInstallation_pkey" PRIMARY KEY ("shop")
);
