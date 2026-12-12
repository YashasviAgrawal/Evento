'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, useAuth } from '@tixit/session';
import type { FormEvent } from 'react';

interface Application {
  id: string;
  name: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason: string | null;
  restaurantId: string | null;
}

export default function ListYourRestaurantPage() {
  const { user, loading } = useAuth();
  const cache = useQueryClient();
  const applicationKey = ['my-restaurant-applications', user?.id];
  const applications = useQuery({
    queryKey: applicationKey,
    enabled: Boolean(user),
    queryFn: async () => (await api.get<Application[]>('/dining/restaurant-applications')).data,
  });
  const cities = useQuery({
    queryKey: ['cities'],
    enabled: Boolean(user),
    queryFn: async () => (await api.get<{ id: string; name: string; slug: string }[]>('/catalog/cities')).data,
  });
  const submit = useMutation({
    mutationFn: async (details: Record<string, unknown>) => api.post('/dining/restaurant-applications', details),
    onSuccess: () => cache.invalidateQueries({ queryKey: applicationKey }),
  });

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const cuisines = String(values.get('cuisines')).split(',').map((item) => item.trim()).filter(Boolean);
    try {
      await submit.mutateAsync({
        ...Object.fromEntries(values),
        lat: Number(values.get('lat')),
        lng: Number(values.get('lng')),
        costForTwo: Number(values.get('costForTwo')),
        cuisines,
        coverUrl: values.get('coverUrl') || null,
      });
      form.reset();
    } catch {
      // The form displays the mutation error and keeps the entered details.
    }
  }

  return (
    <main className="container-page max-w-2xl py-8">
      <h1 className="text-3xl font-extrabold">List your restaurant</h1>
      <p className="mt-2 text-sm text-ink-600">Send your restaurant details to the Tixit team for review.</p>
      {loading ? <p className="mt-6" role="status">Loading your account…</p> : !user ? (
        <Link href="/auth/login?next=%2Flist-your-restaurant" className="mt-6 inline-flex rounded-xl bg-ink-900 px-4 py-3 font-bold text-white">Sign in to apply</Link>
      ) : (
        <>
          <form onSubmit={apply} className="mt-6 space-y-4 rounded-3xl border border-ink-200 bg-white p-5">
            <fieldset disabled={submit.isPending} className="space-y-4">
              <label className="label">Restaurant name<input className="input mt-1" name="name" required minLength={2} maxLength={120} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="label">City
                  <select className="input mt-1" name="citySlug" required defaultValue="">
                    <option value="" disabled>Select a city</option>
                    {cities.data?.map((city) => <option key={city.id} value={city.slug}>{city.name}</option>)}
                  </select>
                </label>
                <label className="label">Locality<input className="input mt-1" name="locality" required minLength={2} maxLength={80} /></label>
              </div>
              {cities.isError && <p role="alert" className="text-sm text-rose-700">Could not load cities. <button type="button" className="underline" onClick={() => void cities.refetch()}>Retry</button></p>}
              <label className="label">Full address<textarea className="input mt-1 h-auto py-2" name="address" required minLength={5} maxLength={300} /></label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="label">Latitude<input className="input mt-1" name="lat" type="number" step="any" min={-90} max={90} required /></label>
                <label className="label">Longitude<input className="input mt-1" name="lng" type="number" step="any" min={-180} max={180} required /></label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="label">Contact phone<input className="input mt-1" name="phone" type="tel" required minLength={7} maxLength={20} /></label>
                <label className="label">Cost for two (₹)<input className="input mt-1" name="costForTwo" type="number" step="0.01" min={0} max={100000} required /></label>
              </div>
              <label className="label">Cuisines (comma separated)<input className="input mt-1" name="cuisines" required maxLength={328} /></label>
              <label className="label">FSSAI licence (optional)<input className="input mt-1" name="fssai" maxLength={20} /></label>
              <label className="label">Cover photo URL (optional)<input className="input mt-1" name="coverUrl" type="url" /></label>
              <label className="label">Description (optional)<textarea className="input mt-1 h-auto py-2" name="description" maxLength={2000} /></label>
            </fieldset>
            {submit.isError && <p role="alert" className="text-sm text-rose-700">{submit.error instanceof ApiError ? (submit.error.fieldMessages[0] ?? submit.error.message) : 'Could not submit your application.'}</p>}
            {submit.isSuccess && <p role="status" className="text-sm font-semibold text-save-700">Application submitted for review.</p>}
            <button type="submit" disabled={submit.isPending || !cities.data?.length} className="rounded-xl bg-ink-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
              {submit.isPending ? 'Submitting…' : 'Submit application'}
            </button>
          </form>
          <section className="mt-8" aria-labelledby="my-applications">
            <h2 id="my-applications" className="text-xl font-bold">Your applications</h2>
            {applications.isPending && <p role="status">Loading applications…</p>}
            {applications.isError && <p role="alert">Could not load applications. <button className="underline" onClick={() => void applications.refetch()}>Retry</button></p>}
            {applications.data?.length === 0 && <p className="mt-2 text-sm text-ink-600">No applications yet.</p>}
            <ul className="mt-3 space-y-2">
              {applications.data?.map((application) => (
                <li key={application.id} className="rounded-xl border border-ink-200 bg-white p-4">
                  <p className="font-bold">{application.name}</p>
                  <p className="text-sm capitalize">{application.status === 'pending' ? 'In review' : application.status}</p>
                  {application.rejectionReason && <p className="mt-1 text-sm text-ink-600">{application.rejectionReason}</p>}
                  {application.restaurantId && <Link className="mt-2 inline-block text-sm font-bold text-brand-700" href={`/partner/${application.restaurantId}`}>Open Partner Dashboard</Link>}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
