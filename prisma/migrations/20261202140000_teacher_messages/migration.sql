-- رسائل المعلم إلى المشرفين وطلابه، ٢ ديسمبر ٢٠٢٦.
ALTER TABLE "admin_messages" ADD COLUMN "from_role" TEXT NOT NULL DEFAULT 'ADMIN';
ALTER TABLE "admin_messages" ADD COLUMN "admin_id" TEXT;
CREATE INDEX "admin_messages_admin_id_idx" ON "admin_messages"("admin_id");

CREATE TABLE "admin_alert_reads" (
    "admin_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_alert_reads_pkey" PRIMARY KEY ("admin_id","key")
);
