-- Close the other half of the sellable-requires-an-image rule.
--
-- 00031 put that rule in the database on purpose: "the one place that cannot be bypassed by a
-- future handler, a seed script, or a direct psql UPDATE". But it fires
-- `BEFORE INSERT OR UPDATE OF is_sellable ON product_models` and nothing else, so it only ever
-- watches the MODEL side. Take the images away instead and the rule is silent — deleting the last
-- product_images row of a sellable model leaves is_sellable = true with nothing to render, which
-- is exactly the blank card 00031 exists to prevent.
--
-- HONESTLY: THIS IS A LATENT BYPASS, NOT A LIVE BUG. internal/catalog exposes AddProductImage and
-- ListProductImages and no delete at all, and internal/httpapi has no delete-image operation, so
-- nothing in the running system can reach this state today. The gap was written down in
-- internal/catalog/CLAUDE.md as the thing "whoever adds a delete-image endpoint reopens". This
-- migration closes it now, while the rule is cheap to state, rather than leaving a note for
-- somebody to read at the moment they are busy building the endpoint that trips it.
--
-- WHY REFUSE THE DELETE RATHER THAN UNSET is_sellable. Both restore the invariant; they differ in
-- what the operator is told.
--
--   * Unsetting is_sellable makes the delete succeed and quietly takes the product off the store,
--     as a SIDE EFFECT of an image edit. An admin swapping photography — delete the bad one, upload
--     the good one — would unpublish a live product without being told, discover it later from a
--     sales report, and have no reason to connect it to the image they replaced. Silence is the
--     worst property a rule about published inventory can have.
--   * Refusing names the problem at the moment it can be fixed: "this is the last image of a
--     product that is on sale". The admin then either uploads the replacement first (the correct
--     order for a live product) or unpublishes deliberately, which is a decision they have made
--     rather than one made for them. The console's own rule is "a product with no image does not
--     ship" — an error saying so teaches it; a silent unpublish hides it.
--
-- Refusing is also the reversible direction: a future delete-image endpoint can choose to catch
-- this SQLSTATE and offer "unpublish and delete" as an explicit confirmation, whereas a database
-- that has already unpublished behind the operator's back cannot un-surprise them.
--
-- WHY AN *AFTER* ROW TRIGGER, WHICH IS THE LOAD-BEARING DETAIL. A BEFORE ROW trigger sees the
-- table as it was when the statement started, so a bulk `DELETE FROM product_images WHERE
-- product_model_id = $1` would fire once per row with every OTHER row still visible, each one
-- concluding "there is another image, this is fine", and the whole set would delete. That is
-- precisely the seed script / admin bulk operation this rule has to survive. An AFTER ROW trigger
-- runs at end of statement against the finished state, so the same bulk delete sees zero images
-- remaining and is refused. Deleting one image out of two still sees one remaining and is allowed.

-- +goose Up

-- Also fires on UPDATE OF product_model_id: re-parenting the last image of a sellable model to a
-- different model empties the first one just as effectively as deleting it. OLD.product_model_id
-- is the model being emptied in both cases, which is why one function serves both events.
--
-- The `EXISTS (… FROM product_models …)` guard is not belt-and-braces, it is what keeps
-- product_images' own ON DELETE CASCADE working: deleting a sellable product_models row cascades
-- into its images, and the cascade runs as its own command AFTER the parent row is gone, so this
-- trigger sees no model, concludes there is nothing left to be sellable, and allows it. Without
-- that clause a sellable product could never be deleted at all.
-- +goose StatementBegin
CREATE FUNCTION product_images_keep_sellable_models_illustrated() RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM product_models
         WHERE id = OLD.product_model_id AND is_sellable
    ) AND NOT EXISTS (
        SELECT 1 FROM product_images WHERE product_model_id = OLD.product_model_id
    ) THEN
        RAISE EXCEPTION
            'product_images: % is the last image of product_model %, which is still sellable',
            OLD.id, OLD.product_model_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;
-- +goose StatementEnd

CREATE TRIGGER product_images_sellable_keeps_an_image
    AFTER DELETE OR UPDATE OF product_model_id ON product_images
    FOR EACH ROW
    EXECUTE FUNCTION product_images_keep_sellable_models_illustrated();

-- +goose Down
DROP TRIGGER IF EXISTS product_images_sellable_keeps_an_image ON product_images;
DROP FUNCTION IF EXISTS product_images_keep_sellable_models_illustrated();
