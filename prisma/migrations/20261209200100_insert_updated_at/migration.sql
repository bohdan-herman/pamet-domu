-- Prisma Client fills an @updatedAt column on create as well as on update,
-- so an insert through the client names updated_at. The column grants of
-- documents (M2) and of the M3 tables left it out, which would refuse
-- every such insert. A timestamp is harmless to grant: set_updated_at()
-- overwrites it on raw-SQL updates anyway.
grant insert (updated_at) on
  public.documents, public.conversations, public.messages, public.requests,
  public.request_messages
to app_user;
