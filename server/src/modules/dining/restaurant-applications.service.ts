import { z } from 'zod';
import { query, queryOne, withTransaction } from '../../db/pool';
import { audit } from '../../services/audit.service';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { createRestaurant, restaurantInput } from './admin/dining-admin.service';

export const applicationInput = restaurantInput.pick({
  name: true, citySlug: true, locality: true, address: true, lat: true, lng: true,
  costForTwo: true, cuisines: true, coverUrl: true, description: true, fssai: true,
}).extend({
  citySlug: z.string().trim().min(2).max(60),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  costForTwo: z.number().min(0).max(100_000),
  phone: z.string().trim().min(7).max(20),
  coverUrl: z.string().url().regex(/^https?:\/\//i).nullish(),
});

export const applicationDecision = z.discriminatedUnion('status', [
  z.object({ status: z.literal('approved') }),
  z.object({ status: z.literal('rejected'), reason: z.string().trim().min(3).max(500) }),
]);

export async function submitApplication(applicantId: string, details: z.infer<typeof applicationInput>) {
  const city = await queryOne('SELECT id FROM cities WHERE slug = $1', [details.citySlug]);
  if (!city) throw new BadRequestError('Unknown city', 'UNKNOWN_CITY');

  const application = await queryOne<{ id: string }>(
    `INSERT INTO dining.restaurant_applications (applicant_id, details)
     VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id`,
    [applicantId, JSON.stringify(details)],
  );
  if (!application) throw new ConflictError('You already have a pending application for this restaurant');
  return application;
}

export async function listApplications(applicantId: string) {
  const { rows } = await query(
    `SELECT id, details->>'name' AS name, status, rejection_reason AS "rejectionReason",
            restaurant_id AS "restaurantId", created_at AS "createdAt"
       FROM dining.restaurant_applications WHERE applicant_id = $1 ORDER BY created_at DESC`,
    [applicantId],
  );
  return rows;
}

export async function listApplicationsForAdmin() {
  const { rows } = await query(
    `SELECT a.id, a.details, a.status, a.rejection_reason AS "rejectionReason",
            a.restaurant_id AS "restaurantId", a.created_at AS "createdAt",
            u.full_name AS "applicantName", u.email AS "applicantEmail"
       FROM dining.restaurant_applications a JOIN users u ON u.id = a.applicant_id
      ORDER BY (a.status = 'pending') DESC, a.created_at DESC`,
  );
  return rows;
}

export async function reviewApplication(id: string, adminId: string, decision: z.infer<typeof applicationDecision>) {
  const result = await withTransaction(async (client) => {
    const { rows: [application] } = await client.query<{
      applicant_id: string; details: unknown; status: string;
    }>(
      'SELECT applicant_id, details, status FROM dining.restaurant_applications WHERE id = $1 FOR UPDATE',
      [id],
    );
    if (!application) throw new NotFoundError('Restaurant application');
    if (application.status !== 'pending') throw new ConflictError('This application has already been reviewed');

    const restaurant = decision.status === 'approved'
      ? await createRestaurant(restaurantInput.parse(application.details), adminId, client, application.applicant_id)
      : null;
    const reason = decision.status === 'rejected' ? decision.reason : null;
    await client.query(
      `UPDATE dining.restaurant_applications
          SET status = $2, restaurant_id = $3, rejection_reason = $4, reviewed_at = now()
        WHERE id = $1`,
      [id, decision.status, restaurant?.id ?? null, reason],
    );
    return { id, status: decision.status, restaurantId: restaurant?.id ?? null };
  });
  await audit({
    actorId: adminId, actorRole: 'admin', action: `dining.application.${decision.status}`,
    entityType: 'dining.restaurant_application', entityId: id,
  });
  return result;
}
