import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Owner sign-in · Demo Dental Clinic", robots: { index: false, follow: false } };

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-16">
      <header className="flex flex-col gap-1">
        <p className="text-sm font-medium uppercase tracking-wide text-teal-700 dark:text-teal-400">Demo Dental Clinic</p>
        <h1 className="text-2xl font-semibold tracking-tight">Owner sign-in</h1>
      </header>
      <LoginForm />
    </main>
  );
}
