CREATE TABLE profile_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 inviter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX profile_invitations_period ON profile_invitations(created_at);
CREATE INDEX profile_invitations_owner ON profile_invitations(inviter_id);

ALTER TABLE users ADD COLUMN registered_via_profile_invitation boolean NOT NULL DEFAULT false;
CREATE INDEX verified_profile_invitation_registrations ON users(email_verified_at)
 WHERE registered_via_profile_invitation AND email_verified_at IS NOT NULL;
