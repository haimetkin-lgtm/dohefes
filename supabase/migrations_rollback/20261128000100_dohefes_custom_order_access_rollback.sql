-- ביטול 20261128000100_dohefes_custom_order_access.sql. להרצה ידנית בלבד.
-- מוחק רק את הפונקציה. הזמנות והרשאות שכבר הוענקו ללקוחות נשארות, כדי לא לחסום לקוח ששילם.
drop function if exists dohefes_grant_custom_order_access(uuid, text);
