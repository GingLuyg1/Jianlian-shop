import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create table page_visit_events(visit_date timestamptz,visitor_key text,session_key text,page_path text,referrer_path text,metadata jsonb);
create table categories(id uuid,name text);
create table products(id uuid,name text,category_id uuid,status text);
create table product_skus(id uuid,sku_code text,product_id uuid);
create table orders(id uuid,created_at timestamptz,payment_status text,total_amount numeric,currency text,paid_at timestamptz,updated_at timestamptz);
create table order_items(order_id uuid,product_id uuid,sku_id uuid);`);
  await db.exec(
    fs.readFileSync("supabase/migrations/20261219090000_behavior.sql", "utf8"),
  );
  const id = "00000000-0000-4000-8000-000000000001";
  await db.exec(
    `insert into products values('${id}','商品',null,'active');insert into orders values('${id}',now(),'paid',28,'CNY',now());insert into order_items values('${id}','${id}',null);`,
  );
  for (let i = 0; i < 2; i++)
    await db.exec(
      `insert into behavior_events(visitor_key,session_key,kind,product_id,order_id) values('anon:'||repeat('a',64),repeat('b',64),'order','${id}','${id}') on conflict(order_id) do nothing`,
    );
  const read = async () =>
    (
      await db.query(
        "select behavior_window(now()-interval '1 day',now()+interval '1 day') as result",
      )
    ).rows[0].result;
  let rows = await read();
  assert.equal(rows.length, 1);
  assert.ok(rows[0].paid);
  await db.exec("update orders set payment_status='unpaid'");
  assert.equal((await read())[0].paid, null);
  await db.exec("set role anon");
  await assert.rejects(read, /permission denied/);
  await db.exec(
    "reset role;update behavior_events set happened_at=now()-interval '91 days';select prune_behavior()",
  );
  assert.equal(
    (await db.query("select * from behavior_events")).rows.length,
    0,
  );
  console.log("PASS migration, duplicate, paid/unpaid, anon denial, retention");
} catch (e) {
  console.log(e.message, e.position, e.where);
  process.exitCode = 1;
}
await db.close();
