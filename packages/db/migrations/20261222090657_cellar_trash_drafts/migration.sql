-- CELLAR-14: a deleted cellar's open To finish drafts, so Undo can put them
-- back in it. `item_onboardings.cellar_id` is ON DELETE SET NULL, so the link
-- is gone once the cellar is. Additive: a cellar already in the trash keeps
-- none.
ALTER TABLE "cellar_trash" ADD COLUMN "draft_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;