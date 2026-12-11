// Facts the CODE needs to run the clinic: booking hours and services.
// Everything customers can ask about lives in the uploaded documents.
//
// The hours, durations and contact details below mirror the sample documents
// (clinic-info.txt and services-and-prices.docx). If the clinic changes its
// hours, update both. Making these editable in the dashboard is a later step.

export type Service = { id: string; name: string; minutes: number };

/** Opening hours per weekday (0 = Sunday), as local "HH:MM" times, or null if closed. */
type Hours = Record<0 | 1 | 2 | 3 | 4 | 5 | 6, [string, string] | null>;

export const CLINIC = {
  /** A fictional clinic: the address and phone number can't belong to anyone. */
  name: "Demo Dental Clinic",
  city: "Kuala Lumpur",
  address: "Lot 12, Jalan Contoh 3, Taman Contoh, 50000 Kuala Lumpur",
  phone: "03-0000 0100",
  email: "hello@demo-dental.example",
  languages: ["Bahasa Malaysia", "English", "Mandarin", "Cantonese", "Tamil"],
  /** All booking times are worked out in the clinic's own time zone. */
  timeZone: "Asia/Kuala_Lumpur",
  hours: {
    0: null,
    1: ["09:00", "18:00"],
    2: ["09:00", "18:00"],
    3: ["09:00", "18:00"],
    4: ["09:00", "18:00"],
    5: ["09:00", "18:00"],
    6: ["09:00", "17:00"],
  } satisfies Hours as Hours,
  /** "The last appointment of the day starts 30 minutes before closing time." */
  lastStartBeforeCloseMinutes: 30,
  /** Appointments start on the hour or half hour. */
  slotStepMinutes: 30,
  /** How far ahead customers can book, and the minimum notice. */
  bookingHorizonDays: 14,
  minNoticeMinutes: 120,
  /** Stops one person (or a bot) filling the calendar. */
  maxUpcomingPerContact: 3,
  services: [
    { id: "check-up", name: "Check-up", minutes: 30 },
    { id: "cleaning", name: "Scaling and polishing", minutes: 45 },
    { id: "child-check-up", name: "Children's check-up", minutes: 30 },
    { id: "whitening", name: "Teeth whitening", minutes: 90 },
    { id: "aligner-consultation", name: "Clear aligner consultation", minutes: 30 },
    { id: "emergency", name: "Emergency appointment", minutes: 30 },
  ] satisfies Service[] as Service[],
};

export const findService = (idOrName: string | null | undefined) => {
  const key = idOrName?.trim().toLowerCase();
  return key ? CLINIC.services.find((s) => s.id === key || s.name.toLowerCase() === key) : undefined;
};

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "09:00" -> "9:00 am" */
export function clockLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** Opening hours for display, Monday first, with days that share hours grouped: "Mon–Fri", "9:00 am – 6:00 pm". */
export function openingHours() {
  const order = [1, 2, 3, 4, 5, 6, 0] as const;
  const same = (a: (typeof order)[number], b: (typeof order)[number]) => JSON.stringify(CLINIC.hours[a]) === JSON.stringify(CLINIC.hours[b]);
  const rows: { days: string; hours: string }[] = [];
  let start = 0;
  for (let i = 1; i <= order.length; i++) {
    if (i < order.length && same(order[i], order[start])) continue;
    const open = CLINIC.hours[order[start]];
    const first = DAY_NAMES[order[start]];
    rows.push({
      days: i - 1 === start ? first : `${first}–${DAY_NAMES[order[i - 1]]}`,
      hours: open ? `${clockLabel(open[0])} – ${clockLabel(open[1])}` : "Closed",
    });
    start = i;
  }
  return rows;
}
