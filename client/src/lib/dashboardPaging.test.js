import { describe, expect, it } from 'vitest';
import { paginateByBranch } from './dashboardPaging';

const person = (name, branchName) => ({ name, branchName });
const people = [
  person('S1', 'A'), person('S2', 'A'),
  person('S3', 'B'),
  person('S4', 'C'), person('S5', 'C'), person('S6', 'C'),
  person('S7', 'D'),
  person('S8', 'E'),
];

describe('paginateByBranch', () => {
  it('pageSize0 → semua orang, satu halaman', () => {
    const r = paginateByBranch(people, 0, 0);
    expect(r.people.map((p) => p.name)).toEqual(people.map((p) => p.name));
    expect(r.pageCount).toBe(1);
    expect(r.groupCount).toBe(5);
  });

  it('satu cabang tidak pernah terpotong di dua halaman', () => {
    const r = paginateByBranch(people, 2, 0);
    // Halaman1: cabang A (2 orang) + cabang B (1) =3 orang, cabang C tidak ikut
    // sebagian.
    expect(r.people.map((p) => p.name)).toEqual(['S1', 'S2', 'S3']);
    expect(r.pageCount).toBe(3);
    expect(r.groupCount).toBe(5);
  });

  it('halaman berikutnya melanjutkan dari batas cabang, bukan batas orang', () => {
    // pageSize2 cabang per halaman: halaman2 = cabang C (3 orang) + cabang D.
    expect(paginateByBranch(people, 2, 1).people.map((p) => p.name)).toEqual(['S4', 'S5', 'S6', 'S7']);
    // halaman3 = cabang E saja.
    expect(paginateByBranch(people, 2, 2).people.map((p) => p.name)).toEqual(['S8']);
  });

  it('halaman di luar jangkauan diperkecil ke halaman terakhir', () => {
    const r = paginateByBranch(people, 2, 99);
    expect(r.page).toBe(2);
    expect(r.people.map((p) => p.name)).toEqual(['S8']);
    expect(paginateByBranch(people, 2, -5).page).toBe(0);
  });

  it('cabang dengan orang lebih banyak daripada pageSize tetap utuh', () => {
    const r = paginateByBranch(people, 1, 2);
    // Cabang C punya3 orang, tetap satu halaman penuh.
    expect(r.people.map((p) => p.name)).toEqual(['S4', 'S5', 'S6']);
    expect(r.pageCount).toBe(5);
  });

  it('daftar kosong tidak meledak', () => {
    expect(paginateByBranch([], 3, 0)).toEqual({ people: [], pageCount: 1, page: 0, groupCount: 0 });
    expect(paginateByBranch(undefined, 3, 0).pageCount).toBe(1);
  });
});
