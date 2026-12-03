'use client';

import FvdAlertsView from '@/components/outbreak-response/FvdAlertsView';
import { useAuth } from '@/lib/auth-context';
import { Alert } from '@/components/ui/Alert';

export default function FvdAlertsPage() {
  const { can } = useAuth();
  if (!can('FVD_ALERTS')) return <Alert variant="error">You do not have access to Alert Management.</Alert>;
  return <FvdAlertsView />;
}
