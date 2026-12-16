-- Logos are written only by the server after checking the pastor role and the real file content.
DROP POLICY IF EXISTS "Pastor uploads logo" ON storage.objects;
DROP POLICY IF EXISTS "Pastor updates logo" ON storage.objects;