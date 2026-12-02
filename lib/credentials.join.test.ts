import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({
  LOGIN_ID_FIRST: 1001, TEACHER_ID_FIRST: 2001,
  hashPin: vi.fn(async (p: string) => `h:${p}`), hashPassword: vi.fn(async (p: string) => `h:${p}`),
}));

import { nextStudentLoginNo, promisedLoginNos } from './credentials';

function tx(creds: string[], requests: { loginNo: string; status: string }[]) {
  return {
    studentCredential: { findMany: vi.fn(async () => creds.map((username) => ({ username }))) },
    joinRequest: {
      findMany: vi.fn(async (args: { where?: { status?: string } } = {}) =>
        requests.filter((r) => !args.where?.status || r.status === args.where.status)
          .map((r) => ({ loginNo: r.loginNo }))),
    },
  } as never;
}

describe('promisedLoginNos', () => {
  it('should return only PENDING requests', async () => {
    const t = tx([], [
      { loginNo: '1001', status: 'PENDING' }, { loginNo: '1002', status: 'REJECTED' },
      { loginNo: '1003', status: 'APPROVED' }, { loginNo: '1004', status: 'PENDING' },
    ]);
    expect(await promisedLoginNos(t)).toEqual(['1001', '1004']);
    expect((t as any).joinRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'PENDING' } }));
  });
  it('should return empty when nothing is pending', async () => {
    expect(await promisedLoginNos(tx([], []))).toEqual([]);
  });
});

describe('nextStudentLoginNo', () => {
  it('should start at 1001 on an empty system', async () => {
    expect(await nextStudentLoginNo(tx([], []))).toBe('1001');
  });
  it('should skip credentials and every request number, rejected included', async () => {
    const t = tx(['1001', '1002'], [
      { loginNo: '1003', status: 'PENDING' }, { loginNo: '1004', status: 'REJECTED' },
    ]);
    expect(await nextStudentLoginNo(t)).toBe('1005');
  });
  it('should fill the first gap', async () => {
    expect(await nextStudentLoginNo(tx(['1001', '1003'], []))).toBe('1002');
  });
});
