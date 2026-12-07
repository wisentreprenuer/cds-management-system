-- Auto-capitalize all member/profile names (Title Case) and call-up numbers (UPPERCASE)

UPDATE public.members
SET
  full_name = initcap(trim(regexp_replace(full_name, '\s+', ' ', 'g'))),
  call_up_number = upper(trim(call_up_number)),
  state_code = upper(trim(state_code))
WHERE full_name IS NOT NULL
   OR call_up_number IS NOT NULL
   OR state_code IS NOT NULL;

UPDATE public.profiles
SET
  full_name = initcap(trim(regexp_replace(full_name, '\s+', ' ', 'g')))
WHERE full_name IS NOT NULL;

CREATE OR REPLACE FUNCTION public.normalize_member_identity_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.full_name IS NOT NULL THEN
    NEW.full_name := initcap(trim(regexp_replace(NEW.full_name, '\s+', ' ', 'g')));
  END IF;
  IF NEW.call_up_number IS NOT NULL THEN
    NEW.call_up_number := upper(trim(NEW.call_up_number));
  END IF;
  IF NEW.state_code IS NOT NULL THEN
    NEW.state_code := upper(trim(NEW.state_code));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_member_identity_fields ON public.members;
CREATE TRIGGER trg_normalize_member_identity_fields
BEFORE INSERT OR UPDATE ON public.members
FOR EACH ROW
EXECUTE FUNCTION public.normalize_member_identity_fields();

CREATE OR REPLACE FUNCTION public.normalize_profile_full_name()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.full_name IS NOT NULL THEN
    NEW.full_name := initcap(trim(regexp_replace(NEW.full_name, '\s+', ' ', 'g')));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_profile_full_name ON public.profiles;
CREATE TRIGGER trg_normalize_profile_full_name
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.normalize_profile_full_name();
