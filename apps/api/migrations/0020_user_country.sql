-- Sign-up asks for the country that goes with the phone number, because a
-- number only means something with its dialling code. Two letters (ISO 3166-1
-- alpha-2), NULL for the accounts created before the app asked.
ALTER TABLE "user" ADD COLUMN country TEXT;
