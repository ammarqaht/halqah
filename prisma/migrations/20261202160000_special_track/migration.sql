-- المسار الخاص، ٢ ديسمبر ٢٠٢٦.
ALTER TYPE "Track" ADD VALUE 'SPECIAL';
ALTER TABLE "recitation_lines" ADD COLUMN "from_surah" TEXT;
ALTER TABLE "recitation_lines" ADD COLUMN "from_ayah" INTEGER;
ALTER TABLE "recitation_lines" ADD COLUMN "to_surah" TEXT;
ALTER TABLE "recitation_lines" ADD COLUMN "to_ayah" INTEGER;
ALTER TABLE "student_progress" ADD COLUMN "special_next" JSONB;
