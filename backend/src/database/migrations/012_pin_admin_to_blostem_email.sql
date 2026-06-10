-- The original 005 migration made the very first user (the team owner) the
-- admin. The product now defines admin as a single, well-known account:
-- admin@blostem.com. Demote everyone else, promote that one account if it
-- already exists. The auth service (registerUser) enforces the same rule
-- going forward, so any future signup of admin@blostem.com is also admin.
UPDATE users
   SET role = 'user'
 WHERE lower(email) <> 'admin@blostem.com'
   AND role = 'admin';

UPDATE users
   SET role = 'admin'
 WHERE lower(email) = 'admin@blostem.com';
