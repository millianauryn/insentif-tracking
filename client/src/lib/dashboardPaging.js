// Pemisah halaman dashboard dihitung per CABANG, bukan per sales, supaya satu
// cabang tidak pernah terpotong di dua halaman. `pageSize`0 = tanpa paginasi.

export function paginateByBranch(people, pageSize, page) {
  const groups = [];
  for (const person of people || []) {
    const key = person.branchName || '-';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.people.push(person);
    else groups.push({ key, people: [person] });
  }
  const groupCount = groups.length;

  if (!(pageSize > 0)) {
    return { people: groups.flatMap((g) => g.people), pageCount: 1, page: 0, groupCount };
  }

  const pageCount = Math.max(1, Math.ceil(groupCount / pageSize));
  const safePage = Math.min(Math.max(Number(page) || 0, 0), pageCount - 1);
  const from = safePage * pageSize;
  return {
    people: groups.slice(from, from + pageSize).flatMap((g) => g.people),
    pageCount,
    page: safePage,
    groupCount,
  };
}
