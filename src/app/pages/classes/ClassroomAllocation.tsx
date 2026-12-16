import { useEffect, useState } from 'react';
import {
  MapPin,
  Users,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Plus,
  X,
  Pencil,
  Trash2,
  Save,
  Settings2,
} from 'lucide-react';
import { useSearchParams } from 'react-router';
import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../../utils/session';
import { useLanguage } from '../../context/LanguageContext';
import { useConfirm } from '../../context/ConfirmDialogContext';
import { localDate } from '../../utils/staff';
import { closeOnBackdrop } from '../../utils/closeOnBackdrop';

interface Classroom {
  id: string;
  name: string;
  capacity: number | null;
  status: string;
}

interface RoomBooking {
  id: string;
  classroomId: string;
  title: string;
  sourceTable: string;
  startTime: string;
  endTime: string;
  startsAt: string;
  endsAt: string;
}

const SOURCE_LABEL_KEYS: Record<string, string> = {
  lessons: 'classroomAllocation.source.class',
  makeup_classes: 'classroomAllocation.source.makeupClass',
  event_occurrences: 'classroomAllocation.source.event',
  room_rentals: 'classroomAllocation.source.roomRental',
  appointments: 'classroomAllocation.source.appointment',
  service_bookings: 'nav.makeupBookings',
};

export default function ClassroomAllocation() {
  const { t } = useLanguage();
  const confirmDialog = useConfirm();
  const currentUser = getCurrentUser();
  const canManage =
    currentUser.role === 'super_admin' || currentUser.role === 'admin';

  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedDate, setSelectedDate] = useState(
    searchParams.get('date') || localDate()
  );
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [bookings, setBookings] = useState<RoomBooking[]>([]);
  const [loading, setLoading] = useState(true);

  const [showBookingModal, setShowBookingModal] = useState(false);
  const [bookingForm, setBookingForm] = useState({
    classroomId: '',
    renterName: '',
    renterContact: '',
    date: localDate(),
    startTime: '',
    endTime: '',
    price: '',
    deposit: '',
    notes: '',
    repeatWeeks: '1',
    saveRenter: true,
  });
  const [savingBooking, setSavingBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Room setup: admins add, rename or remove rooms here (academy rooms and
  // the rental floor share the same list).
  const [showRoomsModal, setShowRoomsModal] = useState(false);
  const [roomForm, setRoomForm] = useState({ id: '', name: '', capacity: '' });
  const [savingRoom, setSavingRoom] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);

  // Quick add from the day planner: ?new=1&date=&time=&room=
  useEffect(() => {
    if (searchParams.get('new') !== '1' || !canManage) return;
    const time = searchParams.get('time') || '';
    const end = time ? String(Math.min(23, Number(time.slice(0, 2)) + 2)).padStart(2, '0') + time.slice(2) : '';
    setBookingForm((prev) => ({
      ...prev,
      classroomId: searchParams.get('room') || '',
      date: searchParams.get('date') || prev.date,
      startTime: time,
      endTime: end,
    }));
    setBookingError(null);
    setShowBookingModal(true);
    const next = new URLSearchParams(searchParams);
    ['new', 'time', 'room'].forEach((k) => next.delete(k));
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    fetchClassrooms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchBookings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, classrooms.length]);

  async function fetchClassrooms() {
    const { data, error } = await supabase
      .from('classrooms')
      .select('id, room_name, capacity, status')
      .order('room_name', { ascending: true });

    if (error) {
      console.error('Failed to fetch classrooms:', error.message);
      setLoading(false);
      return;
    }

    setClassrooms(
      (data || []).map((r: any) => ({
        id: r.id,
        name: r.room_name,
        capacity: r.capacity,
        status: r.status,
      }))
    );
  }

  async function fetchBookings() {
    if (classrooms.length === 0) {
      setLoading(false);
      return;
    }

    setLoading(true);

    // Local-day bounds (times are stored as timestamptz).
    const dayStart = new Date(`${selectedDate}T00:00:00`).toISOString();
    const dayEnd = new Date(`${selectedDate}T23:59:59`).toISOString();

    const { data, error } = await supabase
      .from('calendar_events')
      .select('id, title, source_table, venue_id, starts_at, ends_at, status')
      .in(
        'venue_id',
        classrooms.map((c) => c.id)
      )
      .neq('status', 'cancelled')
      .gte('starts_at', dayStart)
      .lte('starts_at', dayEnd)
      .order('starts_at', { ascending: true });

    if (error) {
      console.error('Failed to fetch room bookings:', error.message);
      setLoading(false);
      return;
    }

    setBookings(
      (data || []).map((row: any) => ({
        id: row.id,
        classroomId: row.venue_id,
        title: row.title,
        sourceTable: row.source_table,
        startTime: new Date(row.starts_at).toTimeString().slice(0, 5),
        endTime: new Date(row.ends_at).toTimeString().slice(0, 5),
        startsAt: row.starts_at,
        endsAt: row.ends_at,
      }))
    );

    setLoading(false);
  }

  function roomStatusNow(classroomId: string): 'Occupied' | 'Available' {
    const now = new Date();
    const isToday = selectedDate === localDate();
    if (!isToday) return 'Available';

    const current = bookings.find(
      (b) =>
        b.classroomId === classroomId &&
        new Date(b.startsAt) <= now &&
        now <= new Date(b.endsAt)
    );

    return current ? 'Occupied' : 'Available';
  }

  function currentBookingFor(classroomId: string) {
    const now = new Date();
    return bookings.find(
      (b) =>
        b.classroomId === classroomId &&
        new Date(b.startsAt) <= now &&
        now <= new Date(b.endsAt)
    );
  }

  function startEditRoom(room?: Classroom) {
    setRoomError(null);
    setRoomForm(
      room
        ? { id: room.id, name: room.name, capacity: room.capacity != null ? String(room.capacity) : '' }
        : { id: '', name: '', capacity: '' }
    );
  }

  async function saveRoom() {
    setRoomError(null);
    const name = roomForm.name.trim();
    if (!name) {
      setRoomError(t('classroomAllocation.rooms.nameRequired'));
      return;
    }
    const duplicate = classrooms.some(
      (c) => c.id !== roomForm.id && c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      setRoomError(t('classroomAllocation.rooms.duplicate'));
      return;
    }

    const payload = {
      room_name: name,
      capacity: roomForm.capacity ? Number(roomForm.capacity) : null,
    };

    setSavingRoom(true);
    const { error } = roomForm.id
      ? await supabase.from('classrooms').update(payload).eq('id', roomForm.id)
      : await supabase.from('classrooms').insert(payload);
    setSavingRoom(false);

    if (error) {
      setRoomError(error.message);
      return;
    }

    setRoomForm({ id: '', name: '', capacity: '' });
    fetchClassrooms();
  }

  async function deleteRoom(room: Classroom) {
    setRoomError(null);
    const ok = await confirmDialog(
      t('classroomAllocation.rooms.confirmDelete', { name: room.name }),
      { variant: 'danger' }
    );
    if (!ok) return;

    const { error } = await supabase.from('classrooms').delete().eq('id', room.id);

    if (error) {
      // 23503 = still referenced (classes or rentals booked in this room).
      setRoomError(
        error.code === '23503'
          ? t('classroomAllocation.rooms.inUse', { name: room.name })
          : error.message
      );
      return;
    }

    if (roomForm.id === room.id) setRoomForm({ id: '', name: '', capacity: '' });
    fetchClassrooms();
  }

  async function submitBooking() {
    setBookingError(null);

    if (!bookingForm.classroomId) {
      setBookingError(t('classroomAllocation.error.selectRoom'));
      return;
    }
    if (!bookingForm.renterName.trim()) {
      setBookingError(t('classroomAllocation.error.enterRenterName'));
      return;
    }
    if (!bookingForm.date || !bookingForm.startTime || !bookingForm.endTime) {
      setBookingError(t('classroomAllocation.error.selectDateTime'));
      return;
    }

    if (bookingForm.endTime <= bookingForm.startTime) {
      setBookingError(t('classroomAllocation.error.endAfterStart'));
      return;
    }

    // Repeat weekly: one row per week, so each date is clash-checked by the DB.
    const weeks = Math.max(1, Math.min(52, Number(bookingForm.repeatWeeks) || 1));
    const rows = Array.from({ length: weeks }, (_, i) => {
      const d = new Date(`${bookingForm.date}T12:00:00`);
      d.setDate(d.getDate() + i * 7);
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return {
        classroom_id: bookingForm.classroomId,
        renter_name: bookingForm.renterName.trim(),
        renter_contact: bookingForm.renterContact.trim() || null,
        starts_at: new Date(`${ymd}T${bookingForm.startTime}:00`).toISOString(),
        ends_at: new Date(`${ymd}T${bookingForm.endTime}:00`).toISOString(),
        price: bookingForm.price ? Number(bookingForm.price) : null,
        ...(i === 0 && bookingForm.deposit ? { deposit: Number(bookingForm.deposit) } : {}),
        notes: bookingForm.notes.trim() || null,
        created_by: currentUser.id || null,
        _date: ymd,
      };
    });

    setSavingBooking(true);

    const failed: string[] = [];
    let saved = 0;
    for (const { _date, ...row } of rows) {
      const { error } = await supabase.from('room_rentals').insert(row);
      if (error) failed.push(`${_date}: ${error.message}`);
      else saved += 1;
    }

    if (saved > 0 && bookingForm.saveRenter) {
      const { error: leadError } = await supabase.from('crm_leads').insert({
        name: bookingForm.renterName.trim(),
        phone: bookingForm.renterContact.trim(),
        source: 'Other',
        status: 'Converted',
        owner_id: null,
        note: t('classroomAllocation.renterNote'),
        customer_tags: ['room_renter'],
        interested_in: ['room_rental'],
      });
      if (leadError) console.warn('Rental saved; renter not added to customers:', leadError.message);
    }

    setSavingBooking(false);

    if (failed.length) {
      setBookingError(
        (saved ? t('classroomAllocation.partialSaved', { count: saved }) + ' ' : '') + failed.join(' · ')
      );
      if (saved) fetchBookings();
      return;
    }

    setShowBookingModal(false);
    setBookingForm({
      classroomId: '',
      renterName: '',
      renterContact: '',
      date: localDate(),
      startTime: '',
      endTime: '',
      price: '',
      deposit: '',
      notes: '',
      repeatWeeks: '1',
      saveRenter: true,
    });

    if (bookingForm.date === selectedDate) {
      fetchBookings();
    }
  }

  const availableCount = classrooms.filter(
    (r) => roomStatusNow(r.id) === 'Available'
  ).length;
  const occupiedCount = classrooms.filter(
    (r) => roomStatusNow(r.id) === 'Occupied'
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl text-[#284342]">{t('classroomAllocation.title')}</h1>
          <p className="text-[#6b6b6b] mt-1">
            {t('classroomAllocation.subtitle')}
          </p>
        </div>

        {canManage && (
          <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={() => {
              startEditRoom();
              setShowRoomsModal(true);
            }}
            className="px-6 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] transition-colors flex items-center gap-2"
          >
            <Settings2 size={20} />
            {t('classroomAllocation.rooms.manage')}
          </button>
          <button
            onClick={() => {
              setBookingForm((prev) => ({ ...prev, date: selectedDate }));
              setBookingError(null);
              setShowBookingModal(true);
            }}
            className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] transition-colors flex items-center gap-2"
          >
            <Plus size={20} />
            {t('classroomAllocation.bookRental')}
          </button>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)]">
        <div className="flex items-center gap-4">
          <label className="text-sm text-[#284342]">{t('classroomAllocation.viewDate')}</label>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-4 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
          />
        </div>
      </div>

      {!loading && classrooms.length === 0 && (
        <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)] text-[#6b6b6b]">
          {t('classroomAllocation.rooms.none')}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {classrooms.map((room) => {
          const status = roomStatusNow(room.id);
          const current = currentBookingFor(room.id);
          const roomBookings = bookings.filter((b) => b.classroomId === room.id);

          return (
            <div
              key={room.id}
              className={`rounded-xl p-6 border transition-all ${
                status === 'Available'
                  ? 'bg-green-50 border-green-200'
                  : 'bg-yellow-50 border-yellow-200'
              }`}
            >
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-2">
                  <MapPin size={20} className="text-[#284342]" />
                  <h3 className="text-lg text-[#284342]">{room.name}</h3>
                </div>
                <span
                  className={`text-xs px-3 py-1 rounded-full ${
                    status === 'Available'
                      ? 'bg-green-100 text-green-700'
                      : 'bg-yellow-100 text-yellow-700'
                  }`}
                >
                  {status === 'Available'
                    ? t('classroomAllocation.status.available')
                    : t('classroomAllocation.status.occupied')}
                </span>
              </div>

              <div className="mb-4">
                {room.capacity != null && (
                  <div className="flex items-center gap-2 text-sm text-[#6b6b6b] mb-2">
                    <Users size={16} />
                    <span>{t('classroomAllocation.capacity', { count: room.capacity })}</span>
                  </div>
                )}

                {current && (
                  <div className="p-3 bg-white rounded-lg mb-2">
                    <p className="text-xs text-[#6b6b6b] mb-1">
                      {t(SOURCE_LABEL_KEYS[current.sourceTable] || 'classroomAllocation.source.booking')}:
                    </p>
                    <p className="text-sm text-[#284342]">{current.title}</p>
                    <p className="text-xs text-[#6b6b6b] mt-1">
                      {t('classroomAllocation.until', { time: current.endTime })}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <p className="text-xs text-[#6b6b6b] mb-2">
                  {t('classroomAllocation.bookingsOn', { count: roomBookings.length, date: selectedDate })}
                </p>
                {roomBookings.slice(0, 3).map((b) => (
                  <div key={b.id} className="flex items-center gap-2">
                    <CheckCircle2 size={12} className="text-green-700 shrink-0" />
                    <span className="text-xs text-[#6b6b6b] truncate">
                      {b.startTime} {b.title}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] overflow-hidden">
        <div className="p-4 bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)]">
          <h2 className="text-lg text-[#284342]">{t('classroomAllocation.roomBookingsFor', { date: selectedDate })}</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)]">
              <tr>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('classroomAllocation.field.room')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('classroomAllocation.field.title')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('classroomAllocation.field.type')}</th>
                <th className="px-6 py-4 text-left text-sm text-[#284342]">{t('classroomAllocation.field.time')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(40,67,66,0.1)]">
              {loading && (
                <tr>
                  <td colSpan={4} className="px-6 py-8 text-center text-[#6b6b6b]">
                    {t('classroomAllocation.loadingBookings')}
                  </td>
                </tr>
              )}

              {!loading && bookings.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-6 py-8 text-center text-[#6b6b6b]">
                    {t('classroomAllocation.noBookings')}
                  </td>
                </tr>
              )}

              {!loading &&
                bookings.map((booking) => (
                  <tr key={booking.id} className="hover:bg-[#f8f8f6] transition-colors">
                    <td className="px-6 py-4 text-sm text-[#284342]">
                      <div className="flex items-center gap-2">
                        <MapPin size={16} />
                        {classrooms.find((c) => c.id === booking.classroomId)?.name || '-'}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-[#6b6b6b]">{booking.title}</td>
                    <td className="px-6 py-4">
                      <span className="text-xs px-3 py-1 rounded-full bg-[#f8f8f6] border border-[rgba(40,67,66,0.1)] text-[#284342]">
                        {t(SOURCE_LABEL_KEYS[booking.sourceTable] || 'classroomAllocation.source.booking')}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-[#6b6b6b]">
                      <div className="flex items-center gap-2">
                        <Clock size={14} />
                        {booking.startTime} - {booking.endTime}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] text-center">
          <p className="text-3xl text-[#284342] mb-2">{classrooms.length}</p>
          <p className="text-sm text-[#6b6b6b]">{t('classroomAllocation.totalRooms')}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] text-center">
          <p className="text-3xl text-green-700 mb-2">{availableCount}</p>
          <p className="text-sm text-[#6b6b6b]">{t('classroomAllocation.availableNow')}</p>
        </div>
        <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] text-center">
          <p className="text-3xl text-yellow-700 mb-2">{occupiedCount}</p>
          <p className="text-sm text-[#6b6b6b]">{t('classroomAllocation.occupiedNow')}</p>
        </div>
      </div>

      {showRoomsModal && (
        <div className="fixed inset-0 bg-black/50 modal-overlay z-50 p-4" {...closeOnBackdrop(() => setShowRoomsModal(false))}>
          <div className="bg-white rounded-xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xl text-[#284342]">{t('classroomAllocation.rooms.manage')}</h2>
              <button onClick={() => setShowRoomsModal(false)}>
                <X size={20} className="text-[#284342]" />
              </button>
            </div>
            <p className="text-sm text-[#6b6b6b] mb-5">{t('classroomAllocation.rooms.hint')}</p>

            <div className="divide-y divide-[rgba(40,67,66,0.1)] border border-[rgba(40,67,66,0.1)] rounded-lg mb-5">
              {classrooms.length === 0 && (
                <p className="p-4 text-sm text-[#6b6b6b]">{t('classroomAllocation.rooms.none')}</p>
              )}
              {classrooms.map((room) => (
                <div key={room.id} className="flex items-center gap-3 px-4 py-3">
                  <MapPin size={16} className="text-[#284342] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-[#284342] truncate">{room.name}</p>
                    {room.capacity != null && (
                      <p className="text-xs text-[#6b6b6b]">
                        {t('classroomAllocation.capacity', { count: room.capacity })}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => startEditRoom(room)}
                    title={t('classroomAllocation.rooms.edit')}
                    className="p-2 rounded-lg hover:bg-[#f8f8f6] text-[#284342]"
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    onClick={() => deleteRoom(room)}
                    title={t('classroomAllocation.rooms.delete')}
                    className="p-2 rounded-lg hover:bg-red-50 text-red-700"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>

            <h3 className="text-sm text-[#284342] mb-3">
              {roomForm.id ? t('classroomAllocation.rooms.edit') : t('classroomAllocation.rooms.add')}
            </h3>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs text-[#6b6b6b] mb-1">{t('classroomAllocation.rooms.name')}</label>
                <input
                  value={roomForm.name}
                  onChange={(e) => setRoomForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder={t('classroomAllocation.rooms.namePlaceholder')}
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#6b6b6b] mb-1">{t('classroomAllocation.rooms.capacity')}</label>
                <input
                  type="number"
                  min="0"
                  value={roomForm.capacity}
                  onChange={(e) => setRoomForm((prev) => ({ ...prev, capacity: e.target.value }))}
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
                />
              </div>
            </div>

            {roomError && (
              <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-700 mt-0.5 shrink-0" />
                <p className="text-sm text-red-800">{roomError}</p>
              </div>
            )}

            <div className="flex items-center gap-3 mt-5">
              {roomForm.id && (
                <button
                  onClick={() => startEditRoom()}
                  className="px-5 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] transition-colors"
                >
                  {t('classroomAllocation.cancel')}
                </button>
              )}
              <button
                onClick={saveRoom}
                disabled={savingRoom}
                className="px-5 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                {roomForm.id ? <Save size={16} /> : <Plus size={16} />}
                {roomForm.id ? t('classroomAllocation.rooms.save') : t('classroomAllocation.rooms.add')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showBookingModal && (
        <div className="fixed inset-0 bg-black/50 modal-overlay z-50 p-4" {...closeOnBackdrop(() => setShowBookingModal(false))}>
          <div className="bg-white rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl text-[#284342]">{t('classroomAllocation.bookRoomRental')}</h2>
              <button onClick={() => setShowBookingModal(false)}>
                <X size={20} className="text-[#284342]" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('classroomAllocation.field.room')}</label>
                <select
                  value={bookingForm.classroomId}
                  onChange={(e) =>
                    setBookingForm((prev) => ({ ...prev, classroomId: e.target.value }))
                  }
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
                >
                  <option value="">{t('classroomAllocation.selectRoom')}</option>
                  {classrooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('classroomAllocation.renterName')}</label>
                <input
                  value={bookingForm.renterName}
                  onChange={(e) =>
                    setBookingForm((prev) => ({ ...prev, renterName: e.target.value }))
                  }
                  placeholder={t('classroomAllocation.renterNamePlaceholder')}
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
                />
              </div>

              <div>
                <label className="block text-sm text-[#284342] mb-2">
                  {t('classroomAllocation.renterContactOptional')}
                </label>
                <input
                  value={bookingForm.renterContact}
                  onChange={(e) =>
                    setBookingForm((prev) => ({ ...prev, renterContact: e.target.value }))
                  }
                  placeholder={t('classroomAllocation.phoneOrEmailPlaceholder')}
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]"
                />
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('classroomAllocation.field.date')}</label>
                  <input
                    type="date"
                    value={bookingForm.date}
                    onChange={(e) =>
                      setBookingForm((prev) => ({ ...prev, date: e.target.value }))
                    }
                    className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)]"
                  />
                </div>
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('classroomAllocation.field.start')}</label>
                  <input
                    type="time"
                    value={bookingForm.startTime}
                    onChange={(e) =>
                      setBookingForm((prev) => ({ ...prev, startTime: e.target.value }))
                    }
                    className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)]"
                  />
                </div>
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('classroomAllocation.field.end')}</label>
                  <input
                    type="time"
                    value={bookingForm.endTime}
                    onChange={(e) =>
                      setBookingForm((prev) => ({ ...prev, endTime: e.target.value }))
                    }
                    className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-[#284342] mb-2">
                    {t('classroomAllocation.depositOptional')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={bookingForm.deposit}
                    onChange={(e) =>
                      setBookingForm((prev) => ({ ...prev, deposit: e.target.value }))
                    }
                    className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)]"
                  />
                </div>
                <div>
                  <label className="block text-sm text-[#284342] mb-2">
                    {t('classroomAllocation.repeatWeeks')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="52"
                    value={bookingForm.repeatWeeks}
                    onChange={(e) =>
                      setBookingForm((prev) => ({ ...prev, repeatWeeks: e.target.value }))
                    }
                    className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-[#284342]">
                <input
                  type="checkbox"
                  checked={bookingForm.saveRenter}
                  onChange={(e) =>
                    setBookingForm((prev) => ({ ...prev, saveRenter: e.target.checked }))
                  }
                />
                {t('classroomAllocation.saveRenter')}
              </label>

              <div>
                <label className="block text-sm text-[#284342] mb-2">
                  {t('classroomAllocation.priceOptional')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={bookingForm.price}
                  onChange={(e) =>
                    setBookingForm((prev) => ({ ...prev, price: e.target.value }))
                  }
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)]"
                />
              </div>

              <div>
                <label className="block text-sm text-[#284342] mb-2">
                  {t('classroomAllocation.notesOptional')}
                </label>
                <textarea
                  value={bookingForm.notes}
                  onChange={(e) =>
                    setBookingForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  rows={2}
                  className="w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)]"
                />
              </div>

              {bookingError && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                  <AlertTriangle size={16} className="text-red-700 mt-0.5 shrink-0" />
                  <p className="text-sm text-red-800">{bookingError}</p>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 mt-6">
              <button
                onClick={() => setShowBookingModal(false)}
                className="px-6 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] transition-colors"
              >
                {t('classroomAllocation.cancel')}
              </button>
              <button
                onClick={submitBooking}
                disabled={savingBooking}
                className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] transition-colors disabled:opacity-50"
              >
                {savingBooking ? t('classroomAllocation.booking') : t('classroomAllocation.bookRental')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
