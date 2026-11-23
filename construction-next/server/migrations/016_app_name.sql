-- The office's own name for the product.
--
-- «بنیاد» is the built-in name and the default; an office that bought the programme under another
-- name — its own brand, or the name its staff already use — types that name once, in
-- «مشخصات شرکت», and every screen that names the programme follows it: the tab, the sign-in
-- screen, the licence face, the printed document head and the home-screen label.
--
-- It lives on the company row rather than in a reader's settings because it is an office fact, the
-- same reason the calendar does: two clerks in one office must see one name, and a new browser
-- profile must not open the product under the name the previous person typed.
--
-- `NULL` means «the built-in name», and that is what every existing installation has. An empty
-- field in the form writes `NULL` back, so a name can be removed as easily as it was added.
--
-- The column deliberately does not touch `company.name`: that is the *office's* legal name, which
-- heads a receipt and signs a payslip, and it must never be confused with the programme's.

ALTER TABLE company ADD COLUMN app_name VARCHAR(60);

COMMENT ON COLUMN company.app_name IS
  'The office''s own name for the product (60 characters). NULL means the built-in name.';
