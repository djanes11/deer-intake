import 'server-only';
import { requireReportAccess, ReportAccessDenied } from '../reportAccess';
import PickupRemindersClient from './pickup-client';
export const dynamic = 'force-dynamic';
export default async function ReadyPickupPage() {
  const access = await requireReportAccess();
  if (!access.ok) return <ReportAccessDenied title="Ready for Pickup" error={access.error} />;
  if (!access.processor.id) return <ReportAccessDenied title="Ready for Pickup" error="Select a processor before viewing pickup orders." />;
  return <PickupRemindersClient />;
}
