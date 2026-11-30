// Queries which read public events use the same publication window as the image.
export const publishedEvent=`e.published AND e.ends_at>now()
 AND (e.available_from IS NULL OR e.available_from<=now())
 AND (e.available_until IS NULL OR e.available_until>now())`;
