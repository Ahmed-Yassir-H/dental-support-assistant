// Content of the sample clinic documents. Everything here is fictional:
// the clinic, the people, the address and the 555 phone number (the 555-01xx
// range is reserved for fiction). The evaluation in milestone 7 asks
// questions whose answers are (and deliberately aren't) in these documents.
import type { Paragraph } from "./doc-builders";

const h = (text: string): Paragraph => ({ text, heading: true });
const p = (text: string): Paragraph => ({ text });

export const CLINIC_INFO: Paragraph[] = [
  h("Demo Dental Clinic: clinic information"),
  h("About us"),
  p("Demo Dental Clinic is a family dental practice at 12 Example Street, Springfield. Our team is two dentists, Dr. Maya Chen and Dr. Omar Haddad, and one dental hygienist, Sara Lopez."),
  h("Opening hours"),
  p("Monday to Friday: 8:00 am to 6:00 pm."),
  p("Saturday: 9:00 am to 1:00 pm."),
  p("Sunday and public holidays: closed."),
  p("The last appointment of the day starts 30 minutes before closing time."),
  h("Contact"),
  p("Phone: +1 555 0100. Email: hello@demo-dental.example."),
  p("For urgent dental problems during opening hours, call us and we will try to see you the same day."),
  h("Getting here"),
  p("Free parking is available behind the building, with 6 spaces. The number 14 bus stops on Example Street, a two-minute walk away."),
  p("The clinic is on the ground floor, with step-free access and an accessible toilet."),
  h("Languages"),
  p("Our team speaks English, Spanish and Arabic."),
  h("Emergencies outside opening hours"),
  p("If you have severe swelling, bleeding that will not stop, or trouble breathing or swallowing, call emergency services (911) or go to the nearest hospital emergency department. For other urgent problems outside opening hours, leave a voicemail and we will call you back the next working morning."),
];

export const SERVICES_AND_PRICES: Paragraph[] = [
  h("Services and prices"),
  p("All prices are in US dollars. They are a guide: your dentist will confirm the cost with you before any treatment starts."),
  h("Check-ups and cleaning"),
  p("Check-up (examination and two X-rays): $60. It takes about 30 minutes."),
  p("Professional cleaning (scale and polish) with our hygienist: $85. It takes about 45 minutes."),
  p("Children's check-up (under 16): $35."),
  h("Fillings"),
  p("White (composite) filling: from $120 per tooth, depending on the size of the filling."),
  h("Cosmetic treatments"),
  p("Teeth whitening in the clinic, in one visit: $350. It takes about 90 minutes."),
  p("Clear aligner consultation: free. Clear aligner treatment: from $3,200, including all aligners and review visits."),
  h("Urgent care"),
  p("Emergency appointment for pain or a broken tooth: $95, including any X-rays needed. Treatment is charged separately."),
  h("Insurance"),
  p("We accept most PPO dental insurance plans and can send the claim to your insurer for you. We do not accept HMO dental plans. Please bring your insurance card to every visit."),
  h("Payment"),
  p("We accept cash, debit cards and all major credit cards. Payment is due on the day of treatment."),
  p("For treatment costing more than $500, you can pay in three equal monthly instalments with no interest."),
];

/** Two pages long on purpose, so citations show different page numbers. */
export const AFTERCARE_GUIDE: Paragraph[] = [
  h("Aftercare guide"),
  p("This guide explains what to expect after common treatments at Demo Dental Clinic. If anything worries you, call us on +1 555 0100 during opening hours."),
  h("After a check-up or cleaning"),
  p("Your gums may feel slightly tender for a day after a professional cleaning. You can eat and drink straight away."),
  h("After a filling"),
  p("Your mouth may stay numb for 2 to 4 hours after a filling. Do not eat hot food or drinks until the numbness wears off, so you do not burn or bite your cheek."),
  p("White fillings are fully set when you leave the clinic, so you can chew normally once the numbness has gone."),
  p("Some sensitivity to cold is common for up to two weeks. If your bite feels high or uneven after the numbness wears off, call us and we will adjust it free of charge."),
  h("After teeth whitening"),
  p("For 48 hours after whitening, avoid coffee, tea, red wine, cola and smoking, because your teeth stain more easily while they settle."),
  p("Mild sensitivity for one or two days after whitening is normal. The whitening result usually lasts one to three years."),
  h("After a tooth extraction"),
  p("Bite gently on the gauze pad for 30 minutes to help a blood clot form. Do not rinse your mouth, spit or use a straw for 24 hours."),
  p("From the second day, rinse gently with warm salt water after meals for one week. Avoid smoking for at least 72 hours."),
  p("Call us if bleeding continues after 24 hours or if pain gets worse after the third day."),
  h("Clear aligners"),
  p("Wear your aligners for at least 22 hours a day and take them out only to eat, drink anything other than water, and brush. Move to the next set of aligners every two weeks unless your dentist says otherwise."),
  h("Follow-up visits"),
  p("Follow-up visits within 30 days of a treatment to check healing are free of charge."),
];

export const PATIENT_POLICIES: Paragraph[] = [
  h("Patient policies"),
  h("New patients"),
  p("Please arrive 10 minutes early for your first visit to fill in a medical history form. Bring photo ID, your insurance card and a list of any medicines you take."),
  h("Cancellations and missed appointments"),
  p("Please give at least 24 hours notice if you need to cancel or move an appointment. Late cancellations and missed appointments are charged a $30 fee."),
  p("If you arrive more than 15 minutes late, we may need to rebook your appointment."),
  h("Children"),
  p("We see children from their first birthday. A parent or guardian must come with patients under 16."),
  h("Nervous patients"),
  p("Tell us when you book if you feel nervous about dental treatment. We can book a longer appointment and explain each step before we start."),
  h("Privacy"),
  p("Your records are kept confidential and are only shared with your permission or when the law requires it. You can ask for a copy of your records at any time."),
  h("Complaints"),
  p("If you are unhappy with your care, please speak to our practice manager, Lena Park, or email hello@demo-dental.example. We reply to every complaint within 5 working days."),
];
