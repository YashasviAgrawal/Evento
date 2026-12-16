'use client';

import { use } from 'react';
import { ManageEvent } from '@/components/organizer/manage-event';

export default function ManageEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ManageEvent id={id} />;
}
