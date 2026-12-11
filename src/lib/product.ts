// The product being sold to clinics (as opposed to CLINIC, the fictional
// clinic in the demo). Prices and contact details live here so the sales page
// can be updated in one place.

export const PRODUCT = {
  name: "Dental Support Assistant",
  pricing: {
    /** The first clinics get a lower price in exchange for feedback. */
    founding: { monthly: 149, places: 5, freeDays: 30, lockedMonths: 12 },
    standard: { monthly: 249, setup: 499 },
  },
  /**
   * How clinic owners reach us. Set in the environment so they aren't in the
   * public repository; when unset, the sales page points to the live demo.
   * WhatsApp: digits only, with the country code (e.g. 60123456789).
   */
  contact: {
    email: process.env.NEXT_PUBLIC_CONTACT_EMAIL || null,
    whatsapp: process.env.NEXT_PUBLIC_CONTACT_WHATSAPP?.replace(/\D/g, "") || null,
  },
};

const DEMO_MESSAGE = `Hi, I run a dental clinic and I'd like a 15-minute demo of ${PRODUCT.name}.`;

/** A link that starts a conversation with us, or null if no contact is set. */
export function contactLink(): { href: string; label: string } | null {
  const { whatsapp, email } = PRODUCT.contact;
  if (whatsapp) return { href: `https://wa.me/${whatsapp}?text=${encodeURIComponent(DEMO_MESSAGE)}`, label: "WhatsApp us" };
  if (email) return { href: `mailto:${email}?subject=${encodeURIComponent(`${PRODUCT.name} demo`)}&body=${encodeURIComponent(DEMO_MESSAGE)}`, label: "Email us" };
  return null;
}
