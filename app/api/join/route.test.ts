/* POST /api/join — the public registration door. `@/lib/db` is mocked: these
   tests never touch a database. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';

const h = vi.hoisted(() => {
  const state = { creds: [] as string[], requests: [] as any[] };
  const joinRequest = {
    count: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
  };
  const studentCredential = { findMany: vi.fn() };
  const tx = { joinRequest, studentCredential };
  const db = { joinRequest, studentCredential, $transaction: vi.fn(async (fn: any) => fn(tx)) };
  return { state, db, joinRequest, studentCredential };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: h.db }));
vi.mock('@/lib/auth', () => ({
  LOGIN_ID_FIRST: 1001, TEACHER_ID_FIRST: 2001,
  hashPin: vi.fn(async (p: string) => `h:${p}`), hashPassword: vi.fn(async (p: string) => `h:${p}`),
}));

const body = {
  fullName: 'محمد عبدالله أحمد القحطاني',
  nationalId: '1012345678',
  birthDate: '2015-06-15',
  guardianPhone: '966512345678',
  stage: 'ابتدائي',
  grade: 'خامس ابتدائي',
};
let ipN = 0;
const post = (b: unknown, ip = `10.0.0.${++ipN}`) => new Request('http://x/api/join', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
  body: typeof b === 'string' ? b : JSON.stringify(b),
});

let POST: (r: Request) => Promise<Response>;

beforeEach(async () => {
  vi.resetModules();               // fresh in-memory rate limiter per test
  vi.clearAllMocks();
  h.state.creds = []; h.state.requests = [];
  h.joinRequest.count.mockResolvedValue(0);
  h.joinRequest.findFirst.mockResolvedValue(null);
  h.studentCredential.findMany.mockImplementation(async () => h.state.creds.map((username) => ({ username })));
  h.joinRequest.findMany.mockImplementation(async () => h.state.requests.map((r) => ({ loginNo: r.loginNo })));
  h.joinRequest.create.mockImplementation(async ({ data }: any) => { h.state.requests.push(data); return { id: 'r1', ...data }; });
  h.db.$transaction.mockImplementation(async (fn: any) => fn({ joinRequest: h.joinRequest, studentCredential: h.studentCredential }));
  ({ POST } = await import('./route'));
});

describe('POST /api/join', () => {
  it('should return 400 with field errors for invalid input', async () => {
    const res = await POST(post({ ...body, fullName: 'محمد علي', nationalId: '3000000000' }));
    expect(res.status).toBe(400);
    const j = await res.json();
    expect(Object.keys(j.errors).sort()).toEqual(['fullName', 'nationalId']);
    expect(h.joinRequest.create).not.toHaveBeenCalled();
  });

  it('should return 400 for a malformed JSON body', async () => {
    const res = await POST(post('{not json'));
    expect(res.status).toBe(400);
    expect(h.joinRequest.create).not.toHaveBeenCalled();
  });

  it('should return 400 when a grade does not belong to the stage', async () => {
    const res = await POST(post({ ...body, stage: 'ثانوي' }));
    expect(res.status).toBe(400);
    expect((await res.json()).errors.grade).toBeTruthy();
  });

  it('should create a request with the next login number and cleaned data', async () => {
    h.state.creds = ['1001', '1002'];
    h.state.requests = [{ loginNo: '1003' }];
    const res = await POST(post({ ...body, nationalId: '١٠١٢٣٤٥٦٧٨', fullName: ` ${body.fullName}  ` }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, loginNo: '1004', firstName: 'محمد' });
    expect(h.joinRequest.create).toHaveBeenCalledWith({ data: {
      fullName: body.fullName, nationalId: '1012345678', birthDate: '2015-06-15',
      guardianPhone: '0512345678', stage: 'ابتدائي', grade: 'خامس ابتدائي', loginNo: '1004' } });
  });

  it('should return the existing number with again:true for the same id + birth date pending', async () => {
    h.joinRequest.findFirst.mockResolvedValue({ loginNo: '1050', fullName: 'خالد سعد فهد العتيبي' });
    const res = await POST(post(body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, again: true, loginNo: '1050', firstName: 'خالد' });
    expect(h.joinRequest.findFirst).toHaveBeenCalledWith({
      where: { nationalId: '1012345678', birthDate: '2015-06-15', status: 'PENDING' } });
    expect(h.joinRequest.create).not.toHaveBeenCalled();
  });

  it('should retry on a P2002 unique clash and take the next number', async () => {
    const clash = new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' });
    h.joinRequest.create
      .mockImplementationOnce(async ({ data }: any) => { h.state.requests.push({ loginNo: data.loginNo }); throw clash; })
      .mockImplementation(async ({ data }: any) => ({ id: 'r2', ...data }));
    const res = await POST(post(body));
    expect(res.status).toBe(200);
    expect((await res.json()).loginNo).toBe('1002');
    expect(h.db.$transaction).toHaveBeenCalledTimes(2);
  });

  it('should give up with 500 after five P2002 clashes', async () => {
    const clash = new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' });
    h.joinRequest.create.mockRejectedValue(clash);
    const res = await POST(post(body));
    expect(res.status).toBe(500);
    expect(h.db.$transaction).toHaveBeenCalledTimes(5);
  });

  it('should return 500 without retrying on other errors', async () => {
    h.joinRequest.create.mockRejectedValue(new Error('boom'));
    const res = await POST(post(body));
    expect(res.status).toBe(500);
    expect(h.db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('should return 503 when 400 requests are pending', async () => {
    h.joinRequest.count.mockResolvedValue(400);
    const res = await POST(post(body));
    expect(res.status).toBe(503);
  });

  it('should cap one national id at 10 sends an hour (429 on the 11th) even across addresses', async () => {
    for (let i = 0; i < 10; i++) expect((await POST(post(body))).status).toBe(200);
    const res = await POST(post(body));
    expect(res.status).toBe(429);
    expect(h.joinRequest.create).toHaveBeenCalledTimes(10);
    // another id is not affected
    expect((await POST(post({ ...body, nationalId: '2012345678' }))).status).toBe(200);
  });

  it('should cap one address at 12 requests an hour', async () => {
    for (let i = 0; i < 12; i++) {
      const id = `10${String(10000000 + i)}`;
      expect((await POST(post({ ...body, nationalId: id }, '1.2.3.4'))).status).toBe(200);
    }
    expect((await POST(post({ ...body, nationalId: '1099999999' }, '1.2.3.4'))).status).toBe(429);
  });

  it('should count invalid requests against the address cap too', async () => {
    for (let i = 0; i < 12; i++) await POST(post({}, '5.5.5.5'));
    expect((await POST(post(body, '5.5.5.5'))).status).toBe(429);
  });
});
