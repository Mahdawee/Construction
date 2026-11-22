-- One explanation box per form.
--
-- Every section used to ask the reader for both «شرح / تفصیل» and «ملاحظات»: two wide boxes at the
-- bottom of the same form, for one question. The office filled one and left the other, and a printed
-- settlement line read an empty «شرح» beside a note that said what the work was. The forms now offer
-- **«شرح / تفصیل»** only, and the box writes both columns.
--
-- What this leaves is the documents already saved with only a note: they would be drawn with an empty
-- box while their text sat in the column no form shows any more. Each such row is moved into
-- `description` once, here, so the text is on the screen the office now opens. **Nothing is deleted**:
-- a row that already has a description keeps it, a note that was written is copied and stays where it
-- was, and the two columns continue to be written together from the one box.
--
-- `projects` has a description and no notes column at all; it is untouched.

UPDATE receipts SET description = notes
  WHERE (description IS NULL OR btrim(description) = '') AND notes IS NOT NULL AND btrim(notes) <> '';

UPDATE expenses SET description = notes
  WHERE (description IS NULL OR btrim(description) = '') AND notes IS NOT NULL AND btrim(notes) <> '';

UPDATE revenue SET description = notes
  WHERE (description IS NULL OR btrim(description) = '') AND notes IS NOT NULL AND btrim(notes) <> '';

UPDATE settlements SET description = notes
  WHERE (description IS NULL OR btrim(description) = '') AND notes IS NOT NULL AND btrim(notes) <> '';
