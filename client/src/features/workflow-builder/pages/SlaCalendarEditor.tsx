import type { SlaCalendar, SlaWeekday } from '@/shared/types/workflow';
import { Input } from '@/shared/ui/Input';

const weekdays: SlaWeekday[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const dayLabels = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const defaults: SlaCalendar = {
  zone: 'Asia/Ho_Chi_Minh', opensAt: '08:00', closesAt: '17:00', weekends: ['SATURDAY', 'SUNDAY'], holidays: [],
};

export function SlaCalendarEditor({ calendar, onChange, disabled = false }: {
  calendar: SlaCalendar | null;
  onChange: (calendar: SlaCalendar | null) => void;
  disabled?: boolean;
}) {
  return <fieldset className="space-y-3" disabled={disabled}>
    <legend className="font-medium">Lịch SLA</legend>
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={!!calendar} onChange={(event) => onChange(event.target.checked ? defaults : null)} />
      Tính hạn theo giờ làm việc
    </label>
    {calendar && <>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input label="Múi giờ" value={calendar.zone} onChange={(event) => onChange({ ...calendar, zone: event.target.value })} />
        <Input label="Bắt đầu" type="time" value={calendar.opensAt}
          onChange={(event) => onChange({ ...calendar, opensAt: event.target.value })} />
        <Input label="Kết thúc" type="time" value={calendar.closesAt}
          onChange={(event) => onChange({ ...calendar, closesAt: event.target.value })} />
      </div>
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-1 text-sm">Ngày nghỉ hằng tuần</legend>
        {weekdays.map((day, index) => <label key={day} className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={calendar.weekends.includes(day)} onChange={(event) => {
            onChange({ ...calendar, weekends: event.target.checked
              ? [...calendar.weekends, day] : calendar.weekends.filter((weekday) => weekday !== day) });
          }} />
          {dayLabels[index]}
        </label>)}
      </fieldset>
      <label className="block text-sm">Ngày lễ, mỗi dòng một ngày theo định dạng YYYY-MM-DD
        <textarea key="holidays" defaultValue={calendar.holidays.join('\n')} className="mt-1 block w-full rounded border p-2"
          onChange={(event) => onChange({ ...calendar, holidays: event.target.value.split('\n').map((date) => date.trim()).filter(Boolean) })} />
      </label>
    </>}
  </fieldset>;
}
