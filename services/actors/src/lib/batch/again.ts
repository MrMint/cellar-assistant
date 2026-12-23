/**
 * What a second Undo of an undone batch has something to do for. One
 * condition, asked by the job that would do it and by `UserActor.lastBatch`
 * that offers it, so neither says what the other doesn't.
 */
import { type SQL, sql } from "@cellar-assistant/db/orm";

/**
 * An entry of `batch_entries` (`table`: its name or alias in the query) that
 * stayed for a reason that is over:
 *
 *   - its old cellar was deleted, and may have been restored (B13);
 *   - a later batch had written its bottles, and was undone. Undoing it gave
 *     them this batch's mark back. A person's write takes the mark off for
 *     good, so what a person changed is never among these;
 *   - the same of a draft with no bottles, which a later `SET_DRAFTS` wrote.
 *
 * All of a draft's or a row's bottles go back together (D11), and its draft
 * must still be as the batch filed it. A check-in keeps a bottle the batch
 * made; one the batch only changed, when it was logged since.
 */
export const mayGoBackNow = (table: string): SQL => {
  const e = sql.identifier(table);
  return sql`(
    ${e}.status = 'STAYED' and (
      ${e}.code = 'CELLAR_GONE'
      or (
        ${e}.code = 'CHANGED'
        and cardinality(${e}.bottle_ids) > 0
        and (${e}.kind <> 'BOTTLE' or ${e}.after_stamp is not null)
        and not exists (
          select 1 from unnest(${e}.bottle_ids) as b(id)
          left join public.cellar_items c on c.id = b.id
          where c.batch_id is distinct from ${e}.batch_id
        )
        and not exists (
          select 1 from public.check_ins k
          where k.cellar_item_id = any(${e}.bottle_ids)
            and (${e}.before ->> 'stamp' is null
                 or greatest(k.created_at, k.updated_at) > ${e}.after_stamp)
        )
        and (
          ${e}.kind = 'BOTTLE' or ${e}.subject_id is null
          or exists (
            select 1 from public.item_onboardings d
            where d.id = ${e}.subject_id and d.batch_id = ${e}.batch_id
          )
        )
      )
      or (
        ${e}.code = 'CHANGED'
        and ${e}.kind <> 'BOTTLE'
        and cardinality(${e}.bottle_ids) = 0
        and exists (
          select 1 from public.item_onboardings d
          where d.id = ${e}.subject_id and d.batch_id = ${e}.batch_id
        )
        and exists (
          select 1 from public.batch_entries later
          where later.kind = 'DRAFT' and later.subject_id = ${e}.subject_id
            and later.before ->> 'batchId' = ${e}.batch_id::text
            and (later.before ->> 'stamp')::timestamptz = ${e}.after_stamp
        )
      )
    )
  )`;
};
