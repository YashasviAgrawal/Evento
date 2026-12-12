'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@tixit/session';
import { useState } from 'react';

interface Application {
  id: string;
  applicantName: string;
  applicantEmail: string | null;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason: string | null;
  restaurantId: string | null;
  details: {
    name: string;
    citySlug: string;
    locality: string;
    address: string;
    lat: number;
    lng: number;
    phone: string;
    costForTwo: number;
    cuisines: string[];
    coverUrl?: string | null;
    description?: string;
    fssai?: string;
  };
}

const key = ['admin-restaurant-applications'];

export default function RestaurantApplicationsPage() {
  const cache = useQueryClient();
  const applications = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Application[]>('/admin/dining/restaurant-applications')).data,
  });

  return (
    <main className="px-4 py-6 sm:px-8">
      <h1 className="text-2xl font-extrabold">Restaurant applications</h1>
      {applications.isPending && <p role="status">Loading applications…</p>}
      {applications.isError && <p role="alert">Could not load applications. <button className="underline" onClick={() => void applications.refetch()}>Retry</button></p>}
      {applications.data?.length === 0 && <p className="mt-3 text-ink-600">No applications yet.</p>}
      <div className="mt-4 grid gap-4">
        {applications.data?.map((application) => (
          <ApplicationCard key={application.id} application={application} onReviewed={async () => {
            await Promise.all([
              cache.invalidateQueries({ queryKey: key }),
              cache.invalidateQueries({ queryKey: ['admin-restaurants'] }),
            ]);
          }} />
        ))}
      </div>
    </main>
  );
}

function ApplicationCard({ application, onReviewed }: { application: Application; onReviewed: () => Promise<void> }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const review = useMutation({
    mutationFn: async (decision: { status: 'approved' } | { status: 'rejected'; reason: string }) =>
      api.patch(`/admin/dining/restaurant-applications/${application.id}`, decision),
    onSuccess: onReviewed,
  });
  const { details } = application;

  return (
    <article className="rounded-2xl border border-ink-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{details.name}</h2>
        <span className="rounded-full bg-ink-100 px-3 py-1 text-xs font-bold capitalize">{application.status}</span>
      </div>
      <p className="mt-2 text-sm text-ink-600">{details.address}, {details.locality}, {details.citySlug}</p>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="font-semibold">Applicant</dt><dd>{application.applicantName}{application.applicantEmail && ` · ${application.applicantEmail}`}</dd></div>
        <div><dt className="font-semibold">Contact phone</dt><dd>{details.phone}</dd></div>
        <div><dt className="font-semibold">Coordinates</dt><dd>{details.lat}, {details.lng}</dd></div>
        <div><dt className="font-semibold">Cost for two</dt><dd>₹{details.costForTwo}</dd></div>
        <div><dt className="font-semibold">Cuisines</dt><dd>{details.cuisines.join(', ')}</dd></div>
        {details.fssai && <div><dt className="font-semibold">FSSAI licence</dt><dd>{details.fssai}</dd></div>}
        {details.description && <div><dt className="font-semibold">Description</dt><dd>{details.description}</dd></div>}
      </dl>
      {details.coverUrl && /^https?:\/\//i.test(details.coverUrl) && <a href={details.coverUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-bold text-brand-700">View cover photo</a>}
      {application.rejectionReason && <p className="mt-3 text-sm text-ink-600">{application.rejectionReason}</p>}
      {application.restaurantId && <Link className="mt-3 block text-sm font-bold text-brand-700" href={`/admin/${application.restaurantId}`}>Open restaurant listing</Link>}
      {application.status === 'pending' && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-ink-600">Approval creates a listing in review and links the applicant as owner. Use Take live on the listing to publish it.</p>
          {rejecting ? (
            <form onSubmit={(event) => {
              event.preventDefault();
              if (reason.trim().length >= 3) review.mutate({ status: 'rejected', reason: reason.trim() });
            }} className="space-y-3">
              <label className="label">Reason shown to the applicant
                <textarea className="input mt-1 h-auto py-2" value={reason} onChange={(event) => setReason(event.target.value)} required minLength={3} maxLength={500} />
              </label>
              <button disabled={review.isPending || reason.trim().length < 3} className="rounded-xl bg-rose-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">Confirm rejection</button>
              <button type="button" disabled={review.isPending} className="ml-3 text-sm font-semibold" onClick={() => setRejecting(false)}>Cancel</button>
            </form>
          ) : (
            <div className="flex gap-3">
              <button disabled={review.isPending} className="rounded-xl bg-ink-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-60" onClick={() => review.mutate({ status: 'approved' })}>Approve</button>
              <button disabled={review.isPending} className="rounded-xl border border-ink-200 px-4 py-2 text-sm font-bold disabled:opacity-60" onClick={() => setRejecting(true)}>Reject</button>
            </div>
          )}
          {review.isPending && <p role="status" className="text-sm">Saving decision…</p>}
          {review.isError && <p role="alert" className="text-sm text-rose-700">{review.error instanceof ApiError ? review.error.message : 'Could not save the decision.'}</p>}
        </div>
      )}
    </article>
  );
}
