'use client';

import { use } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/dashboard/shell';
import { EventForm } from '@/components/organizer/event-form';

export default function AdminEditEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  return (
    <div>
      <Link
        href={`/admin/events/${id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to event
      </Link>

      <PageHeader
        title="Edit event"
        description="Editing as an admin. Changes to an approved event go live straight away. Ticket tiers are managed on the event page."
      />

      <EventForm eventId={id} returnTo={`/admin/events/${id}`} />
    </div>
  );
}
