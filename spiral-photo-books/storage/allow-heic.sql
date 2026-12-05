update storage.buckets
set allowed_mime_types = array_append(allowed_mime_types, 'image/heic')
where id = 'cartwala-spiral-private' and not ('image/heic' = any(allowed_mime_types));
