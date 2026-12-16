'use client';

import { use } from 'react';
import { ManageEvent } from '@/components/organizer/manage-event';

/** Admins manage any event, approved or not, with the organizer's own tools. */
export default function AdminManageEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ManageEvent id={id} mode="admin" />;
}
