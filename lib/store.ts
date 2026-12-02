'use client';
/* Client-side store — a stand-in for Prisma until BUILD_PLAN phase 1 lands.
   It starts EMPTY on purpose: the supervisor populates it by importing his own
   workbook, which is the only honest way to test the importer. */
import { useSyncExternalStore } from 'react';
import type {
  Student, Halaqa, PointTxn, PointCodeBatch, PointCode, TxnKind, Gift, Order,
  Exam, TajweedTopic, CurriculumDay, StudentPlan,
  ExamBooking, ExamQuestion,
} from './types';
import { SEED_TAJWEED_TOPIC } from './types';
import { dayCountFor, DEFAULT_EXAM_DAYS } from './curriculum';
import type { IssuedAccount } from './credentials';
import {
  earnsPoints, generateCodes, codeState, purchaseBlock, EXAM_TYPE_AR,
  type PurchaseBlock, type ExamType,
} from './points';

/** The Arabic name of an exam type, tolerant of a value the enum does not know. */
const EXAM_LABEL = (t: string) => EXAM_TYPE_AR[t as ExamType] ?? t;

export type DB = {
  students: Student[];
  halaqat: Halaqa[];
  /** Append-only. SPEC.md §3.5: never update a row, never delete one. */
  txns: PointTxn[];
  batches: PointCodeBatch[];
  codes: PointCode[];
  gifts: Gift[];
  orders: Order[];
  exams: Exam[];
  bookings: ExamBooking[];
  examQuestions: ExamQuestion[];
  /** Reference data, loaded once from «منهج الحفظ.xlsx» and rarely touched. */
  curriculum: CurriculumDay[];
  /** Who was issued which level, and when. The days themselves live in the
      curriculum — a plan never carries its own copy of them (SPEC.md §3.3). */
  plans: StudentPlan[];
  /** Admin-managed; seeded with the one topic the client records today. */
  tajweedTopics: TajweedTopic[];
  importedAt: string | null;
  sourceFile: string | null;
};

const EMPTY: DB = {
  students: [], halaqat: [], txns: [], batches: [], codes: [], gifts: [], orders: [], exams: [], bookings: [], examQuestions: [],
  curriculum: [], plans: [],
  tajweedTopics: [{ id: 'tt1', name: SEED_TAJWEED_TOPIC, active: true }],
  importedAt: null, sourceFile: null,
};
const KEY = 'halqah.db.v1';

/* An id only has to be unique inside one browser's store. When Prisma lands
   these become bigserial and this helper disappears with the module. */
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

let db: DB = EMPTY;
let loaded = false;
const subs = new Set<() => void>();

/* Exams written before tajweed exams could carry several topics hold a single
   `tajweedTopic`. Read it forward rather than dropping what was recorded. */
function migrate(d: DB): DB {
  const exams = d.exams.map((e) => {
    if (Array.isArray((e as { tajweedTopics?: unknown }).tajweedTopics)) return e;
    const old = (e as unknown as { tajweedTopic?: string | null }).tajweedTopic;
    return { ...e, tajweedTopics: old ? [old] : [] };
  });
  /* Stores written while plans still carried per-student overrides keep a
     `planOverrides` array the schema no longer has. Drop it rather than let it
     ride along invisibly — the level's curriculum is the whole sheet now. */
  const { planOverrides: _dropped, ...rest } = d as DB & { planOverrides?: unknown };
  return { ...rest, exams };
}

function load(): DB {
  if (loaded) return db;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) db = migrate({ ...EMPTY, ...JSON.parse(raw) });
  } catch { /* private mode — stay in memory */ }
  return db;
}

/* ── The server copy ──────────────────────────────────────────────────────
   localStorage is the CACHE now, not the record. Eleven of these lists — the
   points ledger, every exam, every plan, the curriculum, the store — existed
   only in one browser profile on one machine. Opening the system on another
   device showed an empty system, and clearing site data wiped a term's work.

   Reads hydrate from the server once on boot; writes go back to it, coalesced,
   so a burst of edits is one request rather than thirty. The system belongs to
   one supervisor, so last write wins — what matters is that the write lands
   somewhere every device reads from. */

/** The lists the server owns. Students and halaqat already had their own API. */
/* المنهج ليس منها — وهو أثقل ما كان فيها.
   3,572 rows, 520 KB and seventy-three seconds against the live database, on
   every page load, for a table only the plans and exam screens read. It is
   server-owned now: `GET /api/curriculum` serves it with an ETag, the screens
   that need it ask `ensureCurriculum()`, and the two paths that WRITE it — an
   import, and an edit to one level — say so explicitly. */
const SYNCED = [
  'txns', 'batches', 'codes', 'gifts', 'orders', 'exams', 'examQuestions',
  'bookings', 'plans', 'tajweedTopics',
] as const;

/* ── ما لم يبلغ الخادم بعد ────────────────────────────────────────────────
   The hydrate below has to answer one question about every list: is the server
   empty because it never received this browser's work, or because somebody
   deleted it? Answering it by LENGTH — «فارغ عند الخادم وعندي صفوف ⇒ احمل
   صفوفي» — made emptying a list impossible. Delete the last gift and the next
   browser to open, any of the four supervisors', would hand its stale copy
   straight back and everyone would see the gifts return.

   So the browser records what it has actually failed to send. A commit marks
   the lists it touched; a save that lands clears them. Then a list this device
   has nothing outstanding on takes the server's word — including the server's
   word that it is empty — and a list with unsent rows still carries them,
   which is the whole and only purpose of the rule. */
const UNSENT_KEY = 'halqah.unsent.v1';
let unsent = new Set<string>();
let unsentLoaded = false;

function readUnsent(): Set<string> {
  if (unsentLoaded) return unsent;
  unsentLoaded = true;
  try {
    const raw = localStorage.getItem(UNSENT_KEY);
    const v = raw ? JSON.parse(raw) : [];
    if (Array.isArray(v)) unsent = new Set(v.map(String));
  } catch { /* private mode — an empty set is the safe reading */ }
  return unsent;
}

function writeUnsent() {
  try {
    if (unsent.size) localStorage.setItem(UNSENT_KEY, JSON.stringify([...unsent]));
    else localStorage.removeItem(UNSENT_KEY);
  } catch { /* as above — it survives in memory for this tab at least */ }
}

type SyncState = 'idle' | 'saving' | 'saved' | 'offline' | 'unauthorized';
let syncState: SyncState = 'idle';
let hydrated = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;

/* The students ride along — not to be written (that is /api/import's job) but
   so the server can recognise a boy this browser names by an id it minted
   itself. Without them a stale cache's exams are unidentifiable and dropped. */
/* The roster goes up WHOLE.
   It used to be sent as `{id, dedupeKey}` — enough for the server to match a
   boy it already knew, and nothing else. So a student added through «إضافة
   طالب» never reached the database at all: he sat in one browser's storage,
   invisible on every other device, and no account could be issued to a boy the
   server had never heard of. The same silence swallowed every EDIT — a
   corrected name, a changed track, a national id typed in later.
   The server still refuses to DELETE a student from a save; it now accepts the
   ones it is given. */
const slice = (d: DB) => ({
  ...Object.fromEntries(SYNCED.map((k) => [k, d[k]])),
  students: d.students,
  /* Halaqat went up nowhere either — they were read from the server and never
     written back, so adding a halaqa, renaming one, or deleting one changed
     nothing beyond the browser it was done in. */
  halaqat: d.halaqat,
  /* Only when this browser changed it. Sending an empty list from a device
     that never loaded it is how a save would ask the server to delete the
     curriculum — which the 409 guard would refuse, blocking every save. */
  ...(curriculumDirty ? { curriculum: d.curriculum } : {}),
});

function setSync(s: SyncState) { syncState = s; subs.forEach((f) => f()); }

/** Set when this browser has CHANGED the curriculum and the change must go up.
    Otherwise the save says nothing about it and the server leaves it alone —
    which is what every ordinary save does. */
let curriculumDirty = false;

/** Fetched once per session, and re-fetched for free after that: the endpoint
    answers 304 to a browser holding this term's. */
let curriculumLoaded = false;
let curriculumInFlight: Promise<void> | null = null;

/** Screens that read `db.curriculum` call this first. */
export function ensureCurriculum(): Promise<void> {
  if (curriculumLoaded) return Promise.resolve();
  if (curriculumInFlight) return curriculumInFlight;
  curriculumInFlight = fetch('/api/curriculum')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (j?.curriculum) {
        const cur = load();
        commit({ ...cur, curriculum: j.curriculum });
        curriculumLoaded = true;
      }
    })
    .catch(() => { /* the screen shows its empty state */ })
    .finally(() => { curriculumInFlight = null; });
  return curriculumInFlight;
}

/* WHO is doing this.
   Every row that records a person — a plan issued, points granted, a code
   batch created — used to fall back to the literal word «المشرف», which said
   everything while there was one account and nothing once there were four.
   Set once when the session is known; every default below reads it. */
let actor = 'المشرف';
export function setActor(name: string | null) { if (name) actor = name; }

/** Accounts the last save created, waiting to be shown once. */
let newAccounts: IssuedAccount[] = [];
let accountsWithoutId: string[] = [];

/* ── رقم النسخة، وما كانت عليه البيانات ─────────────────────────────────
   «ما يقدر يطبع الخطة … ولا يغير مستواه» (client, 5 Oct 2026) — two machines
   open, and the older page's save put its morning copy back over everything.

   The server now numbers its data (lib/rev) and refuses a save built on an
   older number. When it does, this page fetches the newer data and REBASES:
   for every list, row by row, against `base` — what the server held the last
   time this page was in step with it:
     · a row this page changed (not the same object as in `base`) keeps this
       page's version;
     · a row this page deleted (in `base`, gone here) stays deleted;
     · everything else takes the server's version — including rows added or
       deleted from the other machine.
   Then it saves again, now on the current number. */
let serverRev: number | null = null;
type Rowed = { id?: string };
const MERGED = [...SYNCED, 'students', 'halaqat'] as const;
let base: Record<string, Map<string, Rowed>> | null = null;

/** `base` := the rows of `d` that the server holds (`onServer`, default `d`).
    Taken from what this page actually holds — after `migrate`, which may hand
    back new objects — so an untouched row compares as untouched; but only for
    ids the server has, so a row carried up unsent is never mistaken for one
    the server deleted. */
function snapshot(d: Record<string, unknown>, onServer: Record<string, unknown> = d) {
  base = {};
  for (const k of MERGED) {
    const ids = new Set(((onServer[k] ?? []) as Rowed[]).filter((r) => r.id).map((r) => String(r.id)));
    const rows = (d[k] ?? []) as Rowed[];
    base[k] = new Map(rows.filter((r) => r.id && ids.has(String(r.id))).map((r) => [String(r.id), r]));
  }
}

/** Server rows, with this page's own edits and deletions laid on top. */
export function rebaseList<T extends Rowed>(server: T[], local: T[], was: Map<string, Rowed>): T[] {
  const mine = new Map(local.filter((r) => r.id).map((r) => [String(r.id), r]));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const r of server) {
    const id = r.id == null ? null : String(r.id);
    if (id == null) { out.push(r); continue; }
    seen.add(id);
    const l = mine.get(id);
    if (l && l !== was.get(id)) out.push(l);           // changed here — ours
    else if (!l && was.has(id)) continue;              // deleted here — stays deleted
    else out.push(r);                                  // untouched here — theirs
  }
  for (const [id, l] of mine) {
    if (seen.has(id)) continue;
    if (was.has(id) && was.get(id) === l) continue;    // deleted THERE, untouched here
    out.push(l);                                       // new here, or changed here
  }
  return out;
}

let rebasing = 0;
async function rebaseOnServer(): Promise<boolean> {
  if (!base || rebasing >= 3) return false;
  rebasing++;
  const res = await fetch('/api/state', { cache: 'no-store' });
  if (!res.ok) return false;
  const remote = await res.json();
  const cur = db as unknown as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...cur };
  for (const k of MERGED) {
    if (!Array.isArray(remote[k])) continue;
    merged[k] = rebaseList(remote[k] as Rowed[], (cur[k] ?? []) as Rowed[], base[k] ?? new Map());
  }
  /* The teacher account on a halaqa is the server's alone (ASSIGN in
     /api/admin/teachers) — the save never sends it, so a local copy is never
     confirmed and must not win a rebase. */
  if (Array.isArray(remote.halaqat)) {
    const srv = new Map((remote.halaqat as Halaqa[]).map((h) => [h.id, h]));
    merged.halaqat = ((merged.halaqat ?? []) as Halaqa[]).map((h) => {
      const r = srv.get(h.id);
      return r ? { ...h, teacherId: r.teacherId ?? null, ...(h.teacherId !== (r.teacherId ?? null) ? { teacher: r.teacher, name: r.name } : {}) } : h;
    });
  }
  db = migrate(merged as unknown as DB);
  serverRev = typeof remote.rev === 'number' ? remote.rev : null;
  snapshot(db as unknown as Record<string, unknown>, remote);
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* quota — surfaced on next commit */ }
  subs.forEach((f) => f());
  return true;
}

/** Take what the server wrote on its own (an accepted registration, say) into
    this page, keeping this page's unsent edits on top. */
export async function pullFromServer(): Promise<void> {
  if (!hydrated) return;
  if (inFlight) await inFlight;
  rebasing = 0;
  try { await rebaseOnServer(); } catch { /* offline — the next hydrate picks it up */ }
  rebasing = 0;
  /* Edits still owed to the server are now part of `base`; send them now, or a
     later rebase would read them as untouched and take the server's copy. */
  if (readUnsent().size) schedulePush();
}

async function pushNow(): Promise<void> {
  setSync('saving');
  try {
    const sent = db;
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...slice(sent), rev: serverRev }),
    });
    /* Built on an older copy — another page or machine saved since. Take the
       newer data, keep this page's own changes on top, and save again. */
    if (res.status === 409) {
      const body = await res.clone().json().catch(() => ({}));
      if (body?.stale) {
        if (await rebaseOnServer()) { await pushNow(); return; }
        setSync('offline');
        return;
      }
    }
    if (res.ok) { rebasing = 0; snapshot(sent as unknown as Record<string, unknown>); }
    /* A lapsed session is NOT «offline». Reported as one, the supervisor is
       told his work is safe and will send itself later — and it never does,
       because nothing is wrong with the connection and nobody signs back in.
       That is how an upload came back «تم الاستيراد» with an empty server. */
    /* 409 is the server refusing to be emptied by a device that has nothing.
       It is not an error to show the supervisor — it is the guard working —
       but it must not read as «saved» either. */
    setSync(res.status === 401 ? 'unauthorized'
      : res.status === 409 ? 'idle'
      : res.ok ? 'saved' : 'offline');
    /* The save landed, so nothing is outstanding any more: this browser and the
       server now agree, and the next hydrate may take the server's word for
       every list — an empty one included. A 401, a 409 or a dead connection
       leaves the marks standing, which is exactly when they are needed. */
    if (res.ok) {
      readUnsent(); unsent.clear(); writeUnsent();
      /* والمنهج معها: علامته تُرفع عند استيراده أو تعديل مستوى منه، وتبقى
         مرفوعة لو لم تُمسح هنا — فيرسل المتصفّح ٣٥٧٢ صفًّا مع كل حفظ بعده،
         وهي أثقل ما كان في الحمل وأُخرج منه لهذا السبب بعينه. */
      curriculumDirty = false;
    }
    /* If the server could not place some rows, say so — a save that keeps two
       thirds of what it was given must not read as a clean save. */
    if (res.ok) {
      try {
        const body = await res.json();
        lastOrphaned = body?.orphaned ?? 0;
        /* The number this page is now in step with — sent with the next save. */
        if (typeof body?.rev === 'number') serverRev = body.rev;
        /* A new boy's account is created by the save itself. The supervisor
           has to be TOLD his number — it is what goes on the card — so it is
           held here until a screen has shown it. */
        const fresh = (body?.newAccounts ?? []) as IssuedAccount[];
        if (fresh.length) newAccounts = [...newAccounts, ...fresh];
        const noId = (body?.accountsWithoutId ?? []) as string[];
        if (noId.length) accountsWithoutId = [...accountsWithoutId, ...noId];
      } catch { lastOrphaned = 0; }
    }
  } catch {
    /* No connection. The cache still holds it, and the next successful save
       carries everything — this is a whole-state PUT, not a diff. */
    setSync('offline');
  }
}

/* حساب المطوّر (lib/dev): every write is refused by the middleware, so this
   page does not try — edits stay on this screen, and nothing reports a failed
   save that was never going to land. */
let previewMode = false;
export function setPreviewMode(on: boolean) { previewMode = on; }

/** Coalesce a burst of edits into one save. */
function schedulePush() {
  if (!hydrated) return;              // never overwrite the server with a blank
  if (previewMode) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    inFlight = pushNow().finally(() => { inFlight = null; });
  }, 900);
}

/** Called once, from the admin shell. Safe to call again; it only runs once. */
export async function hydrateFromServer(): Promise<void> {
  if (hydrated) return;
  try {
    const res = await fetch('/api/state');
    if (res.status === 401) { setSync('unauthorized'); return; }
    if (!res.ok) { setSync('offline'); return; }
    const remote = await res.json();
    const cur = load();

    /* A reset elsewhere empties this device too. Without it the next browser to
       open would upload its stale copy straight back, and «تصفير» would only
       ever hold until someone opened a laptop. */
    const RESET_KEY = 'halqah_reset_at';
    /* A reset elsewhere means this device's copy predates it: throw the copy
       away — and then LOAD, like any other page. This used to stop here with
       an empty store, so a browser opening the system for the first time
       (which has seen no reset, and so «missed» every one) showed nothing
       until it was refreshed a second time. */
    let base0 = cur;
    if (remote.resetAt) {
      let seen: string | null = null;
      try { seen = localStorage.getItem(RESET_KEY); } catch { /* private mode */ }
      if (seen !== remote.resetAt) {
        base0 = { ...EMPTY };
        /* And nothing is owed any more. A mark left standing here would make
           the next hydrate carry rows this device was just told to forget. */
        readUnsent(); unsent.clear(); writeUnsent();
        try { localStorage.setItem(RESET_KEY, String(remote.resetAt)); } catch { /* private mode */ }
      }
    }
    /* The server is the record. A cache holding work this device made while
       signed out would be silently replaced, so anything the server does not
       have yet is kept and pushed straight back.

       «Has not got yet» is read from what this browser failed to SEND, not from
       what the server happens to be short of. Read the other way it made an
       empty list unreachable: every gift deleted, the server duly emptied, and
       then any supervisor's browser — stale, and with nothing outstanding —
       treated the emptiness as loss, kept its copy and uploaded it back. The
       catalogue came back from the dead for all four of them, and no amount of
       deleting it again would stick, because the next load did it again.

       A list with nothing unsent now takes the server's word, emptiness and
       all. A list with unsent rows still carries them, which is the whole and
       only thing the rule was for. */
    readUnsent();
    const merged: DB = { ...base0 };
    let carried = 0;
    for (const k of SYNCED) {
      const server = (remote[k] ?? []) as { id?: string }[];
      const local = (base0[k] ?? []) as { id?: string }[];
      if (unsent.has(k) && server.length === 0 && local.length > 0) {
        carried += local.length; continue;
      }
      (merged as Record<string, unknown>)[k] = server;
    }

    /* The roster comes down too. It only ever went up, so each browser kept its
       own copy of the students and disagreed with the server about who they
       were — «أوجه الحفظ» read 0.00 on screen while the database held 0.6.

       A student the server does not have is KEPT, not dropped: he was added on
       this device and has not been uploaded yet, and losing him here would lose
       him for good. */
    if (Array.isArray(remote.students) && remote.students.length) {
      const byId = new Map<string, Student>(
        (remote.students as Student[]).map((x) => [x.id, x]));
      const byKey = new Map<string, Student>(
        (remote.students as Student[]).filter((x) => x.dedupeKey).map((x) => [x.dedupeKey!, x]));
      const local = base0.students.filter(
        (x) => !byId.has(x.id) && !(x.dedupeKey && byKey.has(x.dedupeKey)));
      merged.students = [...(remote.students as Student[]), ...local];
      if (local.length) carried += local.length;
    }
    /* A halaqa only this browser holds is kept ONLY if this browser added it
       and has not sent it yet. Kept unconditionally, a copy taken before a
       halaqa was deleted brought it back on every load — «حلقة تركي جمعه لا
       تزال احذفها وترجع» (client, 1 Dec 2026). */
    if (Array.isArray(remote.halaqat) && remote.halaqat.length) {
      const names = new Set((remote.halaqat as Halaqa[]).map((h) => h.name));
      const ids = new Set((remote.halaqat as Halaqa[]).map((h) => h.id));
      const mine = unsent.has('halaqat')
        ? base0.halaqat.filter((h) => !names.has(h.name) && !ids.has(h.id)) : [];
      merged.halaqat = [...(remote.halaqat as Halaqa[]), ...mine];
      if (mine.length) carried += mine.length;
    }
    db = migrate(merged);
    /* In step with the server as of this load (lib/rev). */
    serverRev = typeof remote.rev === 'number' ? remote.rev : null;
    snapshot(db as unknown as Record<string, unknown>, remote);
    hydrated = true;
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* private mode */ }
    subs.forEach((f) => f());
    if (carried > 0) schedulePush();
    else setSync('saved');
  } catch {
    setSync('offline');
  }
}

/** Flush anything pending — the page is closing, or the user asked. */
export async function flushToServer(): Promise<void> {
  if (previewMode) return;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (inFlight) await inFlight;
  if (hydrated) await pushNow();
}

let lastOrphaned = 0;
export const syncStatus = () => syncState;
/** Rows the last save could not attach to any student it knows. */
export const orphanedOnLastSave = () => lastOrphaned;

/* Gift images pushed this store from kilobytes into megabytes, and a browser
   caps an origin near 5 MB. A silently swallowed quota error would leave the
   supervisor working against a database that stops existing at the next reload,
   so the failure is recorded and surfaced instead of shrugged off. */
let persistError: string | null = null;

function commit(next: DB) {
  /* Which lists this edit touched. Every mutation above builds a NEW array for
     the list it changes and reuses the rest, so identity is an exact answer and
     a free one — no row-by-row comparison. Recorded BEFORE `db` moves on. */
  readUnsent();
  const prev = db;
  let marked = false;
  for (const k of [...SYNCED, 'halaqat'] as const) {
    if (next[k] !== prev[k] && !unsent.has(k)) { unsent.add(k); marked = true; }
  }
  if (marked) writeUnsent();

  db = next;
  schedulePush();
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    persistError = null;
  } catch (e) {
    const quota = e instanceof DOMException
      && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    persistError = quota
      ? 'امتلأت مساحة المتصفح، فلم يُحفظ آخر تغيير. احذف صور هدايا لم تعد تحتاجها، أو صغّرها، ثم أعد المحاولة.'
      : 'تعذّر الحفظ في هذا المتصفح. التغييرات باقية في الذاكرة حتى تُغلق الصفحة.';
  }
  subs.forEach((f) => f());
}

export const store = {
  get: () => load(),
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },

  /* Both import paths below rewrite the roster and keep the ledger untouched.
     A student's points are his, not the spreadsheet's: re-importing a workbook
     must never wipe a balance that cards and exams have already paid out. */
  replaceAll(students: Student[], halaqat: Halaqa[], sourceFile: string) {
    const cur = load();
    commit({ ...cur, students, halaqat, importedAt: new Date().toISOString(), sourceFile });
  },
  /** Imports add and update; they never delete. SPEC.md §5.
      Two things this has to get right:
      1. Each parse mints fresh halaqa ids, so an incoming student's halaqaId
         points into ITS OWN batch. Halaqat are deduped by name, so those ids
         must be translated to the surviving halaqa or every link dangles.
      2. Identity is the national id, but two rows in one file can legitimately
         share one (the roster has such a pair). Both must survive, so the
         parser hands us a dedupeKey that disambiguates within a batch. */
  merge(students: Student[], halaqat: Halaqa[], sourceFile: string) {
    const cur = load();

    const halMap = new Map(cur.halaqat.map((h) => [h.name, h]));
    const incomingIdToName = new Map(halaqat.map((h) => [h.id, h.name]));
    for (const h of halaqat) if (!halMap.has(h.name)) halMap.set(h.name, h);
    const canonicalId = (incomingId: string | null) => {
      if (!incomingId) return null;
      const name = incomingIdToName.get(incomingId);
      return name ? halMap.get(name)!.id : incomingId;
    };

    const keyOf = (s: Student) => s.dedupeKey || s.nationalId || s.fullName;
    const byKey = new Map(cur.students.map((s) => [keyOf(s), s]));

    for (const raw of students) {
      const s: Student = { ...raw, halaqaId: canonicalId(raw.halaqaId) };
      const k = keyOf(s);
      const prev = byKey.get(k);
      if (!prev) { byKey.set(k, s); continue; }
      /* An import updates only what its file actually carries. A Ratel report
         has no «المسار» column — it must not wipe the track a roster set. */
      const patch: Partial<Student> = {};
      for (const [key, val] of Object.entries(s) as [keyof Student, unknown][]) {
        if (key === 'id') continue;
        if (val === null || val === undefined || val === '') continue;
        (patch as Record<string, unknown>)[key] = val;
      }
      byKey.set(k, { ...prev, ...patch, id: prev.id });
    }

    commit({ ...cur, students: [...byKey.values()], halaqat: [...halMap.values()],
             importedAt: new Date().toISOString(), sourceFile });
  },
  /**
   * Take the server's student ids, and carry everything that names one across.
   *
   * `merge` keeps the id this store already had, which is right when two
   * uploads disagree and wrong when the SERVER disagrees: the server's id is
   * the one every device reads, so a browser holding its own is a browser
   * whose exams and plans are dropped on every save. Re-uploading did not heal
   * it either — merge kept the old id all over again.
   *
   * The map comes from /api/import, which alone knows which id survived.
   */
  adoptIds(map: Record<string, string>) {
    const ids = Object.keys(map);
    if (!ids.length) return;
    const cur = load();
    const to = (id: string) => map[id] ?? id;
    const toN = (id: string | null) => (id === null ? null : to(id));

    commit({
      ...cur,
      students: cur.students.map((x) => (map[x.id] ? { ...x, id: to(x.id) } : x)),
      exams:    cur.exams.map((x) => ({ ...x, studentId: to(x.studentId) })),
      plans:    cur.plans.map((x) => ({ ...x, studentId: to(x.studentId) })),
      txns:     cur.txns.map((x) => ({ ...x, studentId: to(x.studentId) })),
      orders:   cur.orders.map((x) => ({ ...x, studentId: to(x.studentId) })),
      bookings: cur.bookings.map((x) => ({ ...x, studentId: to(x.studentId) })),
      codes:    cur.codes.map((x) => ({ ...x, redeemedBy: toN(x.redeemedBy) })),
    });
  },

  upsertHalaqa(h: Halaqa) {
    const cur = load();
    const i = cur.halaqat.findIndex((x) => x.id === h.id);
    const halaqat = i >= 0 ? cur.halaqat.map((x) => (x.id === h.id ? h : x)) : [...cur.halaqat, h];
    commit({ ...cur, halaqat });
  },
  removeHalaqa(id: string) {
    const cur = load();
    commit({ ...cur,
      halaqat: cur.halaqat.filter((h) => h.id !== id),
      students: cur.students.map((s) => (s.halaqaId === id ? { ...s, halaqaId: null } : s)) });
  },
  /** What the last save created, and whom it could not. Reading CLEARS it, so
      the notice appears once and does not follow the supervisor around. */
  takeNewAccounts(): { issued: IssuedAccount[]; noNationalId: string[] } {
    const out = { issued: newAccounts, noNationalId: accountsWithoutId };
    newAccounts = []; accountsWithoutId = [];
    return out;
  },
  upsertStudent(s: Student) {
    const cur = load();
    const i = cur.students.findIndex((x) => x.id === s.id);
    const students = i >= 0 ? cur.students.map((x) => (x.id === s.id ? s : x)) : [...cur.students, s];
    commit({ ...cur, students });
  },
  /* There is deliberately no setTrackForHalaqa. The track is the student's own
     — a halaqa may hold golden, silver and talqeen at once — so it is changed
     one student at a time and never swept across a roster. */

  /** Moving a student carries all their history — nothing resets. SPEC.md §6.3 */
  moveStudents(ids: string[], halaqaId: string | null) {
    const cur = load();
    const set = new Set(ids);
    commit({ ...cur, students: cur.students.map((s) => (set.has(s.id) ? { ...s, halaqaId } : s)) });
  },

  /* ── Points ────────────────────────────────────────────────────────────────
     SPEC.md §3.5 and the approved PDF §8. Two invariants govern everything
     below, and both are structural rather than a matter of discipline:

       1. The ledger is append-only. Nothing here updates or deletes a `txn`;
          a mistake is undone by a new, opposite row (`kind: 'CORRECTION'`), so
          the record stays truthful — «لا تُحذف حركة أبدًا».
       2. Talqeen students are outside the points system (§4.11 / §13.1). The
          guard lives HERE, at the mutation, not only on the screens, so no
          future caller can route around it. */

  /**
   * Grant — or deduct — in one movement per student. Returns what was written
   * and who was skipped, so the screen can say so plainly instead of silently
   * doing less than it was asked.
   */
  grantPoints(opts: {
    studentIds: string[];
    delta: number;
    reason: string;
    kind?: TxnKind;
    by?: string | null;
  }): { written: number; skippedTalqeen: string[] } {
    const cur = load();
    const reason = opts.reason.trim();
    if (!opts.delta || !reason) return { written: 0, skippedTalqeen: [] };

    const wanted = new Set(opts.studentIds);
    const targets = cur.students.filter((s) => wanted.has(s.id));
    const skippedTalqeen = targets.filter((s) => !earnsPoints(s)).map((s) => s.id);
    const eligible = targets.filter(earnsPoints);
    if (!eligible.length) return { written: 0, skippedTalqeen };

    const at = new Date().toISOString();
    const rows: PointTxn[] = eligible.map((s) => ({
      id: uid(),
      studentId: s.id,
      delta: opts.delta,
      kind: opts.kind ?? 'MANUAL',
      reason,
      createdBy: opts.by ?? actor,
      createdAt: at,
    }));
    commit({ ...cur, txns: [...cur.txns, ...rows] });
    return { written: rows.length, skippedTalqeen };
  },

  /** Undo a movement the honest way: an opposite row that cites the original. */
  correctTxn(txnId: string, note: string) {
    const cur = load();
    const t = cur.txns.find((x) => x.id === txnId);
    if (!t) return;
    const row: PointTxn = {
      id: uid(),
      studentId: t.studentId,
      delta: -t.delta,
      kind: 'CORRECTION',
      reason: note.trim() || `تصحيح حركة «${t.reason}»`,
      refType: null,
      refId: t.id,
      createdBy: actor,
      createdAt: new Date().toISOString(),
    };
    commit({ ...cur, txns: [...cur.txns, row] });
  },

  /** Issue a batch of printable cards. Codes are unique against every code that
      already exists, not merely against their own batch. */
  issueBatch(opts: {
    value: number;
    quantity: number;
    purpose: string;
    expiresAt?: string | null;
    by?: string | null;
  }): PointCodeBatch | null {
    const cur = load();
    const quantity = Math.floor(opts.quantity);
    if (!(opts.value > 0) || !(quantity > 0)) return null;

    const batch: PointCodeBatch = {
      id: uid(),
      value: Math.round(opts.value),
      purpose: opts.purpose.trim() || 'عام',
      quantity,
      expiresAt: opts.expiresAt || null,
      revokedAt: null,
      createdBy: opts.by ?? actor,
      createdAt: new Date().toISOString(),
    };
    const fresh = generateCodes(quantity, cur.codes.map((c) => c.code));
    const codes: PointCode[] = fresh.map((code) => ({
      id: uid(), batchId: batch.id, code, redeemedBy: null, redeemedAt: null,
    }));
    commit({ ...cur, batches: [...cur.batches, batch], codes: [...cur.codes, ...codes] });
    return batch;
  },

  /** A batch that was lost or leaked. Cards already redeemed keep their points —
      the student did nothing wrong; the unredeemed ones die on the spot. */
  revokeBatch(batchId: string) {
    const cur = load();
    commit({ ...cur, batches: cur.batches.map((b) =>
      b.id === batchId && !b.revokedAt ? { ...b, revokedAt: new Date().toISOString() } : b) });
  },

  /**
   * Redeem one card. The real system does this as a single conditional UPDATE
   * (SPEC.md §3.5) because it is the one genuine race in the product; here the
   * check and the write are one synchronous commit, which is the same guarantee
   * a single browser tab can offer. The shape of the return is the shape the
   * route handler will keep, so the portal screen does not change when the
   * database arrives.
   */
  redeemCode(rawCode: string, studentId: string):
    { ok: true; value: number; balance: number } | { ok: false; state: 'USED' | 'EXPIRED' | 'REVOKED' | 'UNKNOWN' | 'INELIGIBLE' } {
    const cur = load();
    const student = cur.students.find((s) => s.id === studentId);
    if (!student) return { ok: false, state: 'UNKNOWN' };
    if (!earnsPoints(student)) return { ok: false, state: 'INELIGIBLE' };

    const code = cur.codes.find((c) => c.code === rawCode);
    const batch = code ? cur.batches.find((b) => b.id === code.batchId) : undefined;
    const state = codeState(code, batch);
    if (state !== 'OK') return { ok: false, state };

    const at = new Date().toISOString();
    const txn: PointTxn = {
      id: uid(),
      studentId,
      delta: batch!.value,
      kind: 'CODE',
      reason: `شحن كود — ${batch!.purpose}`,
      refType: 'code',
      refId: code!.id,
      createdBy: null,               // nobody at the keyboard but the student
      createdAt: at,
    };
    const txns = [...cur.txns, txn];
    commit({
      ...cur,
      codes: cur.codes.map((c) => (c.id === code!.id ? { ...c, redeemedBy: studentId, redeemedAt: at } : c)),
      txns,
    });
    const balance = txns.reduce((sum, t) => (t.studentId === studentId ? sum + t.delta : sum), 0);
    return { ok: true, value: batch!.value, balance };
  },


  /* ── Store — SPEC.md §3.6, approved PDF §8 (إد-٤-ج) ────────────────────────
     A gift is edited freely; an order is not. Orders are the money-like half:
     they are never deleted, their price and name are snapshotted at purchase,
     and cancelling is a compensating pair of writes rather than an undo. */

  upsertGift(g: Gift) {
    const cur = load();
    const i = cur.gifts.findIndex((x) => x.id === g.id);
    const gifts = i >= 0 ? cur.gifts.map((x) => (x.id === g.id ? g : x)) : [...cur.gifts, g];
    commit({ ...cur, gifts });
  },

  /** Removing a gift never touches the orders that bought it: they carry their
      own name and price snapshots precisely so history survives the catalogue. */
  removeGift(id: string) {
    const cur = load();
    commit({ ...cur, gifts: cur.gifts.filter((g) => g.id !== id) });
  },

  /**
   * §8, the five steps, as one indivisible act:
   * «١ الطالب يختار الهدية · ٢ النظام يتحقق من رصيده · ٣ تُخصم النقاط ·
   *  ٤ تنقص الكمية · ٥ يظهر الطلب عندك».
   *
   * Stock and balance move together or not at all — «لا يقع أحدهما دون الآخر».
   * In Postgres this is `UPDATE gifts SET quantity = quantity - 1 WHERE id = $1
   * AND quantity > 0` inside a transaction (SPEC.md §3.6); here it is one
   * synchronous commit, which is the same guarantee a single tab can give. The
   * return shape is what the route handler will keep.
   */
  purchase(studentId: string, giftId: string):
    { ok: true; order: Order } | { ok: false; block: NonNullable<PurchaseBlock> } {
    const cur = load();
    const student = cur.students.find((s) => s.id === studentId);
    const gift = cur.gifts.find((g) => g.id === giftId);
    if (!student || !gift) return { ok: false, block: 'OUT_OF_STOCK' };

    const balance = cur.txns.reduce((sum, t) => (t.studentId === studentId ? sum + t.delta : sum), 0);
    const block = purchaseBlock(student, gift, balance);
    if (block) return { ok: false, block };

    const at = new Date().toISOString();
    const order: Order = {
      id: uid(),
      number: cur.orders.reduce((max, o) => Math.max(max, o.number), 0) + 1,
      studentId,
      giftId,
      pointsSpent: gift.pointsCost,
      giftNameSnapshot: gift.name,
      status: 'PENDING',
      createdAt: at,
      deliveredAt: null,
      cancelledReason: null,
    };
    const txn: PointTxn = {
      id: uid(),
      studentId,
      delta: -gift.pointsCost,
      kind: 'PURCHASE',
      reason: `شراء — ${gift.name}`,
      refType: 'order',
      refId: order.id,
      createdBy: null,                 // the student bought it; nobody typed it
      createdAt: at,
    };
    commit({
      ...cur,
      gifts: cur.gifts.map((g) => (g.id === giftId ? { ...g, quantity: g.quantity - 1 } : g)),
      orders: [...cur.orders, order],
      txns: [...cur.txns, txn],
    });
    return { ok: true, order };
  },

  deliverOrder(orderId: string) {
    const cur = load();
    commit({ ...cur, orders: cur.orders.map((o) =>
      o.id === orderId && o.status === 'PENDING'
        ? { ...o, status: 'DELIVERED', deliveredAt: new Date().toISOString() } : o) });
  },

  /**
   * «عند الإلغاء تُعاد النقاط للطالب وتُعاد الكمية للمخزون، مع تسجيل السبب».
   * Only a PENDING order can be cancelled: once the gift is in the student's
   * hands, refunding the points would hand him both. The order is marked, never
   * deleted, and the refund is a new ledger row like every other movement.
   */
  cancelOrder(orderId: string, reason: string) {
    const cur = load();
    const o = cur.orders.find((x) => x.id === orderId);
    if (!o || o.status !== 'PENDING') return;

    const refund: PointTxn = {
      id: uid(),
      studentId: o.studentId,
      delta: o.pointsSpent,
      kind: 'REFUND',
      reason: reason.trim() ? `إلغاء طلب — ${reason.trim()}` : `إلغاء طلب «${o.giftNameSnapshot}»`,
      refType: 'order',
      refId: o.id,
      createdBy: actor,
      createdAt: new Date().toISOString(),
    };
    commit({
      ...cur,
      /* The gift may have been deleted from the catalogue since; the refund of
         points still stands, there is simply no stock row to give back to. */
      gifts: cur.gifts.map((g) => (g.id === o.giftId ? { ...g, quantity: g.quantity + 1 } : g)),
      orders: cur.orders.map((x) => (x.id === orderId
        ? { ...x, status: 'CANCELLED', cancelledReason: reason.trim() || 'دون سبب مذكور' } : x)),
      txns: [...cur.txns, refund],
    });
  },


  /* ── Exams — SPEC.md §3.4, approved PDF §9 (إد-٥-ب) ─────────────────────────
     «شاشة إدخال واحدة تُغني عن ملف الاختبارات، وتُحدّث كل الشاشات فور الحفظ».

     The one thing this must get right is the join to the ledger: «وعند التعليم
     على صُرفت تُضاف لرصيد الطالب مباشرة — لا سجلّ منفصل ولا نسيان». So the exam
     row and its points movement are written in ONE commit, never two, and the
     movement carries `refType: 'exam'` so the ledger can always point back at
     the exam that caused it. */

  /**
   * Record a new exam, or edit one already recorded (§4.12 — the supervisor may
   * edit indefinitely, there is no window after which a record locks).
   *
   * Points follow the tick, in both directions: ticking «صُرفت» writes the
   * award, and un-ticking it — or changing the amount — writes a correcting
   * movement rather than editing the first one away. The ledger stays
   * append-only, so a student's balance always reconciles against its own rows.
   */
  saveExam(exam: Exam): Exam {
    const cur = load();
    const prev = cur.exams.find((e) => e.id === exam.id) ?? null;
    const exams = prev
      ? cur.exams.map((e) => (e.id === exam.id ? exam : e))
      : [...cur.exams, exam];

    /* What the ledger has already paid out for THIS exam, from the ledger
       itself rather than from a flag — the ledger is the truth. */
    /* Counted per student: an edit may move the sitting to another boy, and
       what the first one was paid is taken back from HIM, not netted against
       the new one's award. */
    const paidBy = new Map<string, number>();
    for (const t of cur.txns) {
      if (t.refType !== 'exam' || t.refId !== exam.id) continue;
      paidBy.set(t.studentId, (paidBy.get(t.studentId) ?? 0) + t.delta);
    }
    const paidSoFar = paidBy.get(exam.studentId) ?? 0;

    const student = cur.students.find((s) => s.id === exam.studentId);
    const shouldHave = exam.pointsPaid && student && earnsPoints(student)
      ? exam.pointsAwarded : 0;
    const delta = shouldHave - paidSoFar;

    const txns = [...cur.txns];
    for (const [sid, paid] of paidBy) {
      if (sid === exam.studentId || paid === 0) continue;
      txns.push({
        id: uid(),
        studentId: sid,
        delta: -paid,
        kind: 'CORRECTION',
        reason: `نُقل اختبار إلى طالب آخر — ${EXAM_LABEL(exam.type)}`,
        refType: 'exam',
        refId: exam.id,
        createdBy: actor,
        createdAt: new Date().toISOString(),
      });
    }
    if (delta !== 0) {
      txns.push({
        id: uid(),
        studentId: exam.studentId,
        delta,
        kind: delta > 0 ? 'EXAM' : 'CORRECTION',
        reason: delta > 0
          ? `اجتياز — ${exam.type === 'TAJWEED' && exam.tajweedTopics.length ? exam.tajweedTopics.join('، ') : EXAM_LABEL(exam.type)}`
          : `تعديل نقاط اختبار — ${EXAM_LABEL(exam.type)}`,
        refType: 'exam',
        refId: exam.id,
        createdBy: actor,
        createdAt: new Date().toISOString(),
      });
    }
    commit({ ...cur, exams, txns });
    return exam;
  },

  /**
   * Delete an exam entered by mistake.
   *
   * The RECORD goes; the LEDGER does not. §3.5 makes points append-only — a
   * balance is the sum of its movements — so points already awarded are taken
   * back with a reversing row that says why, never by erasing the row that
   * paid them. The boy's history then reads: he was given two hundred, and
   * they were taken back when the exam was removed. That is the truth of what
   * happened; a silently vanished row is not.
   *
   * A booking that this exam settled is released back to its appointment,
   * or approving it again would be refused for an exam that no longer exists.
   */
  removeExam(examId: string) {
    const cur = load();
    const exam = cur.exams.find((e) => e.id === examId);
    if (!exam) return;

    const paid = cur.txns
      .filter((t) => t.refType === 'exam' && t.refId === examId)
      .reduce((sum, t) => sum + t.delta, 0);

    const txns = [...cur.txns];
    if (paid !== 0) {
      txns.push({
        id: uid(),
        studentId: exam.studentId,
        delta: -paid,
        kind: 'CORRECTION',
        reason: `حذف اختبار — ${EXAM_LABEL(exam.type)}`,
        refType: 'exam',
        refId: examId,
        createdBy: actor,
        createdAt: new Date().toISOString(),
      });
    }

    commit({
      ...cur,
      exams: cur.exams.filter((e) => e.id !== examId),
      examQuestions: cur.examQuestions.filter((q) => q.examId !== examId),
      bookings: cur.bookings.map((b) => (b.examId === examId
        ? { ...b, examId: null, status: 'BOOKED' } : b)),
      txns,
    });
  },

  /** Topics the supervisor adds himself, «دون أن نعدّل النظام». */
  upsertTajweedTopic(topic: TajweedTopic) {
    const cur = load();
    const i = cur.tajweedTopics.findIndex((t) => t.id === topic.id);
    const tajweedTopics = i >= 0
      ? cur.tajweedTopics.map((t) => (t.id === topic.id ? topic : t))
      : [...cur.tajweedTopics, topic];
    commit({ ...cur, tajweedTopics });
  },


  /* ── Curriculum & plans — SPEC.md §3.2/§3.3, approved PDF §9 (إد-٥-أ) ───────
     The curriculum is reference data: each level a file carries is REPLACED
     whole on import, not merged, because a re-upload of «منهج الحفظ» is a
     corrected file rather than an addition. Levels the file does not carry —
     or leaves blank, as the upload template does — are left alone. Student plans and their overrides survive it untouched — a
     supervisor fixing a typo in the curriculum must not lose the sheets he has
     already issued. */

  /** Replace the levels these days carry. Every other level, and every plan, stand.*/
  /** One upload, every kind of row it carried. The screens do not each get
      their own uploader: a file that holds students and exams and plan dates
      should fill all three in one commit, or the halves fall out of step. */
  ingest(payload: {
    students?: Student[];
    halaqat?: Halaqa[];
    exams?: Exam[];
    plans?: StudentPlan[];
    curriculum?: { track: Exclude<Student['track'], null>; days: CurriculumDay[] }[];
    sourceFile: string;
  }) {
    /* Every parse mints fresh student ids, and merge() keeps the id the store
       already had — so the exams and plans in this same payload point at ids
       that stop existing the moment the merge lands. That is why a student the
       file plainly gives a level to came out «بلا مستوى»: his plan was there,
       attached to nobody. Resolve the incoming ids to the surviving ones FIRST,
       then everything downstream lands on the right person. */
    const before = load();
    const keyOf = (st: Student) => st.dedupeKey || st.nationalId || st.fullName;
    const survivor = new Map(before.students.map((st) => [keyOf(st), st.id]));
    const remap = new Map<string, string>();
    for (const st of payload.students ?? []) {
      const kept = survivor.get(keyOf(st));
      if (kept && kept !== st.id) remap.set(st.id, kept);
    }
    const resolve = (id: string | null) => (id && remap.get(id)) || id;

    if (payload.students?.length || payload.halaqat?.length) {
      store.merge(payload.students ?? [], payload.halaqat ?? [], payload.sourceFile);
    }

    const cur = load();
    let next = { ...cur };
    const exams = (payload.exams ?? []).map((e) => ({ ...e, studentId: resolve(e.studentId)! }));
    const plans = (payload.plans ?? []).map((p) => ({ ...p, studentId: resolve(p.studentId)! }));

    if (payload.curriculum?.length) {
      /* Without this the state save leaves the curriculum out (see the
         `curriculumDirty` spread in the save), and an upload through «رفع
         الملفات» stays in this browser only. */
      curriculumDirty = true;
      let curriculum = next.curriculum;
      for (const c of payload.curriculum) {
        const levels = new Set(c.days.map((d) => d.level));
        curriculum = [...curriculum.filter((d) => !(d.track === c.track && levels.has(d.level))), ...c.days];
      }
      next = { ...next, curriculum };
    }

    if (payload.exams?.length) {
      /* A topic the file examined on is a topic the halaqa uses. Registering it
         here is what puts it in the picker next time, instead of making the
         supervisor retype a rule his own sheet already names. */
      const known = new Set(next.tajweedTopics.map((t) => t.name));
      const fresh = [...new Set(exams.flatMap((e) => e.tajweedTopics))]
        .filter((n) => n && !known.has(n))
        .map((name) => ({ id: `tt-${name}`, name, active: true }));
      if (fresh.length) next = { ...next, tajweedTopics: [...next.tajweedTopics, ...fresh] };
    }

    if (payload.exams?.length) {
      /* An exam is identified by who sat it, when, and of what kind. Re-uploading
         the same log must not double every record. */
      const key = (e: Exam) => `${e.studentId}|${e.takenOn}|${e.type}`;
      const have = new Set(next.exams.map(key));
      next = { ...next, exams: [...next.exams, ...exams.filter((e) => !have.has(key(e)))] };
    }

    /* A student who was never handed a printed sheet can still have been
       EXAMINED on a level, and the exam log records it. Reading it is the
       difference between «بلا مستوى» and the level his own file names — the
       plan below still wins wherever both exist, because a sheet issued is a
       later statement than an exam sat. */
    if (next.exams.length) {
      const latestExam = new Map<string, { level: number; on: string }>();
      for (const e of next.exams) {
        if (!e.studentId || e.level === null) continue;
        const prev = latestExam.get(e.studentId);
        if (!prev || e.takenOn > prev.on) latestExam.set(e.studentId, { level: e.level, on: e.takenOn });
      }
      next = { ...next, students: next.students.map((st) => (
        st.currentLevel != null || !latestExam.has(st.id)
          ? st : { ...st, currentLevel: latestExam.get(st.id)!.level })) };
    }

    if (payload.plans?.length) {
      const key = (p: StudentPlan) => `${p.studentId}|${p.track}|${p.level}`;
      const have = new Set(next.plans.map(key));
      const added = plans.filter((p) => !have.has(key(p)));
      /* The newest sheet a student was handed is the level he is on now. */
      const latest = new Map<string, StudentPlan>();
      for (const p of [...next.plans, ...added]) {
        const prev = latest.get(p.studentId);
        if (!prev || p.issuedAt > prev.issuedAt) latest.set(p.studentId, p);
      }
      next = {
        ...next,
        plans: [...next.plans, ...added],
        students: next.students.map((st) => {
          const p = latest.get(st.id);
          return p ? { ...st, currentLevel: p.level, track: st.track ?? p.track } : st;
        }),
      };
    }

    commit({ ...next, importedAt: new Date().toISOString(), sourceFile: payload.sourceFile });
  },

  replaceCurriculum(track: Student['track'], days: CurriculumDay[], sourceFile: string) {
    curriculumDirty = true;
    const levels = new Set(days.map((d) => d.level));
    const cur = load();
    commit({
      ...cur,
      /* Per level, not per track: a file replaces the levels it carries and
         leaves the rest alone. The parser has already dropped levels the file
         left blank, so a template with one level filled changes one level. */
      curriculum: [
        ...cur.curriculum.filter((d) => !(d.track === track && levels.has(d.level))),
        ...days,
      ],
      importedAt: new Date().toISOString(),
      sourceFile,
    });
  },
  /** Edit one level's curriculum — the master, not a student's copy.
      «لكل من يأخذ هذا المستوى» in §9: it touches everyone on that level, which
      is why the screen asks twice before calling this. */
  setCurriculumLevel(track: Exclude<Student['track'], null>, level: number, days: CurriculumDay[]) {
    curriculumDirty = true;
    const cur = load();
    commit({
      ...cur,
      curriculum: [
        ...cur.curriculum.filter((d) => !(d.track === track && d.level === level)),
        ...days,
      ],
    });
  },


  /** The plan already issued for that level, or null. Reads, never writes. */
  planFor(studentId: string, track: Exclude<Student['track'], null>, level: number) {
    return load().plans.find(
      (p) => p.studentId === studentId && p.track === track && p.level === level) ?? null;
  },

  /**
   * Issue a plan — or hand back the one already issued for that level.
   *
   * §9 is explicit that printing is what records the date: «الحفظ يقع تلقائيًا
   * مع الطباعة — لا تحتاج زر حفظ منفصلًا». So this creates the record and
   * `markPrinted` stamps it, and the screen calls them together.
   *
   * CALL IT ON PRINT OR ON A REAL EDIT, NEVER ON PREVIEW. It writes a plan
   * row, and a screen that called it while merely rendering created one for
   * every name that was clicked. The student's level moves in `markPrinted`.
   */
  issuePlan(args: {
    studentId: string; track: Exclude<Student['track'], null>; level: number;
    dailyAmount: string; by?: string | null;
  }): StudentPlan {
    const cur = load();
    const existing = cur.plans.find(
      (p) => p.studentId === args.studentId && p.track === args.track && p.level === args.level);
    if (existing) return existing;

    const now = new Date().toISOString();
    const plan: StudentPlan = {
      id: uid(),
      studentId: args.studentId,
      track: args.track,
      level: args.level,
      issuedAt: now,
      issuedBy: args.by ?? actor,
      /* The level's own curriculum says how long its sheet is — it is the only
         place days are added or removed now, so a level extended to 26 hands
         out 26 rather than silently printing the first 24. */
      dayCount: dayCountFor(args.track, args.level, cur.curriculum),
      examDays: { ...DEFAULT_EXAM_DAYS },
      dailyAmount: args.dailyAmount,
      printedCount: 0,
      createdAt: now,
    };
    /* Creating the row does NOT move the student. `markPrinted` does, because
       printing is the act §9 names: «الحفظ يقع تلقائيًا مع الطباعة». Promoting
       here instead meant an already-issued sheet promoted nobody on reprint,
       and an edit promoted somebody who was never handed a thing. */
    commit({ ...cur, plans: [...cur.plans, plan] });
    return plan;
  },

  /** After /api/admin/level has moved him on the server: take the same plan row
      (same id) and the same level, so the next save carries them rather than
      replacing the server's with this browser's older copy. */
  adoptLevel(studentId: string, plan: StudentPlan) {
    const cur = load();
    /* A sheet this browser already printed keeps its print count — the server
       may have minted its own row for the same level before the save reached it. */
    const local = cur.plans.find((p) => p.studentId === plan.studentId
      && p.track === plan.track && p.level === plan.level);
    if (local) plan = { ...plan, printedCount: Math.max(plan.printedCount, local.printedCount) };
    commit({
      ...cur,
      plans: [...cur.plans.filter((p) => p.id !== plan.id
        && !(p.studentId === plan.studentId && p.track === plan.track && p.level === plan.level)), plan],
      students: cur.students.map((s) => (s.id === studentId ? { ...s, currentLevel: plan.level } : s)),
    });
  },

  /** Set a student's level directly, without issuing a sheet — the supervisor
      knows where a student stands before the system does. */
  setLevel(studentId: string, level: number | null) {
    const cur = load();
    commit({ ...cur, students: cur.students.map((s) =>
      s.id === studentId ? { ...s, currentLevel: level } : s) });
  },

  /**
   * «الحفظ يقع تلقائيًا مع الطباعة» — and the date it writes is what the
   * «تأخّر في مستواه» alert measures from, so the FIRST print sets it and later
   * reprints only raise the count. Re-printing a sheet a month later must not
   * make a late student look freshly issued.
   */
  markPrinted(planId: string) {
    const cur = load();
    const plan = cur.plans.find((p) => p.id === planId);
    if (!plan) return;
    /* Printing the sheet is the moment the student is put on that level — the
       supervisor has the paper in his hand. Previewing does not do it, and
       editing does not do it; this does, on every print, including a reprint
       of a sheet issued earlier. */
    commit({
      ...cur,
      plans: cur.plans.map((p) => (p.id === planId
        ? { ...p, printedCount: p.printedCount + 1,
            issuedAt: p.printedCount === 0 ? new Date().toISOString() : p.issuedAt }
        : p)),
      students: cur.students.map((st) =>
        st.id === plan.studentId ? { ...st, currentLevel: plan.level } : st),
    });
  },

  updatePlan(planId: string, patch: Partial<StudentPlan>) {
    const cur = load();
    commit({ ...cur, plans: cur.plans.map((p) => (p.id === planId ? { ...p, ...patch, id: p.id } : p)) });
  },

  /* There is deliberately no setPlanOverride / restorePlan / applyPlanToLevel.
     A day is edited once, on its level, and reaches everyone who takes that
     level — `setCurriculumLevel` is the only writer of plan content. Nothing
     here can give two students on one level two different sheets. */


  /* ── On-site exam — SPEC.md §6.9, approved PDF §9 (إد-٥-ج) ──────────────────
     A booking is a promise; an exam is a record. Nothing is written into
     `exams` until the sheet is approved, because an exam that was never sat
     must not exist — but the counters are persisted the whole way through, so
     the supervisor can close the laptop mid-recitation and come back. */

  book(b: Omit<ExamBooking, 'id' | 'status' | 'examId' | 'createdAt'>): ExamBooking {
    const cur = load();
    const booking: ExamBooking = {
      ...b, id: uid(), status: 'BOOKED', examId: null, createdAt: new Date().toISOString(),
    };
    commit({ ...cur, bookings: [...cur.bookings, booking] });
    return booking;
  },

  /**
   * Correct a booking that has not been sat yet — «أبي إمكانية تعديل تفاصيل
   * حجز اختبار» (client, 18 Sep 2026).
   *
   * Only while it is «محجوز»: once it is DONE the exam is the record and the
   * appointment is history, and once it is CANCELLED editing it would quietly
   * resurrect something that was called off. A moved date used to be a cancel
   * and a re-book, which left the book carrying an «أُلغي» row describing
   * nothing that ever happened.
   */
  editBooking(bookingId: string, patch: Partial<Pick<ExamBooking,
    'studentId' | 'scheduledOn' | 'level' | 'badge' | 'note'>>) {
    const cur = load();
    commit({ ...cur, bookings: cur.bookings.map((b) =>
      (b.id === bookingId && b.status === 'BOOKED' ? { ...b, ...patch } : b)) });
  },

  cancelBooking(bookingId: string) {
    const cur = load();
    commit({ ...cur, bookings: cur.bookings.map((b) =>
      (b.id === bookingId && b.status === 'BOOKED' ? { ...b, status: 'CANCELLED' } : b)) });
  },

  /**
   * Close a booking against the exam that was recorded for it.
   *
   * The recording screen writes the exam itself, so this only settles the
   * appointment: the sitting happened, and here is its record. Without it a
   * booking stays «محجوز» after the exam is in the log, and the overview goes
   * on asking for a student who has already been heard.
   */
  closeBooking(bookingId: string, examId: string) {
    const cur = load();
    commit({ ...cur, bookings: cur.bookings.map((b) =>
      (b.id === bookingId && b.status === 'BOOKED'
        ? { ...b, status: 'DONE', examId } : b)) });
  },

  /** Replace the whole sheet for one booking. Renumbering happens in the screen
      (§9: «يعيد النظام ترقيم الأسئلة … مع كل تغيير»), so this just persists. */
  setQuestions(ownerId: string, questions: ExamQuestion[]) {
    const cur = load();
    commit({ ...cur, examQuestions: [
      ...cur.examQuestions.filter((q) => q.examId !== ownerId),
      ...questions,
    ] });
  },

  /**
   * «الاعتماد: بضغطة واحدة تُحفظ نتيجة الاختبار كاملة، فتذهب إلى كل الشاشات،
   * وتُضاف نقاط الاجتياز.»
   *
   * One commit does all of it: the exam row, the questions re-pointed from the
   * booking to it, the booking closed, and the points movement — which reuses
   * the same reconciliation `saveExam` uses, so an approval can never pay
   * twice. Talqeen is refused here as well as on the screen.
   */
  approveBooking(args: {
    bookingId: string; exam: Omit<Exam, 'id'>; by?: string | null;
  }): Exam | null {
    const cur = load();
    const booking = cur.bookings.find((b) => b.id === args.bookingId);
    if (!booking || booking.status !== 'BOOKED') return null;

    const student = cur.students.find((s) => s.id === args.exam.studentId);
    if (!student) return null;

    const examId = uid();
    const exam: Exam = { ...args.exam, id: examId };

    const paysPoints = exam.pointsPaid && earnsPoints(student) && exam.pointsAwarded > 0;
    const txns = paysPoints
      ? [...cur.txns, {
          id: uid(),
          studentId: exam.studentId,
          delta: exam.pointsAwarded,
          kind: 'EXAM' as TxnKind,
          reason: `اجتياز — ${EXAM_LABEL(exam.type)}`,
          refType: 'exam' as const,
          refId: examId,
          createdBy: args.by ?? actor,
          createdAt: new Date().toISOString(),
        }]
      : cur.txns;

    commit({
      ...cur,
      exams: [...cur.exams, exam],
      /* The draft rows were filed under the booking; they belong to the exam now. */
      examQuestions: cur.examQuestions.map((q) =>
        (q.examId === booking.id ? { ...q, examId } : q)),
      bookings: cur.bookings.map((b) =>
        (b.id === booking.id ? { ...b, status: 'DONE', examId } : b)),
      txns,
    });
    return exam;
  },

  reset() { commit(EMPTY); },

  /** Non-null when the last write could not reach `localStorage`. */
  persistError: () => persistError,
};

export function useDB(): DB {
  return useSyncExternalStore(store.subscribe, store.get, () => EMPTY);
}
