// Facts the CODE needs to run the clinic: booking hours and services.
// Everything customers can ask about lives in the uploaded documents.
//
// The hours and durations below mirror the sample documents
// (clinic-info.txt and services-and-prices.docx). If the clinic changes its
// hours, update both. Making these editable in the dashboard is a later step.

export type Service = { id: string; name: string; minutes: number };

/** Opening hours per weekday (0 = Sunday), as local "HH:MM" times, or null if closed. */
type Hours = Record<0 | 1 | 2 | 3 | 4 | 5 | 6, [string, string] | null>;

export const CLINIC = {
  name: "Demo Dental Clinic",
  /** All booking times are worked out in the clinic's own time zone. */
  timeZone: "America/New_York",
  hours: {
    0: null,
    1: ["08:00", "18:00"],
    2: ["08:00", "18:00"],
    3: ["08:00", "18:00"],
    4: ["08:00", "18:00"],
    5: ["08:00", "18:00"],
    6: ["09:00", "13:00"],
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
    { id: "cleaning", name: "Professional cleaning", minutes: 45 },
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
