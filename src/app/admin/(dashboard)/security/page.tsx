import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading, PageHeader } from "@/components/admin/ui";
import { mfaAvailable } from "@/lib/auth/mfa";
import { requireOwnerPage } from "@/lib/auth/owner-guard";
import { TwoStepSettings } from "./two-step-settings";

export const metadata: Metadata = { title: "Security" };

export default function SecurityPage() {
  return (
    <>
      <PageHeader title="Security" description="Two-step login: after your password, a 6-digit code from an app on your phone." />
      <Suspense fallback={<Loading what="your settings" />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const owner = await requireOwnerPage();
  return <TwoStepSettings email={owner.email} enabled={owner.mfaEnabled} available={mfaAvailable()} />;
}
