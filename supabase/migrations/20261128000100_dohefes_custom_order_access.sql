-- גישה לדוח של "דוח אפס בהתאמה אישית".
--
-- התקלה: השרת שבונה את השלד יוצר דוח בלי הזמנת תשלום ובלי הרשאה, ולכן הלקוח ששילם לא יכול לפתוח אותו.
-- הפתרון: פונקציה אחת שמעניקה להזמנה שאושרה בקארדקום בדיוק את אותה הרשאה של תשלום רגיל על דוח אפס (baseReport),
-- כך שהטעינה והשמירה הקיימות עובדות בלי שינוי. אין שינוי בטבלאות או באילוצים.
--
-- outcome: granted | rotated | not_eligible | conflict | invalid_input
-- קריאה חוזרת לאותה הזמנה מחליפה את מפתח הגישה (למשל כדי לשלוח קישור חדש), ולא יוצרת הזמנה נוספת.
-- p_access_token_hash: SHA-256 של המפתח. המפתח עצמו לא נשמר ולא עובר כאן.
create or replace function dohefes_grant_custom_order_access(
  p_custom_order_id uuid,
  p_access_token_hash text
)
returns table (outcome text, report_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_order dohefes_custom_orders%rowtype;
  v_existing dohefes_payment_orders%rowtype;
  v_key text;
  v_payment_order_id uuid;
begin
  if p_custom_order_id is null or p_access_token_hash is null or p_access_token_hash !~ '^[0-9a-f]{64}$' then
    return query select 'invalid_input'::text, null::uuid;
    return;
  end if;

  -- נעילת ההזמנה: שתי קריאות במקביל לאותה הזמנה רצות זו אחר זו.
  select * into v_order from dohefes_custom_orders c where c.id = p_custom_order_id for update;

  if not found
     or v_order.paid is not true
     or v_order.report_id is null
     or v_order.cardcom_deal_number is null
     or v_order.cardcom_low_profile_code is null
     or coalesce(v_order.cardcom_expected_agorot, 0) <= 0 then
    return query select 'not_eligible'::text, null::uuid;
    return;
  end if;

  v_key := 'custom:' || p_custom_order_id::text;

  select * into v_existing from dohefes_payment_orders o where o.idempotency_key = v_key;

  if found then
    if v_existing.report_id <> v_order.report_id
       or v_existing.product_type <> 'baseReport'
       or v_existing.cardcom_internal_deal_number is distinct from v_order.cardcom_deal_number then
      return query select 'conflict'::text, null::uuid;
      return;
    end if;
    -- מחליף את מפתח הגישה בלבד. הרשאה שבוטלה או זוכתה נשארת כך.
    update dohefes_payment_orders set access_token_hash = p_access_token_hash where id = v_existing.id;
    return query select 'rotated'::text, v_order.report_id;
    return;
  end if;

  if exists (
    select 1 from dohefes_product_entitlements e
    where e.report_id = v_order.report_id and e.product_type = 'baseReport'
  ) then
    return query select 'conflict'::text, null::uuid;
    return;
  end if;

  insert into dohefes_payment_orders (
    report_id, product_type, expected_amount_agorot, currency_code, status,
    idempotency_key, provider_order_reference, access_token_hash,
    cardcom_low_profile_code, cardcom_internal_deal_number, verified_at, paid_at
  )
  values (
    v_order.report_id, 'baseReport', v_order.cardcom_expected_agorot, 1, 'paid',
    v_key, 'custom_' || replace(p_custom_order_id::text, '-', ''), p_access_token_hash,
    v_order.cardcom_low_profile_code, v_order.cardcom_deal_number, now(), now()
  )
  returning id into v_payment_order_id;

  insert into dohefes_product_entitlements (report_id, product_type, entitlement_status, payment_order_id)
  values (v_order.report_id, 'baseReport', 'active', v_payment_order_id);

  return query select 'granted'::text, v_order.report_id;
end;
$$;

revoke execute on function dohefes_grant_custom_order_access(uuid, text) from public, anon, authenticated;
grant execute on function dohefes_grant_custom_order_access(uuid, text) to service_role;
