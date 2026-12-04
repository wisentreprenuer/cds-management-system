BEGIN;

-- 1. Add permanent NYSC identity fields.
ALTER TABLE members
ADD COLUMN call_up_number TEXT,
ADD COLUMN registration_number TEXT;


-- 2. Ensure supplied identifiers are normalized.
ALTER TABLE members
ADD CONSTRAINT valid_call_up_number
CHECK (
    call_up_number IS NULL
    OR (
        call_up_number = UPPER(TRIM(call_up_number))
        AND call_up_number <> ''
    )
);

ALTER TABLE members
ADD CONSTRAINT valid_registration_number
CHECK (
    registration_number IS NULL
    OR (
        registration_number = UPPER(TRIM(registration_number))
        AND registration_number <> ''
    )
);


-- 3. Enforce uniqueness when identifiers are provided.
CREATE UNIQUE INDEX members_call_up_number_unique
ON members(call_up_number)
WHERE call_up_number IS NOT NULL;

CREATE UNIQUE INDEX members_registration_number_unique
ON members(registration_number)
WHERE registration_number IS NOT NULL;

COMMIT;
