ALTER TABLE hr_organization_profile ADD COLUMN logo_content bytea;
ALTER TABLE hr_organization_profile ADD COLUMN logo_mime text CHECK (logo_mime IN ('image/png','image/jpeg'));
ALTER TABLE hr_organization_profile ADD CONSTRAINT organization_logo_size CHECK (octet_length(logo_content) <= 2097152);
