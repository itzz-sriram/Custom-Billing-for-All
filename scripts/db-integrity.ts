import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "../src/db/index";

/**
 * Database-level integrity guards (defence in depth beside service validation):
 *  - posted documents, journals, stock movements and audit events are append-only
 *  - journal lines must balance per journal at commit (deferred constraint trigger)
 *  - closed shifts cannot be edited; issued invoice lines cannot be changed
 */
export const INTEGRITY_STATEMENTS: string[] = [
  `create or replace function ub_block_mutation() returns trigger language plpgsql as $$
   begin
     raise exception 'append-only: % on % is not allowed', tg_op, tg_table_name using errcode = 'restrict_violation';
   end $$`,
  `create or replace function ub_guard_invoice() returns trigger language plpgsql as $$
   begin
     if tg_op = 'UPDATE' and old.status = 'draft' then return new; end if;
     if tg_op = 'DELETE' and old.status = 'draft' then return old; end if;
     raise exception 'issued invoice % is immutable (attempted %)', old.id, tg_op using errcode = 'restrict_violation';
   end $$`,
  `create or replace function ub_guard_invoice_children() returns trigger language plpgsql as $$
   declare v_status text; v_invoice uuid;
   begin
     v_invoice := coalesce(new.invoice_id, old.invoice_id);
     select status into v_status from invoices where id = v_invoice;
     if v_status = 'draft' then
       return coalesce(new, old);
     end if;
     raise exception 'lines or tax lines of issued invoice % are immutable (attempted %)', v_invoice, tg_op using errcode = 'restrict_violation';
   end $$`,
  `create or replace function ub_guard_closed_shift() returns trigger language plpgsql as $$
   begin
     if old.status = 'closed' then
       raise exception 'closed shift % is immutable', old.id using errcode = 'restrict_violation';
     end if;
     return new;
   end $$`,
  `create or replace function ub_check_journal_balance() returns trigger language plpgsql as $$
   declare v_dr numeric(20,4); v_cr numeric(20,4);
   begin
     select coalesce(sum(debit),0), coalesce(sum(credit),0) into v_dr, v_cr from journal_lines where journal_id = new.journal_id;
     if v_dr <> v_cr or v_dr = 0 then
       raise exception 'journal % is unbalanced at commit (debit %, credit %)', new.journal_id, v_dr, v_cr using errcode = 'check_violation';
     end if;
     return null;
   end $$`,
  `drop trigger if exists trg_block_credit_notes on credit_notes`,
  `create trigger trg_block_credit_notes before update or delete on credit_notes for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_credit_note_lines on credit_note_lines`,
  `create trigger trg_block_credit_note_lines before update or delete on credit_note_lines for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_payments on payments`,
  `create trigger trg_block_payments before update or delete on payments for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_payment_allocations on payment_allocations`,
  `create trigger trg_block_payment_allocations before update or delete on payment_allocations for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_goods_receipts on goods_receipts`,
  `create trigger trg_block_goods_receipts before update or delete on goods_receipts for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_goods_receipt_lines on goods_receipt_lines`,
  `create trigger trg_block_goods_receipt_lines before update or delete on goods_receipt_lines for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_purchase_bills on purchase_bills`,
  `create trigger trg_block_purchase_bills before update or delete on purchase_bills for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_purchase_bill_lines on purchase_bill_lines`,
  `create trigger trg_block_purchase_bill_lines before update or delete on purchase_bill_lines for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_bill_allocations on bill_allocations`,
  `create trigger trg_block_bill_allocations before update or delete on bill_allocations for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_stock_movements on stock_movements`,
  `create trigger trg_block_stock_movements before update or delete on stock_movements for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_journals on journals`,
  `create trigger trg_block_journals before update or delete on journals for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_journal_lines on journal_lines`,
  `create trigger trg_block_journal_lines before update or delete on journal_lines for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_audit_events on audit_events`,
  `create trigger trg_block_audit_events before update or delete on audit_events for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_block_outbox_delete on outbox_events`,
  `create trigger trg_block_outbox_delete before delete on outbox_events for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_guard_invoice on invoices`,
  `create trigger trg_guard_invoice before update or delete on invoices for each row execute function ub_guard_invoice()`,
  `drop trigger if exists trg_guard_invoice_lines on invoice_lines`,
  `create trigger trg_guard_invoice_lines before update or delete on invoice_lines for each row execute function ub_guard_invoice_children()`,
  `drop trigger if exists trg_guard_invoice_tax_lines on invoice_tax_lines`,
  `create trigger trg_guard_invoice_tax_lines before update or delete on invoice_tax_lines for each row execute function ub_guard_invoice_children()`,
  `drop trigger if exists trg_guard_closed_shift on shifts`,
  `create trigger trg_guard_closed_shift before update on shifts for each row execute function ub_guard_closed_shift()`,
  `drop trigger if exists trg_block_shift_delete on shifts`,
  `create trigger trg_block_shift_delete before delete on shifts for each row execute function ub_block_mutation()`,
  `drop trigger if exists trg_journal_balance on journal_lines`,
  `create constraint trigger trg_journal_balance after insert on journal_lines deferrable initially deferred for each row execute function ub_check_journal_balance()`,
];

export async function ensureIntegrity(): Promise<void> {
  for (const statement of INTEGRITY_STATEMENTS) {
    await db.execute(sql.raw(statement));
  }
}
