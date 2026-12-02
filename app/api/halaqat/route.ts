import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { bumpRev } from '@/lib/rev';
import { readSession } from '@/lib/auth';
import { toHalaqa } from '@/lib/serialize';
import { deletedHalaqaIds, markHalaqatDeleted } from '@/lib/halaqaTombstone';

export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'غير مصرّح' }, { status: 401 });

  const h = await req.json();
  if (!h?.teacher?.trim()) return NextResponse.json({ error: 'اسم المعلّم مطلوب' }, { status: 400 });

  const name = String(h.name || '').trim()
    || `تحفيظ ${String(h.teacher).trim()} (${h.timeSlot || 'العصر'})`;

  const data = {
    id: h.id,
    name,
    teacher: String(h.teacher).trim(),
    mosque: h.mosque || 'جامع محمد العبدالكريم — حي أُحد',
    timeSlot: h.timeSlot || 'العصر',
    /* A default for the next student added here, nothing more. The track lives
       on the student, so this is never written across the halaqa's roster. */
    track: h.track || null,
    notes: h.notes || null,
  };

  /* A page still holding a deleted halaqa must not bring it back. */
  if (data.id && (await deletedHalaqaIds(db)).has(String(data.id))) {
    return NextResponse.json({ error: 'هذه الحلقة محذوفة. حدّث الصفحة.' }, { status: 410 });
  }

  try {
    const saved = await db.halaqa.upsert({
      where: { id: data.id }, create: data, update: { ...data, id: undefined },
    });

    await db.auditLog.create({
      data: { actorId: session.sub, action: 'UPSERT_HALAQA', entity: 'halaqa',
              entityId: saved.id, after: JSON.parse(JSON.stringify(saved)) as object },
    });
    /* A write the supervisor's open pages have not seen — lib/rev. */
    await bumpRev(db);
    return NextResponse.json(toHalaqa(saved));
  } catch (e) {
    return NextResponse.json(
      { error: 'تعذّر الحفظ', detail: e instanceof Error ? e.message.split('\n')[0] : '' },
      { status: 500 });
  }
}

/** Deleting a halaqa detaches its students; it never deletes a student. */
export async function DELETE(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'غير مصرّح' }, { status: 401 });

  const { id } = await req.json();
  if (!id) return NextResponse.json({ error: 'المعرّف مطلوب' }, { status: 400 });

  try {
    const n = await db.student.count({ where: { halaqaId: id } });
    await db.$transaction(async (tx) => {
      await tx.student.updateMany({ where: { halaqaId: id }, data: { halaqaId: null } });
      await tx.halaqa.delete({ where: { id } });
      await markHalaqatDeleted(tx, [id]);
    });
    await db.auditLog.create({
      data: { actorId: session.sub, action: 'DELETE_HALAQA', entity: 'halaqa', entityId: id,
              before: { detachedStudents: n } },
    });
    /* A write the supervisor's open pages have not seen — lib/rev. */
    await bumpRev(db);
    return NextResponse.json({ ok: true, detached: n });
  } catch (e) {
    return NextResponse.json(
      { error: 'تعذّر الحذف', detail: e instanceof Error ? e.message.split('\n')[0] : '' },
      { status: 500 });
  }
}
