// Content of the sample clinic documents. Everything here is fictional: the
// clinic, the people, the address ("Contoh" is Malay for "example") and the
// phone number (03-0000 numbers aren't issued in Kuala Lumpur). The
// evaluation asks questions whose answers are (and deliberately aren't) in
// these documents, in English, Bahasa Malaysia and Chinese.
import type { Paragraph } from "./doc-builders";

const h = (text: string): Paragraph => ({ text, heading: true });
const p = (text: string): Paragraph => ({ text });

export const CLINIC_INFO: Paragraph[] = [
  h("Demo Dental Clinic: clinic information"),
  h("About us"),
  p("Demo Dental Clinic is a family dental clinic at Lot 12, Jalan Contoh 3, Taman Contoh, 50000 Kuala Lumpur. Our team is three dentists, Dr. Nurul Aina Hassan, Dr. Daniel Lim and Dr. Kavitha Rajan, supported by two dental surgery assistants."),
  h("Opening hours"),
  p("Monday to Friday: 9:00 am to 6:00 pm."),
  p("Saturday: 9:00 am to 5:00 pm."),
  p("Sunday and public holidays: closed."),
  p("The last appointment of the day starts 30 minutes before closing time."),
  h("Contact"),
  p("Phone and WhatsApp: 03-0000 0100. Email: hello@demo-dental.example."),
  p("For urgent dental problems during opening hours, call or WhatsApp us and we will try to see you the same day."),
  h("Getting here"),
  p("Patients get 2 hours of free parking in the basement car park. Bring your parking ticket to reception to have it validated."),
  p("Taman Contoh MRT station is a 5-minute walk from the clinic."),
  p("The clinic is on the ground floor, with step-free access and an accessible toilet."),
  p("A surau (prayer room) is available on the first floor of the building."),
  h("Languages"),
  p("Our team speaks Bahasa Malaysia, English, Mandarin, Cantonese and Tamil."),
  h("Emergencies outside opening hours"),
  p("If you have severe swelling, bleeding that will not stop, or trouble breathing or swallowing, call 999 or go to the nearest hospital emergency department. For other urgent problems outside opening hours, send us a WhatsApp message and we will reply the next working morning."),
];

export const SERVICES_AND_PRICES: Paragraph[] = [
  h("Services and prices"),
  p("All prices are in Malaysian ringgit (RM). They are a guide: your dentist will confirm the cost with you before any treatment starts."),
  h("Check-ups and cleaning"),
  p("Check-up (examination and two X-rays): RM 80. It takes about 30 minutes."),
  p("Scaling and polishing: RM 150. It takes about 45 minutes."),
  p("Children's check-up (under 12): RM 50."),
  h("Fillings and extractions"),
  p("Tooth-coloured filling: from RM 120 per tooth, depending on the size of the filling."),
  p("Simple tooth extraction: from RM 100 per tooth."),
  h("Cosmetic treatments"),
  p("Teeth whitening in the clinic, in one visit: RM 1,200. It takes about 90 minutes."),
  p("Clear aligner consultation: free. Clear aligner treatment: from RM 9,800, including all aligners and review visits."),
  h("Urgent care"),
  p("Emergency appointment for pain or a broken tooth: RM 100, including any X-rays needed. Treatment is charged separately."),
  h("Company panels and insurance"),
  p("We are a panel clinic for selected company dental benefit schemes. Ask reception to check whether your employer is on our panel."),
  p("We do not submit individual insurance claims. We give you an itemised receipt so you can claim from your insurer yourself."),
  h("Payment"),
  p("We accept cash, debit cards, credit cards, DuitNow QR and Touch 'n Go eWallet. Payment is due on the day of treatment."),
  p("For treatment costing more than RM 1,500, you can pay in 6 or 12 monthly instalments at 0% interest with participating credit cards."),
];

/** Two pages long on purpose, so citations show different page numbers. */
export const AFTERCARE_GUIDE: Paragraph[] = [
  h("Aftercare guide"),
  p("This guide explains what to expect after common treatments at Demo Dental Clinic. If anything worries you, call or WhatsApp us on 03-0000 0100 during opening hours."),
  h("After a check-up or scaling"),
  p("Your gums may feel slightly tender for a day after scaling and polishing. You can eat and drink straight away."),
  h("After a filling"),
  p("Your mouth may stay numb for 2 to 4 hours after a filling. Do not eat hot food or drinks until the numbness wears off, so you do not burn or bite your cheek."),
  p("Tooth-coloured fillings are fully set when you leave the clinic, so you can chew normally once the numbness has gone."),
  p("Some sensitivity to cold is common for up to two weeks. If your bite feels high or uneven after the numbness wears off, call us and we will adjust it free of charge."),
  h("After teeth whitening"),
  p("For 48 hours after whitening, avoid coffee, tea (including teh tarik), red wine, cola, curry and smoking, because your teeth stain more easily while they settle."),
  p("Mild sensitivity for one or two days after whitening is normal. The whitening result usually lasts one to three years."),
  h("After a tooth extraction"),
  p("Bite gently on the gauze pad for 30 minutes to help a blood clot form. Do not rinse your mouth, spit or use a straw for 24 hours."),
  p("From the second day, rinse gently with warm salt water after meals for one week. Avoid smoking for at least 72 hours."),
  p("Call us if bleeding continues after 24 hours or if pain gets worse after the third day."),
  h("Clear aligners"),
  p("Wear your aligners for at least 22 hours a day and take them out only to eat, drink anything other than plain water, and brush. Move to the next set of aligners every two weeks unless your dentist says otherwise."),
  h("Follow-up visits"),
  p("Follow-up visits within 30 days of a treatment to check healing are free of charge."),
];

export const PATIENT_POLICIES: Paragraph[] = [
  h("Patient policies"),
  h("New patients"),
  p("Please arrive 10 minutes early for your first visit to fill in a medical history form. Bring your MyKad or passport, your company panel card if you have one, and a list of any medicines you take."),
  h("Cancellations and missed appointments"),
  p("Please give at least 24 hours notice if you need to cancel or move an appointment. Late cancellations and missed appointments are charged an RM 30 fee."),
  p("If you arrive more than 15 minutes late, we may need to rebook your appointment."),
  h("Children"),
  p("We see children from their first birthday. A parent or guardian must come with patients under 18."),
  h("Nervous patients"),
  p("Tell us when you book if you feel nervous about dental treatment. We can book a longer appointment and explain each step before we start."),
  h("Privacy"),
  p("We handle your personal data in line with Malaysia's Personal Data Protection Act 2010. Your records are kept confidential and are only shared with your permission or when the law requires it. You can ask for a copy of your records at any time."),
  h("Complaints"),
  p("If you are unhappy with your care, please speak to our practice manager, Puan Siti Mariam, or email hello@demo-dental.example. We reply to every complaint within 5 working days."),
];
