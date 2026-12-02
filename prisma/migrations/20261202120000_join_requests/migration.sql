-- طلبات تسجيل الطلاب الجدد من الصفحة العامة، ٢ ديسمبر ٢٠٢٦.

-- CreateTable
CREATE TABLE "join_requests" (
    "id" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "national_id" TEXT NOT NULL,
    "birth_date" TEXT NOT NULL,
    "guardian_phone" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "grade" TEXT NOT NULL,
    "login_no" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "student_id" TEXT,
    "decided_by_id" TEXT,
    "decided_by_name" TEXT NOT NULL DEFAULT '',
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "join_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "join_requests_login_no_key" ON "join_requests"("login_no");
CREATE INDEX "join_requests_status_created_at_idx" ON "join_requests"("status", "created_at");
CREATE INDEX "join_requests_national_id_idx" ON "join_requests"("national_id");
