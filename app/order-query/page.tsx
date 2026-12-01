import { redirect } from "next/navigation";

type OrderQuerySearchParams = {
  orderNo?: string | string[];
  order_no?: string | string[];
  order?: string | string[];
  token?: string | string[];
  queryToken?: string | string[];
  email?: string | string[];
};

function pickParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? "").trim() : String(value ?? "").trim();
}

export default async function OrderQueryRedirectPage(props: {
  searchParams?: Promise<OrderQuerySearchParams>;
}) {
  const sp = (await props.searchParams) ?? {};
  const nextParams = new URLSearchParams();

  const orderNo = pickParam(sp.orderNo) || pickParam(sp.order_no) || pickParam(sp.order);
  const token = pickParam(sp.token) || pickParam(sp.queryToken);
  const email = pickParam(sp.email);

  if (orderNo) nextParams.set("orderNo", orderNo);
  if (token) nextParams.set("token", token);
  if (email) nextParams.set("email", email);

  const queryString = nextParams.toString();
  redirect(queryString ? `/account/orders?${queryString}` : "/account/orders");
}
