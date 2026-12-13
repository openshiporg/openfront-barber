-- AlterEnum
ALTER TYPE "AppointmentPaymentStatusType" ADD VALUE 'partially_refunded';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "reason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "refundOf" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Payment_refundOf_idx" ON "Payment"("refundOf");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_refundOf_fkey" FOREIGN KEY ("refundOf") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

