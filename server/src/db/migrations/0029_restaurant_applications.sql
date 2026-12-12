CREATE TABLE dining.restaurant_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  details jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  restaurant_id uuid REFERENCES dining.restaurants(id) ON DELETE SET NULL,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE UNIQUE INDEX restaurant_applications_pending_outlet
  ON dining.restaurant_applications (
    applicant_id, (lower(details->>'name')), (details->>'citySlug'), (lower(details->>'address'))
  ) WHERE status = 'pending';
