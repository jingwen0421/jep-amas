import { supabase } from '../lib/supabase';

export interface StaffOption {
  id: string; // teachers.id (MUAs and teachers both live in teachers)
  name: string;
}

export async function fetchStaffOptions(): Promise<StaffOption[]> {
  const { data, error } = await supabase
    .from('teachers')
    .select('id, specialization, users(full_name)');

  if (error) {
    console.error('Failed to fetch staff:', error.message);
    return [];
  }

  return (data || [])
    .map((row: any) => {
      const user = Array.isArray(row.users) ? row.users[0] : row.users;
      return { id: row.id, name: user?.full_name || row.specialization || '-' };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** yyyy-mm-dd in local time. */
export function localDate(d: Date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** hh:mm in local time. */
export function localTime(iso: string) {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Local date + hh:mm -> ISO string with the browser's offset. */
export function toIso(date: string, time: string) {
  return new Date(`${date}T${time}:00`).toISOString();
}
