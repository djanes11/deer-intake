/** Paginate below Supabase's default response cap; never publish partial totals. */
export async function dashboardRows(query: () => any) {
  const data: any[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const result = await query().order('id', { ascending: true }).range(offset, offset + size - 1);
    if (result.error) return { data: [], error: result.error };
    data.push(...(result.data || []));
    if ((result.data || []).length < size) return { data, error: null };
  }
}
